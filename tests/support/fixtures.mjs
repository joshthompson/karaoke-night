/**
 * The `karaoke` fixture: Chromium with the extension loaded from
 * ../extension, a brand new profile for every test, and helpers for
 * reaching the extension's code on a page (see ExtensionWorld).
 *
 * A new profile means YouTube sees a new visitor each time, and so may put
 * it in different experiments: running the suite several times
 * (YTKN_REPEAT) tries more of the versions of YouTube people are getting.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, chromium, expect } from '@playwright/test'
import { ExtensionWorld } from './extension-world.mjs'
import { recordYouTubeVersion } from './youtube.mjs'

/** The extension to test: ../extension, or another copy (YTKN_EXTENSION_PATH) */
export const EXTENSION_PATH = process.env.YTKN_EXTENSION_PATH
  ? resolve(process.env.YTKN_EXTENSION_PATH)
  : resolve(fileURLToPath(import.meta.url), '../../../extension')

/**
 * The fixes for YouTube's changes, as the website will publish them
 * (site/youtube.json, see remote-config.mjs): the extension uses this copy,
 * so a change to it is checked before it's published
 */
const REMOTE_CONFIG_PATH = resolve(fileURLToPath(import.meta.url), '../../../site/youtube.json')

/**
 * A signed-in YouTube account's cookies (see support/save-cookies.mjs), to
 * check YouTube as it is signed in, with Premium: how most nights are run.
 * Only from your own computer: YouTube may flag an account a robot uses
 * from GitHub's. The signed-in project uses them (playwright.config.mjs).
 */
export const COOKIES_PATH = process.env.YTKN_COOKIES ? resolve(process.env.YTKN_COOKIES) : null

/**
 * @typedef {Object} YouTubeLocale
 * @property {string} hl YouTube's language
 * @property {string} gl YouTube's country
 * @property {string} browser The browser's language (the extension's, too)
 */

export class Karaoke {
  /**
   * @param {import('@playwright/test').BrowserContext} context
   * @param {string} extensionId
   * @param {import('@playwright/test').Worker} serviceWorker
   */
  constructor(context, extensionId, serviceWorker) {
    this.context = context
    this.extensionId = extensionId
    this.serviceWorker = serviceWorker
    /** @type {WeakMap<import('@playwright/test').Page, Promise<ExtensionWorld>>} */
    this.worlds = new WeakMap()
  }

  /** The tab the browser opened with */
  get page() {
    return this.context.pages()[0]
  }

  /**
   * The extension's world on a page (see ExtensionWorld)
   * @param {import('@playwright/test').Page} page
   * @returns {Promise<ExtensionWorld>}
   */
  world(page = this.page) {
    if (!this.worlds.has(page)) this.worlds.set(page, ExtensionWorld.attach(page, this.extensionId))
    return this.worlds.get(page)
  }

  /**
   * Notes which YouTube this run got (see recordYouTubeVersion)
   * @param {import('@playwright/test').Page} page
   */
  recordYouTubeVersion(page = this.page) {
    return recordYouTubeVersion(page)
  }

  /**
   * The extension's own text for a message, in the language it's showing
   * @param {string} key
   */
  async message(key) {
    return (await this.world()).run(async (mod, key) => (await mod('i18n.mjs')).t(key), key)
  }

  /**
   * Changes the extension's settings, as the Kiosk would
   * @param {Partial<YTKNState>} changes
   */
  async setState(changes) {
    await (await this.world()).run(async (mod, changes) => (await mod('state.mjs')).State.update(changes), changes)
  }
}

/**
 * What the extension itself noticed of YouTube changing (see
 * youtube-changes.mjs): things only found by a fallback, menus it doesn't
 * know… Noted in the report, as a warning before something breaks.
 * @param {Karaoke} karaoke
 * @param {import('@playwright/test').TestInfo} testInfo
 */
