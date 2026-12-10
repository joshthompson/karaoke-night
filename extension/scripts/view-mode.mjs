import { Config } from './config.mjs'

/**
 * Which karaoke view this tab is showing:
 * - Kiosk: the host's controls. Never plays any sound.
 * - player: the screen for the audience. Plays the songs, and follows the
 *   queue and the Kiosk's commands.
 *
 * Both are remembered per tab in sessionStorage (rather than the URL) because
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
    else sessionStorage.removeItem(Config.PLAYER_TAB_STORAGE_KEY)
    changed()
  },

  /**
   * Calls back when this tab becomes the Kiosk or the Player, or stops being
   * either: only the two of them run all the time (see youtube.mjs)
   * @param {() => void} listener
   */
  onChange(listener) {
    changeListeners.add(listener)
  },
}
