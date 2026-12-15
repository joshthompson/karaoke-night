/**
 * Makes the Chrome Web Store's pictures, from the extension as it is now:
 *
 * - store/<language>/screenshot-1.png … screenshot-5.png, 1280×800, in
 *   every language the extension has
 * - store/general/promo-tile.png, 440×280 (the small promo tile), and
 *   store/general/marquee.png, 1400×560 (the marquee promo tile), once for
 *   every language: the store can't have a promo tile for each language,
 *   so they have no words but the name, and the screens on them are in
 *   English
 *
 * <language> is a folder of extension/_locales/, as the store's listing
 * languages are. The words around each screenshot are in
 * tools/store-screenshots/captions.json; the rest is the extension's own
 * text in that language.
 *
 *   node tools/make-store-screenshots.mjs                  everything
 *   node tools/make-store-screenshots.mjs de pt_BR         just these languages' screenshots
 *   node tools/make-store-screenshots.mjs general          just the promo tiles
 *
 * It needs Google Chrome (or set CHROME to another Chrome or Chromium). It
 * serves the pages in tools/store-screenshots/ to a headless Chrome, which
 * runs the extension's own Karaoke Controls and title card with a made-up
 * night of karaoke (see fake-extension.js). Chrome may only load from this
 * script's own server: anything else is blocked, so it never asks YouTube
 * for anything.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas, dither } from './pixel-canvas.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const pages = join(root, 'tools/store-screenshots')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const allLanguages = readdirSync(join(root, 'extension/_locales')).filter(name => !name.startsWith('.')).sort()
const asked = process.argv.slice(2)
const languages = asked.length ? asked.filter(name => name !== 'general') : allLanguages
/** The promo tiles too (see makeGeneral) */
const general = !asked.length || asked.includes('general')
const unknown = languages.filter(language => !allLanguages.includes(language))
if (unknown.length) fail(`No such language in extension/_locales: ${unknown.join(', ')}`)

const captions = JSON.parse(readFileSync(join(pages, 'captions.json'), 'utf8'))

/* The pictures, served to Chrome as they're made */

/** @type {Map<string, Buffer>} By path, e.g. /thumbs/song0.png or /raw/de/controls.png */
const made = new Map()
drawThumbnails()

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  let body = made.get(path)
  if (!body) {
    const [, folder, rest] = path.match(/^\/(extension|pages)\/(.*)$/) ?? []
    const file = folder && normalize(join(folder === 'pages' ? pages : join(root, 'extension'), rest))
    if (file && file.startsWith(root) && existsSync(file)) body = readFileSync(file)
    // As Chrome does for the extension's own CSS
    if (body && path.endsWith('.css')) body = Buffer.from(body.toString().replaceAll('chrome-extension://__MSG_@@extension_id__/', '/extension/'))
  }
  if (!body) {
    response.writeHead(404).end()
    return
  }
  response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`

/* Chrome */

/** @type {Set<string>} What Chrome was stopped from loading */
const blocked = new Set()
/** @type {Set<string>} Words that don't fit, in the language being made */
const problems = new Set()

const profile = mkdtempSync(join(tmpdir(), 'karaoke-night-store-'))
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', '--lang=en-GB', 'about:blank',
], { stdio: 'ignore' })
const exited = new Promise(resolve => chrome.once('exit', resolve))
/** Closes Chrome and the server, and deletes Chrome's profile */
async function stop() {
  chrome.kill()
  await Promise.race([exited, sleep(5000)])
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
process.on('SIGINT', () => stop().finally(() => process.exit(130)))

try {
  const page = await connect()
  for (const language of languages) {
    console.log(`${language}:`)
    await makeLanguage(page, language)
  }
  if (general) {
    console.log('general:')
    await makeGeneral(page)
  }
  if (blocked.size) console.log(`\nBlocked, as everything but ${origin} is:\n${[...blocked].map(url => `  ${url}`).join('\n')}`)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await stop()
}

/**
 * @param {Awaited<ReturnType<typeof connect>>} page
 * @param {string} language
 */
async function makeLanguage(page, language) {
  const words = { ...captions.en, ...captions[baseOf(language)], ...captions[language] }
  if (!captions[language] && !captions[baseOf(language)]) console.warn(`  No captions for ${language} in captions.json: they're in English`)
  const locale = (readMessages(language).locale?.message ?? language).replace('_', '-')
  await page.send('Emulation.setLocaleOverride', { locale: language === 'en' ? 'en-GB' : locale })
  const query = `lang=${language}`

  // The extension, as it looks in this language
  const raw = `/raw/${language}`
  made.set(`${raw}/controls.png`, await page.shoot(`${origin}/pages/kiosk.html?${query}`, { width: 1440, height: 900, scale: 2 }))
  made.set(`${raw}/stats.png`, await page.shoot(`${origin}/pages/kiosk.html?${query}&tab=stats&theme=light`, { width: 1440, height: 900, scale: 2 }))
  made.set(`${raw}/player-panel.png`, await page.shoot(`${origin}/pages/kiosk.html?${query}`, { width: 1440, height: 900, scale: 2, clip: '.ytkn-kiosk-player', from: '.ytkn-kiosk-now', to: '.ytkn-kiosk-settings' }))
  made.set(`${raw}/title-card.png`, await page.shoot(`${origin}/pages/title-card.html?${query}`, { width: 1280, height: 720, scale: 2 }))

  // Framed for the store, with the captions
  const out = join(root, 'store', language)
  mkdirSync(out, { recursive: true })
  made.set('/words.json', Buffer.from(JSON.stringify({ ...words, name: forYouTube(language) })))
  for (const n of [1, 2, 3, 4, 5]) {
    const png = await page.shoot(`${origin}/pages/frame.html?${query}&n=${n}`, { width: 1280, height: 800, scale: 1 })
    writeFileSync(join(out, `screenshot-${n}.png`), png)
  }
  console.log(`  store/${language}/: screenshot-1.png … screenshot-5.png`)
  for (const problem of problems) console.warn(`  Doesn't fit in Karaoke Controls: ${problem}`)
  problems.clear()
}

