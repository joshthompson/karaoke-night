/**
 * A local server and a headless Chrome for make-video.mjs.
 *
 * The server has the extension (/extension/), the pages that run it with a
 * made-up night (/pages/, tools/store-screenshots/), the site's pictures
 * (/site/), this folder (/video/), and anything made along the way
 * (`made`, by path). Chrome may only load from it: anything else is
 * blocked, so nothing is ever asked of YouTube.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const FOLDERS = {
  extension: join(root, 'extension'),
  pages: join(root, 'tools/store-screenshots'),
  site: join(root, 'site'),
  video: join(root, 'youtube/video'),
}
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wav': 'audio/wav',
}

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

/**
 * Starts the server and Chrome
 * @param {Map<string, Buffer>} made Served by path, e.g. /thumbs/song0.png
 */
export async function start(made) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    // What a page sends back (the soundtrack), kept in made
    if (request.method === 'POST' && path.startsWith('/upload/')) {
      const chunks = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => {
        made.set(path, Buffer.concat(chunks))
        response.writeHead(204).end()
      })
      return
    }
    let body = made.get(path)
    if (!body) {
      const [, folder, rest] = path.match(/^\/(\w+)\/(.*)$/) ?? []
      const file = FOLDERS[folder] && normalize(join(FOLDERS[folder], rest))
      if (file && file.startsWith(FOLDERS[folder]) && existsSync(file)) body = readFileSync(file)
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

  const profile = mkdtempSync(join(tmpdir(), 'karaoke-night-video-'))
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', '--lang=en-GB',
    '--mute-audio', 'about:blank',
  ], { stdio: 'ignore' })
  const exited = new Promise(resolve => chrome.once('exit', resolve))

  /** Closes Chrome and the server, and deletes Chrome's profile */
  const stop = async () => {
    chrome.kill()
    await Promise.race([exited, sleep(5000)])
    if (chrome.exitCode === null) chrome.kill('SIGKILL')
    server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }

  try {
    const page = await connect(profile, origin)
    return { origin, page, stop }
  } catch (error) {
    await stop()
    throw error
  }
}

/**
 * @param {string} profile
 * @param {string} origin
 */
async function connect(profile, origin) {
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
  /** @type {string[]} Errors on the page */
  let errors = []
  /** @type {Set<string>} What Chrome was stopped from loading */
  const blocked = new Set()

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const callId = ++id
    const timer = setTimeout(() => {
      pending.delete(callId)
      reject(new Error(`Chrome didn't answer ${method} in 60 seconds${errors.length ? `. Errors on the page:\n${errors.join('\n')}` : ''}`))
    }, 60000)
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
      if (request.url.startsWith(`${origin}/`) || request.url.startsWith('data:') || request.url.startsWith('blob:')) {
        send('Fetch.continueRequest', { requestId }).catch(() => {})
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
   * Runs some JavaScript on the page and gives back what it comes to (run
   * again if the page's address changed meanwhile, even just its #hash)
   * @param {string} expression
   */
  const evaluate = async expression => {
    for (let tries = 0; ; tries++) {
      try {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
        return result.value
      } catch (error) {
        if (tries > 5 || !/navigated/.test(error.message)) throw error
        await sleep(200)
      }
    }
  }

  return {
    send,
    evaluate,
    blocked,

    /**
     * Opens a page at a size, and waits until it's ready: its body has a
     * ready attribute, its pictures have loaded and its fonts are in
     * @param {string} url
     * @param {{ width: number, height: number, scale?: number, timeout?: number }} size timeout in seconds
     */
    async open(url, { width, height, scale = 1, timeout = 30 }) {
      errors = []
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await send('Page.navigate', { url })
      const ready = () => evaluate(`document.readyState === 'complete' && document.body?.hasAttribute('ready')`).catch(() => false)
      for (let tries = 0; !await ready(); tries++) {
        if (tries > timeout * 10) throw new Error(`${url} wasn't ready after ${timeout} seconds${errors.length ? `:\n${errors.join('\n')}` : ''}`)
        await sleep(100)
      }
      await evaluate(`Promise.race([
        Promise.all([...document.images].map(image => image.decode().catch(() => {}))).then(() => document.fonts.ready),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]).then(() => new Promise(resolve => setTimeout(resolve, 400)))`)
      if (errors.length) console.warn(`  Errors on ${url}:\n${errors.map(error => `    ${error}`).join('\n')}`)
    },

    /**
     * A picture of the page as it is
     * @param {{ format?: 'png' | 'jpeg', quality?: number, clip?: { x: number, y: number, width: number, height: number, scale?: number } }=} options
     * @returns {Promise<Buffer>}
     */
    async capture({ format = 'png', quality, clip } = {}) {
      const shot = await send('Page.captureScreenshot', {
        format, ...(quality && { quality }), ...(clip && { clip: { scale: 1, ...clip } }), optimizeForSpeed: true,
      })
      return Buffer.from(shot.data, 'base64')
    },

    /** Errors on the page since it opened */
    get errors() {
      return errors
    },
  }
}
