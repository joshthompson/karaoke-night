/**
 * Saves a YouTube account's cookies, for the YouTube check's signed-in
 * project (see README.md). Opens a browser: sign in to the test account
 * (not your own), then press Enter in the terminal. The cookies are written to the
 * file given, which should be somewhere outside the project, as they're
 * as good as the account's password.
 *
 *   node support/save-cookies.mjs ~/.config/karaoke-night/youtube-cookies.json
 *
 * Then: YTKN_COOKIES=~/.config/karaoke-night/youtube-cookies.json npm test
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { chromium } from '@playwright/test'

const file = process.argv[2]
if (!file) {
  console.error('Where to save them? node support/save-cookies.mjs <file>')
  process.exit(1)
}

const profile = await mkdtemp(join(tmpdir(), 'ytkn-sign-in-'))
const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: false, viewport: null })
let cookies = []
try {
  const page = context.pages()[0] ?? await context.newPage()
  await page.goto('https://accounts.google.com/ServiceLogin?service=youtube&continue=https://www.youtube.com/')
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  await terminal.question('Sign in to the test account in the window, then press Enter here. ')
  terminal.close()
  cookies = await context.cookies()
} finally {
  await context.close().catch(() => {})
  await rm(profile, { recursive: true, force: true }).catch(() => {})
}
const youtube = cookies.filter(cookie => /(^|\.)(youtube|google)\.com$/.test(cookie.domain.replace(/^\./, '')))
if (!youtube.some(cookie => cookie.name === 'SAPISID' || cookie.name === '__Secure-3PAPISID')) {
  console.error('No signed-in cookies: did the sign-in finish?')
  process.exit(1)
}
await mkdir(dirname(resolve(file)), { recursive: true })
await writeFile(resolve(file), JSON.stringify(youtube, null, 2), { mode: 0o600 })
console.log(`Saved ${youtube.length} cookies to ${resolve(file)}`)
