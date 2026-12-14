/**
 * Fixes for YouTube's changes that don't wait for a Chrome Web Store review:
 * selectors and a few settings, as data, in a small file on the project's
 * website (site/youtube.json, published by the Pages workflow).
 *
 * The background script fetches it once a day, and when Karaoke Controls
 * opens if it's an hour old, and keeps it in storage (see
 * RemoteConfig.refresh). Pages read it from there (RemoteConfig.load), and
 * youtube-dom.mjs tries its selectors before the ones built into the code.
 * Anything missing, or that fails a sanity check, is left out, and the
 * built-in ones are used as ever.
 *
 * Data only, never code: Manifest V3 and the store's rules forbid running
 * code from elsewhere. Selector strings, numbers in a known range and
 * on/off switches. Nothing from the file goes near innerHTML or eval: the
 * selectors are only ever given to querySelector, matches and closest.
 *
 * The file:
 *
 *   {
 *     "version": 1,
 *     "selectors": { "watchPlayer": ["ytd-watch-flexy ytd-player#ytd-player"], … },
 *     "numbers": { "stuckAfter": 45000, … },
 *     "off": { "menuItems": false, "preview": false, "nightPlaylist": false }
 *   }
 *
 * The names in "selectors" are those in youtube-dom.mjs's WAYS; the
 * numbers' are in NUMBERS below.
 */

/** Where it's published (see .github/workflows/pages.yml) */
export const REMOTE_CONFIG_URL = 'https://joshthompson.github.io/karaoke-night/youtube.json'

/** Kept in chrome.storage.local as { fetchedAt, data } */
export const REMOTE_CONFIG_STORAGE_KEY = 'ytkn-youtube-config'

/** How often it's fetched again (ms) */
const REFRESH_EVERY = 24 * 60 * 60 * 1000

/**
 * How old it can be when Karaoke Controls opens (ms): sooner than a day, so
 * a fix published on the afternoon of a party reaches that night. A request
 * to GitHub Pages, never YouTube.
 */
export const KIOSK_REFRESH_EVERY = 60 * 60 * 1000

/** The file's format. One with another number is ignored, for a later extension. */
const FORMAT = 1

/** Bigger than any sensible file: anything over is ignored */
const MAX_BYTES = 64 * 1024

/** Longest selector taken from the file */
const MAX_SELECTOR = 300

/**
 * The numbers the file can set, and the range each must be in
 * @type {Record<string, { min: number, max: number }>}
 */
export const NUMBERS = {
  /** player.mjs: a song that hasn't started this long after its page opened can't be played (ms) */
  stuckAfter: { min: 15000, max: 180000 },
  /** player.mjs: how long YouTube's error must stay before it counts (ms) */
  errorAfter: { min: 500, max: 20000 },
  /** player.mjs: how long the Player says it can't play a song before skipping it (ms) */
  skipAfter: { min: 2000, max: 60000 },
  /** player.mjs: how many songs in a row can fail before the Player waits for the host */
  failsBeforeWaiting: { min: 1, max: 10 },
  /** video-menu.mjs: how long after a click to look for the menu it opened (ms) */
  menuWait: { min: 300, max: 10000 },
  /** youtube-dom.mjs: how far a video's length can be from the song's before it may be an advert (s) */
  advertLengthSlack: { min: 1, max: 60 },
}

/** Features the file can turn off, if one starts doing harm, until a fix is out */
export const SWITCHES = ['menuItems', 'preview', 'nightPlaylist', 'playlistCovers', 'requesterNames']

/** @type {any} What the file says, once loaded and checked */
let config = { selectors: {}, numbers: {}, off: {} }
let loaded = null

