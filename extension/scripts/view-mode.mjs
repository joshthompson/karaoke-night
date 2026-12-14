import { Config } from './config.mjs'

/**
 * Which karaoke view this tab is showing:
 * - Kiosk: the host's controls. Never plays any sound.
 * - player: the screen for the audience. Plays the songs, and follows the
 *   queue and the Kiosk's commands.
 * - one screen: the Player, with Karaoke Controls in a drawer beside the
 *   song, for a night with just the one screen (see one-screen.mjs). It's
 *   the Player as far as everything else is concerned.
 *
 * They're remembered per tab in sessionStorage (rather than the URL) because
 * YouTube rewrites URLs and drops hashes as it navigates.
 */
/** @type {Set<() => void>} See ViewMode.onChange */
const changeListeners = new Set()
let changeQueued = false

/** Tells the listeners once, after whatever else is changing with it */
function changed() {
  if (changeQueued) return
  changeQueued = true
  queueMicrotask(() => {
    changeQueued = false
    changeListeners.forEach(listener => listener())
  })
}

export const ViewMode = {
  isKiosk() {
    return sessionStorage.getItem(Config.KIOSK_STORAGE_KEY) === '1'
  },

  /**
   * @param {boolean} open
   */
  setKiosk(open) {
    if (open) {
      sessionStorage.setItem(Config.KIOSK_STORAGE_KEY, '1')
      sessionStorage.removeItem(Config.ONE_SCREEN_STORAGE_KEY)
      ViewMode.setPlayer(false)
    } else {
      sessionStorage.removeItem(Config.KIOSK_STORAGE_KEY)
    }
    changed()
  },

  /** Is this tab the Player (opened with the #ytkn-play hash) */
  isPlayer() {
    // The Kiosk never navigates to #ytkn-play, so the hash means this tab
    // was opened (or navigated) as the Player
    if (window.location.hash === `#${Config.PLAYER_HASH}` && !ViewMode.isPlayerFlag()) {
      sessionStorage.removeItem(Config.KIOSK_STORAGE_KEY)
      ViewMode.setPlayer(true)
    }
    return ViewMode.isPlayerFlag() && !ViewMode.isKiosk()
  },

  isPlayerFlag() {
    return sessionStorage.getItem(Config.PLAYER_TAB_STORAGE_KEY) === '1'
  },

  /**
   * @param {boolean} open
   */
  setPlayer(open) {
    if (open) sessionStorage.setItem(Config.PLAYER_TAB_STORAGE_KEY, '1')
    else {
      sessionStorage.removeItem(Config.PLAYER_TAB_STORAGE_KEY)
      sessionStorage.removeItem(Config.ONE_SCREEN_STORAGE_KEY)
    }
    changed()
  },

  /** Is this tab one screen: the Player, with Karaoke Controls in a drawer (opened with #ytkn-one) */
  isOneScreen() {
    if (window.location.hash === `#${Config.ONE_SCREEN_HASH}` && sessionStorage.getItem(Config.ONE_SCREEN_STORAGE_KEY) !== '1') {
      sessionStorage.removeItem(Config.KIOSK_STORAGE_KEY)
      sessionStorage.setItem(Config.ONE_SCREEN_STORAGE_KEY, '1')
      ViewMode.setPlayer(true)
    }
    return ViewMode.isPlayer() && sessionStorage.getItem(Config.ONE_SCREEN_STORAGE_KEY) === '1'
  },

  /**
   * Makes this tab one screen (it becomes the Player too), or just the
   * Player again
   * @param {boolean} on
   */
  setOneScreen(on) {
    if (on) {
      sessionStorage.removeItem(Config.KIOSK_STORAGE_KEY)
      sessionStorage.setItem(Config.ONE_SCREEN_STORAGE_KEY, '1')
      sessionStorage.setItem(Config.PLAYER_TAB_STORAGE_KEY, '1')
    } else {
      sessionStorage.removeItem(Config.ONE_SCREEN_STORAGE_KEY)
    }
    changed()
  },

  /**
   * Calls back when this tab becomes the Kiosk, the Player or one screen,
   * or stops being any: only the two of them run all the time (see youtube.mjs)
   * @param {() => void} listener
   */
  onChange(listener) {
    changeListeners.add(listener)
  },
}
