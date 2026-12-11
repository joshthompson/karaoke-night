/**
 * Helpers for the parts of YouTube the tests have to cope with but that
 * aren't the extension's: being blocked as a robot, consent pages, adverts,
 * and recording which version of YouTube (and which experiments) a run got.
 */
import { createHash } from 'node:crypto'
import { test } from '@playwright/test'

/**
 * Text YouTube shows when it won't serve this browser at all. A run that
 * meets one of these says nothing about whether the extension works.
 */
const BLOCKED_TEXT = [
  [/confirm you(?:'|’|&#39;)re not a bot/i, 'YouTube\'s "confirm you\'re not a bot" check'],
  // The same, for one video at a time: a page that plays others refuses it
  // (on GitHub's computers, "Me at the zoo")
  [/confirm you(?:'|’|&#39;)re human/i, 'YouTube\'s "confirm you\'re human" check'],
  [/unusual traffic/i, 'Google\'s "unusual traffic" page'],
  [/before you continue to youtube/i, 'YouTube\'s consent page'],
  // The bot checks in German, for the de-DE runs
  [/kein(?:e|en)? Bot\b/i, 'YouTube\'s "confirm you\'re not a bot" check'],
  // YouTube Music, to a headless browser (which says it's headless): it
  // works in a headed one (HEADED=1), and isn't disguised, as the tests
  // don't hide what they are from YouTube
  [/not optimi[sz]ed for your browser|nicht für deinen Browser optimiert/i, 'YouTube Music doesn\'t serve a headless browser'],
]

/**
 * Why YouTube won't let this run see the page, if it won't
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string | null>}
 */
export async function blockedReason(page) {
  const url = page.url()
  if (/^https:\/\/consent\.(youtube|google)\./.test(url)) return 'YouTube\'s consent page'
  if (/google\.[a-z.]+\/sorry/.test(url)) return 'Google\'s "unusual traffic" page'
  const text = await page.evaluate(() => [
    document.querySelector('.ytp-error')?.textContent,
    document.querySelector('yt-playability-error-supported-renderers')?.textContent,
    document.title,
    // A page that's only a refusal (not a page that mentions one)
    document.body && document.body.innerText.length < 400 ? document.body.innerText : '',
  ].filter(Boolean).join(' ')).catch(() => '')
  return blockedTextReason(text)
}

/**
 * @param {string} text Page text or HTML
 * @returns {string | null}
 */
export function blockedTextReason(text) {
  return BLOCKED_TEXT.find(([pattern]) => pattern.test(text))?.[1] ?? null
}

/**
 * Marks the test as blocked (skipped, not failed) when YouTube won't serve
 * the page. The summary reports these as "couldn't check", so a run from
 * a data centre YouTube distrusts doesn't look like the extension broke.
 * @param {string | null} reason
 */
export function skipIfBlocked(reason) {
  if (!reason) return
  test.info().annotations.push({ type: 'blocked', description: reason })
  test.skip(true, `YouTube blocked this run: ${reason}`)
}

/**
 * @param {import('@playwright/test').Page} page
 */
export async function checkNotBlocked(page) {
  skipIfBlocked(await blockedReason(page))
}

/**
 * Goes to a YouTube page and waits for YouTube's app to be on it
 * @param {import('@playwright/test').Page} page
 * @param {string} path e.g. /results?search_query=…
 */
export async function openYouTube(page, path) {
  await page.goto(new URL(path, 'https://www.youtube.com').href, { waitUntil: 'domcontentloaded' })
  await checkNotBlocked(page)
  await page.waitForSelector('ytd-app, ytmusic-app', { state: 'attached', timeout: 20000 })
}

/**
 * Plays through any advert on a watch page, pressing Skip when YouTube
 * offers it (as the person at the big screen would). Returns once no advert
 * is showing.
 * @param {import('@playwright/test').Page} page
 * @param {number} timeout ms
 */
export async function waitThroughAds(page, timeout = 120000) {
  const until = Date.now() + timeout
  let sawAd = false
  for (;;) {
    const ad = await page.evaluate(() => !!document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')).catch(() => false)
    if (!ad) break
    if (!sawAd) {
      sawAd = true
      test.info().annotations.push({ type: 'advert', description: 'An advert played (signed out, so YouTube shows them)' })
    }
    if (Date.now() > until) throw new Error('An advert was still showing after two minutes')
    const skip = page.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, [id^="skip-button"] button').first()
    if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000 }).catch(() => {})
    await page.waitForTimeout(500)
  }
}

/**
 * Which YouTube this run got: its web client's version and the experiments
 * this visitor is in. YouTube tries changes out on some visitors before
 * everyone (A/B tests, gradual rollouts), so a test that fails for one run
 * and passes for another has probably met one of these: compare the
 * experiment lists attached to each.
 * @param {import('@playwright/test').Page} page
 */
export async function recordYouTubeVersion(page) {
  const found = await page.evaluate(() => {
    /** @type {any} */
    const w = window
    const get = key => w.ytcfg?.get?.(key) ?? w.ytcfg?.data_?.[key] ?? null
    return {
      clientVersion: get('INNERTUBE_CLIENT_VERSION'),
      player: String(get('PLAYER_JS_URL') ?? '').match(/\/player\/([\w-]+)\//)?.[1] ?? null,
      hl: get('HL'),
      gl: get('GL'),
      loggedIn: get('LOGGED_IN'),
      experiments: (get('FEXP_EXPERIMENTS') ?? []).map(String),
      flags: Object.entries(get('EXPERIMENT_FLAGS') ?? {}).map(([name, value]) => `${name}=${value}`),
    }
  }).catch(() => null)
  if (!found?.clientVersion) return null
  const experiments = [...found.experiments].sort()
  const hash = createHash('sha1').update(experiments.join(',')).digest('hex').slice(0, 8)
  const info = test.info()
  if (!info.annotations.some(annotation => annotation.type === 'youtube')) {
    info.annotations.push({
      type: 'youtube',
      description: `web client ${found.clientVersion}, player ${found.player ?? '?'}, ${found.hl}-${found.gl}, ${found.loggedIn ? 'signed in' : 'signed out'}, experiments ${hash} (${experiments.length})`,
    })
    // To compare a failing run with a passing one: the flags' names say what they change
    await info.attach('youtube-experiments.txt', { body: experiments.join('\n'), contentType: 'text/plain' })
    await info.attach('youtube-flags.txt', { body: found.flags.sort().join('\n'), contentType: 'text/plain' })
  }
  return { ...found, experiments, hash }
}

/**
 * Attaches something to the report for whoever fixes the failure: YouTube's
 * data or HTML as it was when the check failed
 * @param {string} name
 * @param {unknown} body
 */
export async function attachEvidence(name, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2)
  await test.info().attach(name, { body: text, contentType: name.endsWith('.json') ? 'application/json' : 'text/plain' })
}