export const RemoteConfig = {
  /**
   * Reads what was fetched last from storage, and follows it when it's
   * fetched again. For pages: once, before they look at YouTube's page.
   * @returns {Promise<void>}
   */
  load() {
    loaded ??= (async () => {
      try {
        const stored = (await chrome.storage.local.get(REMOTE_CONFIG_STORAGE_KEY))[REMOTE_CONFIG_STORAGE_KEY]
        RemoteConfig.use(stored?.data)
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === 'local' && changes[REMOTE_CONFIG_STORAGE_KEY]) RemoteConfig.use(changes[REMOTE_CONFIG_STORAGE_KEY].newValue?.data)
        })
      } catch (error) {
        // (The extension may be gone from under the page: the built-in ones, then)
        console.debug('YTKN RemoteConfig', error)
      }
    })()
    return loaded
  },

  /**
   * Takes a file's data, keeping only what passes the checks
   * @param {any} data
   */
  use(data) {
    config = sanitize(data)
  },

  /**
   * The file's selectors for a thing, which come before the built-in ones
   * @param {string} name
   * @returns {string[]}
   */
  selectors(name) {
    return config.selectors[name] ?? []
  },

  /**
   * A number from the file, or the built-in one
   * @param {keyof NUMBERS} name
   * @param {number} builtIn
   * @returns {number}
   */
  number(name, builtIn) {
    return config.numbers[name] ?? builtIn
  },

  /**
   * Has the file turned a feature off?
   * @param {string} feature One of SWITCHES
   * @returns {boolean}
   */
  isOff(feature) {
    return config.off[feature] === true
  },

  /**
   * For the background script: fetches the file again if it's a day old,
   * or as old as olderThan says. Fetched with no cookies or credentials, so
   * GitHub Pages sees only that someone asked for it, from which IP address
   * (see the privacy policy).
   * @param {{ force?: boolean, olderThan?: number }=} options olderThan in ms
   * @returns {Promise<void>}
   */
  async refresh({ force = false, olderThan = REFRESH_EVERY } = {}) {
    const stored = (await chrome.storage.local.get(REMOTE_CONFIG_STORAGE_KEY))[REMOTE_CONFIG_STORAGE_KEY]
    const started = Date.now()
    if (!force && stored?.fetchedAt && started - stored.fetchedAt < olderThan) return
    let data
    try {
      const response = await fetch(REMOTE_CONFIG_URL, { cache: 'no-cache', credentials: 'omit' })
      if (!response.ok) return
      const text = await response.text()
      if (text.length > MAX_BYTES) return
      data = JSON.parse(text)
    } catch {
      // Offline, or the file's broken: what was fetched last stays
      return
    }
    if (data?.version !== FORMAT) return
    // Something newer was stored while this was fetched (the YouTube check
    // puts the repo's own copy in, see tests/support/fixtures.mjs): it stays
    const now = (await chrome.storage.local.get(REMOTE_CONFIG_STORAGE_KEY))[REMOTE_CONFIG_STORAGE_KEY]
    if (now?.fetchedAt && now.fetchedAt > started) return
    await chrome.storage.local.set({ [REMOTE_CONFIG_STORAGE_KEY]: { fetchedAt: Date.now(), data } })
  },
}

/**
 * The parts of a file that pass the checks
 * @param {any} data
 * @returns {{ selectors: Record<string, string[]>, numbers: Record<string, number>, off: Record<string, boolean> }}
 */
export function sanitize(data) {
  const clean = { selectors: {}, numbers: {}, off: {} }
  if (!data || typeof data !== 'object' || data.version !== FORMAT) return clean
  for (const [name, list] of Object.entries(data.selectors ?? {})) {
    if (!/^\w+$/.test(name) || !Array.isArray(list)) continue
    const good = list.filter(isSafeSelector).slice(0, 10)
    if (good.length) clean.selectors[name] = good
  }
  for (const [name, value] of Object.entries(data.numbers ?? {})) {
    const range = NUMBERS[name]
    if (range && typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max) {
      clean.numbers[name] = value
    }
  }
  for (const feature of SWITCHES) {
    if (data.off?.[feature] === true) clean.off[feature] = true
  }
  return clean
}

/**
 * A string that's a selector, and only a selector: one the browser accepts,
 * short, with no braces (so it can't end one CSS rule and start another, if
 * anyone ever put one in a style)
 * @param {unknown} selector
 * @returns {boolean}
 */
export function isSafeSelector(selector) {
  if (typeof selector !== 'string' || !selector.trim() || selector.length > MAX_SELECTOR || /[{}]/.test(selector)) return false
  // Where there's no DOM to ask (the background script, or Node in the
  // tests), the browser's own check comes later, in the page
  if (typeof document === 'undefined') return true
  try {
    document.createDocumentFragment().querySelector(selector)
    return true
  } catch {
    return false
  }
}