/**
 * The promo tiles (promo-tile.html, marquee.html), in store/general/: the
 * same in every language, with Karaoke Controls and the Player in English
 * on their screens (the TV's lyrics higher on the small tile, clear of the
 * laptop in front of it)
 * @param {Awaited<ReturnType<typeof connect>>} page
 */
async function makeGeneral(page) {
  await page.send('Emulation.setLocaleOverride', { locale: 'en-GB' })
  const raw = '/raw/general'
  made.set(`${raw}/controls.png`, await page.shoot(`${origin}/pages/kiosk.html?lang=en`, { width: 1440, height: 900, scale: 2 }))
  made.set(`${raw}/player-tile.png`, await page.shoot(`${origin}/pages/player.html?lang=en&lyrics=37.5`, { width: 1280, height: 720, scale: 2 }))
  made.set(`${raw}/player-marquee.png`, await page.shoot(`${origin}/pages/player.html?lang=en&lyrics=33`, { width: 1280, height: 720, scale: 2 }))
  const out = join(root, 'store/general')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'promo-tile.png'), await page.shoot(`${origin}/pages/promo-tile.html`, { width: 440, height: 280, scale: 1 }))
  writeFileSync(join(out, 'marquee.png'), await page.shoot(`${origin}/pages/marquee.html`, { width: 1400, height: 560, scale: 1 }))
  console.log('  store/general/: promo-tile.png, marquee.png')
}

/** @param {string} language e.g. pt_BR */
function baseOf(language) {
  return language.split('_')[0]
}

/**
 * A language's messages, with what it's missing from its base language and English
 * @param {string} language
 * @returns {Record<string, { message: string }>}
 */