async function noteYouTubeChanges(karaoke, testInfo) {
  try {
    const page = karaoke.context.pages().find(page => /youtube\.com/.test(page.url()))
    if (!page) return
    const signs = await (await karaoke.world(page)).run(async mod => (await mod('youtube-changes.mjs')).YouTubeChanges.recent())
    for (const sign of signs) {
      testInfo.annotations.push({ type: 'youtube-change', description: `${sign.kind}${sign.detail ? `: ${sign.detail}` : ''}` })
    }
  } catch {
    // The page may have gone: nothing to say, then
  }
}

export const test = base.extend({
  /** @type {YouTubeLocale} */
  youtubeLocale: [{ hl: 'en', gl: 'US', browser: 'en-US' }, { option: true }],
  /** The window's size: YouTube's watch page changes layout below about 1000px wide */
  youtubeViewport: [{ width: 1400, height: 900 }, { option: true }],
  /** Signed in, with the cookies in COOKIES_PATH (see playwright.config.mjs's signed-in project) */
  signedIn: [false, { option: true }],

  karaoke: async ({ youtubeLocale, youtubeViewport, signedIn, headless }, use, testInfo) => {
    // Profiles go in YTKN_PROFILE_DIR if set, so they're easy to find and
    // clear up; each is removed when its test is done
    const root = process.env.YTKN_PROFILE_DIR || tmpdir()
    const profile = await mkdtemp(join(root, 'ytkn-test-'))
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', // Branded Chrome can no longer load unpacked extensions from the command line
      headless,
      locale: youtubeLocale.browser,
      viewport: youtubeViewport,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        // The Player plays and changes keys without anyone clicking it first
        '--autoplay-policy=no-user-gesture-required',
        `--lang=${youtubeLocale.browser}`,
      ],
    })
    try {
      let [serviceWorker] = context.serviceWorkers()
      serviceWorker ??= await context.waitForEvent('serviceworker', { timeout: 15000 })
      const extensionId = new URL(serviceWorker.url()).host

      await context.addCookies([
        // Past the consent page YouTube shows in Europe ("reject all")
        { name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/', secure: true, sameSite: 'Lax' },
        { name: 'PREF', value: `hl=${youtubeLocale.hl}&gl=${youtubeLocale.gl}`, domain: '.youtube.com', path: '/', secure: true, sameSite: 'Lax' },
      ])
      if (signedIn) {
        if (!COOKIES_PATH) throw new Error('Signed-in checks need YTKN_COOKIES: see tests/README.md')
        await context.addCookies(JSON.parse(await readFile(COOKIES_PATH, 'utf8')))
      }
      // The repo's own fixes for YouTube's changes, rather than the published
      // ones (see REMOTE_CONFIG_PATH). Stored as if just fetched, so the
      // extension doesn't fetch the website's over them.
      const remoteConfig = JSON.parse(await readFile(REMOTE_CONFIG_PATH, 'utf8'))
      await serviceWorker.evaluate(data => chrome.storage.local.set({ 'ytkn-youtube-config': { fetchedAt: Date.now(), data } }), remoteConfig)
      context.pages()[0] ?? await context.newPage()

      const karaoke = new Karaoke(context, extensionId, serviceWorker)
      await use(karaoke)
      await noteYouTubeChanges(karaoke, testInfo)

      // The pages as they were when a check failed, for whoever fixes it
      if (testInfo.status !== testInfo.expectedStatus) {
        for (const [index, page] of context.pages().entries()) {
          const name = index === 0 ? 'page' : `page-${index + 1}`
          await testInfo.attach(`${name}.png`, { body: await page.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' }).catch(() => {})
          await testInfo.attach(`${name}-url.txt`, { body: page.url(), contentType: 'text/plain' }).catch(() => {})
        }
      }
    } finally {
      await context.close()
      await rm(profile, { recursive: true, force: true }).catch(() => {})
    }
  },
})

export { expect }
