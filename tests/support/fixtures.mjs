/**
 * The `karaoke` fixture: Chromium with the extension loaded from
 * ../extension, a brand new profile for every test, and helpers for
 * reaching the extension's code on a page (see ExtensionWorld).
 *
 * A new profile means YouTube sees a new visitor each time, and so may put
 * it in different experiments: running the suite several times
 * (YTKN_REPEAT) tries more of the versions of YouTube people are getting.
 */
import { mkdtemp, rm } from 'node:fs/promises'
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

export const test = base.extend({
  /** @type {YouTubeLocale} */
  youtubeLocale: [{ hl: 'en', gl: 'US', browser: 'en-US' }, { option: true }],

  karaoke: async ({ youtubeLocale, headless }, use, testInfo) => {
    // Profiles go in YTKN_PROFILE_DIR if set, so they're easy to find and
    // clear up; each is removed when its test is done
    const root = process.env.YTKN_PROFILE_DIR || tmpdir()
    const profile = await mkdtemp(join(root, 'ytkn-test-'))
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', // Branded Chrome can no longer load unpacked extensions from the command line
      headless,
      locale: youtubeLocale.browser,
      viewport: { width: 1400, height: 900 },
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
      context.pages()[0] ?? await context.newPage()

      const karaoke = new Karaoke(context, extensionId, serviceWorker)
      await use(karaoke)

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