function readMessages(language) {
  const read = name => {
    const file = join(root, 'extension/_locales', name, 'messages.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  }
  return { ...read('en'), ...read(baseOf(language)), ...read(language) }
}

/**
 * The extension's name, as the store shows it in this language, split into
 * "Karaoke Night" and the rest, e.g. "for YouTube" (without its brackets)
 * @param {string} language
 */
function forYouTube(language) {
  const name = readMessages(language).extName.message
  const rest = name.replace('Karaoke Night', '').trim().replace(/^[(（]\s*|\s*[)）]$/g, '')
  return { title: 'Karaoke Night', rest }
}

/* Talking to Chrome */

async function connect() {
  const portFile = join(profile, 'DevToolsActivePort')
  for (let tries = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); tries++) {
    if (tries > 100) throw new Error(`Chrome didn't start: ${CHROME}`)
    await sleep(100)
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })

  let id = 0
  /** @type {Map<number, { resolve: Function, reject: Function }>} */
  const pending = new Map()
  /** @type {string[]} Errors on the page being shot */
  let errors = []
  /** @type {Set<string>} Words that don't fit, on the page being shot */
  const tooLong = new Set()
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const callId = ++id
    // A page that's stuck doesn't answer at all
    const timer = setTimeout(() => {
      pending.delete(callId)
      reject(new Error(`Chrome didn't answer ${method} in 30 seconds${errors.length ? `. Errors on the page:\n${errors.join('\n')}` : ''}`))
    }, 30000)
    pending.set(callId, {
      resolve: value => { clearTimeout(timer); resolve(value) },
      reject: error => { clearTimeout(timer); reject(error) },
    })
    socket.send(JSON.stringify({ id: callId, method, params }))
  })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const call = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) call?.reject(new Error(message.error.message))
      else call?.resolve(message.result)
    } else if (message.method === 'Fetch.requestPaused') {
      const { requestId, request } = message.params
      if (request.url.startsWith(`${origin}/`) || request.url.startsWith('data:')) {
        send('Fetch.continueRequest', { requestId }).catch(() => {}) // The page has moved on
      } else {
        blocked.add(request.url)
        send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
      }
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails
      errors.push(details.exception?.description ?? details.text)
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '))
    }
  }

  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await send('Runtime.enable')
  await send('Page.enable')

  /**
   * Runs some JavaScript on the page, and gives back what it comes to. Chrome
   * gives up on it if the page's address changes meanwhile, even just its
   * #hash (as Karaoke Controls' does): then it's run again.
   * @param {string} expression
   */
  const evaluate = async expression => {
    for (let tries = 0; ; tries++) {
      try {
        return (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value
      } catch (error) {
        if (tries > 5 || !/navigated/.test(error.message)) throw error
        await sleep(200)
      }
    }
  }

  return {
    send,
    /**
     * A screenshot of a page, once it's ready (its body has a ready attribute)
     * @param {string} url
     * @param {{ width: number, height: number, scale: number, clip?: string, from?: string, to?: string }} options
     *   clip: only this element; from: starting at the top of this one; to: ending at the bottom of this one
     * @returns {Promise<Buffer>}
     */
    async shoot(url, { width, height, scale, clip, from, to }) {
      errors = []
      tooLong.clear()
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await send('Page.navigate', { url })
      const ready = () => evaluate(`document.readyState === 'complete' && document.body?.hasAttribute('ready')`).catch(() => false)
      for (let tries = 0; !await ready(); tries++) {
        if (tries > 100) throw new Error(`${url} wasn't ready after 10 seconds${errors.length ? `:\n${errors.join('\n')}` : ''}`)
        await sleep(100)
      }
      // Its pictures loaded, and a moment for anything still moving to settle
      // (Lazy pictures out of sight never load, so not forever)
      await evaluate(`Promise.race([
        Promise.all([...document.images].map(image => image.decode().catch(() => {}))).then(() => document.fonts.ready),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]).then(() => new Promise(resolve => setTimeout(resolve, 400)))`)
      if (errors.length) console.warn(`  Errors on ${url}:\n${errors.map(error => `    ${error}`).join('\n')}`)
      // What the page found doesn't fit (see kiosk.html)
      for (const problem of await evaluate('window.tooLong ?? []')) tooLong.add(problem)
      let region
      if (clip) {
        region = await evaluate(`(() => {
          const box = document.querySelector(${JSON.stringify(clip)}).getBoundingClientRect()
          const top = ${from ? `document.querySelector(${JSON.stringify(from)}).getBoundingClientRect().top - 12` : 'box.top'}
          const bottom = ${to ? `document.querySelector(${JSON.stringify(to)}).getBoundingClientRect().bottom + 12` : 'box.bottom'}
          return { x: box.left, y: top, width: box.width, height: Math.min(bottom, innerHeight) - top, scale: 1 }
        })()`)
      }
      const shot = await send('Page.captureScreenshot', { format: 'png', ...(region && { clip: region }) })
      for (const problem of tooLong) problems.add(problem)
      return Buffer.from(shot.data, 'base64')
    },
  }
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

/* Made-up songs' thumbnails, as pixel art (no YouTube in the pictures) */

function drawThumbnails() {
  const W = 64, H = 36, SCALE = 6
  // [animal seed, top colour, bottom colour, light colour]
  const SCENES = [
    [172, '#1b0b3a', '#6a2fb5', '#ffe066'], [446, '#0b2a3a', '#1f8a9a', '#ff8fc7'], [390, '#3a0b25', '#c2306f', '#7ad7ff'],
    [22, '#0e2a12', '#3f9a3a', '#ffe066'], [913, '#2a1a05', '#c27a1a', '#ff7ad9'], [57, '#0b1a3a', '#2f5ad0', '#ffe066'],
    [301, '#2a0b3a', '#9a2fb5', '#9dff8a'], [777, '#3a1a0b', '#d0502f', '#7ad7ff'], [64, '#0b3a33', '#1a9a7a', '#ffb35c'],
    [128, '#1a0b2a', '#5a2fa0', '#ff5c86'],
  ]
  const NOTES = ['#ff7ad9', '#7ad7ff', '#ffe066', '#9dff8a']
  SCENES.forEach(([seed, top, bottom, light], n) => {
    const small = createCanvas(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) small.set(x, y, dither(x, y, y / H) ? bottom : top)
    // A spotlight
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(x - 40) < 4 + y * 0.45) small.tint(x, y, light, 0.18)
    // The stage, a singer and some notes
    small.rect(0, H - 5, W, 5, '#160a22')
    small.rect(0, H - 5, W, 1, light)
    small.animal(seed, 30, H - 23)
    for (let i = 0; i < 4; i++) {
      const x = 6 + i * 6 + (i % 2) * 2, y = 6 + (i % 3) * 5, colour = NOTES[(i + n) % NOTES.length]
      small.rect(x, y + 3, 2, 2, colour)
      small.rect(x + 1, y, 1, 4, colour)
      small.set(x + 2, y, colour)
    }
    small.text(3, H - 11, 'KARAOKE', '#ffffff')
    const big = createCanvas(W * SCALE, H * SCALE)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const colour = small.get(x, y)
      if (colour) big.rect(x * SCALE, y * SCALE, SCALE, SCALE, colour)
    }
    made.set(`/thumbs/song${n}.png`, big.png())
  })
}
