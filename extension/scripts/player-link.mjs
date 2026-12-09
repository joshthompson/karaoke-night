import { Config } from './config.mjs'
import { Storage, StorageMethod } from './storage.mjs'

/**
 * Connects the Kiosk to the Player, which runs in another tab.
 *
 * - The Kiosk sends commands (play/pause, restart, seek). Changes to the
 *   queue, speed, key and volume go through the queue and state instead, which the
 *   player follows.
 * - The player publishes its status a couple of times a second so the Kiosk
 *   can show progress. A status older than STALE_AFTER means no Player
 *   is open.
 */
const STALE_AFTER = 3000

/**
 * @typedef {Object} YTKNPlayerStatus
 * @property {string | null} itemId Queue item that's loaded, if any
 * @property {number} time Seconds
 * @property {number} duration Seconds, or 0 if unknown
 * @property {boolean} paused
 * @property {boolean} buffering Is the song waiting to load more before it can play
 * @property {number} rate Playback rate
 * @property {boolean} titleCard Is the intro title card showing
 * @property {boolean} ad Is an advert playing
 * @property {null | 'needs-click' | 'failed'} keyProblem Why the song's key change can't be heard
 * @property {null | 'needs-click' | 'failed'} lyricsProblem Why its lyrics can't be moved earlier (which holds the audio back)
 * @property {number} at When this was published
 */

/**
 * @typedef {'toggle-play' | 'restart' | 'seek'} YTKNPlayerAction
 */

export const PlayerLink = {
  /** @type {YTKNPlayerStatus | null} Latest status, kept up to date by the storage listener */
  status: null,

  /**
   * @param {YTKNPlayerAction} action
   * @param {*=} value
   */
  async send(action, value) {
    await Storage.set({
      [Config.PLAYER_COMMAND_STORAGE_KEY]: { action, value, id: Math.random().toString(36).slice(2), at: Date.now() },
    })
  },

  /** @type {((command: { action: YTKNPlayerAction, value?: * }) => void)[]} */
  commandListeners: [],

  /**
   * @param {(command: { action: YTKNPlayerAction, value?: * }) => void} listener
   */
  onCommand(listener) {
    PlayerLink.commandListeners.push(listener)
  },

  /** @type {((status: YTKNPlayerStatus | null) => void)[]} */
  statusListeners: [],

  /**
   * Called whenever the Player publishes its status
   * @param {(status: YTKNPlayerStatus | null) => void} listener
   */
  onStatus(listener) {
    PlayerLink.statusListeners.push(listener)
  },

  /**
   * @param {Omit<YTKNPlayerStatus, 'at'>} status
   */
  async publish(status) {
    await Storage.set({ [Config.PLAYER_STATUS_STORAGE_KEY]: { ...status, at: Date.now() } })
  },

  /** @returns {Promise<YTKNPlayerStatus | null>} */
  async load() {
    const storage = await Storage.get(Config.PLAYER_STATUS_STORAGE_KEY)
    PlayerLink.status = storage?.[Config.PLAYER_STATUS_STORAGE_KEY] ?? null
    return PlayerLink.status
  },

  /**
   * The status, if a Player is open
   * @returns {YTKNPlayerStatus | null}
   */
  live() {
    const status = PlayerLink.status
    return status && Date.now() - status.at < STALE_AFTER ? status : null
  },

  /**
   * Where the player got to in a song, so a reload can carry on from there
   * @param {string} itemId
   * @param {number} time
   */
  async savePosition(itemId, time) {
    await Storage.set({ [Config.PLAYER_POSITION_STORAGE_KEY]: { itemId, time } })
  },

  /**
   * @param {string} itemId
   * @returns {Promise<number>} Seconds, or 0 if this song hasn't been played
   */
  async loadPosition(itemId) {
    const storage = await Storage.get(Config.PLAYER_POSITION_STORAGE_KEY)
    const position = storage?.[Config.PLAYER_POSITION_STORAGE_KEY]
    return position?.itemId === itemId ? position.time : 0
  },
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== StorageMethod) return
  if (changes[Config.PLAYER_STATUS_STORAGE_KEY]) {
    PlayerLink.status = changes[Config.PLAYER_STATUS_STORAGE_KEY].newValue ?? null
    PlayerLink.statusListeners.forEach(listener => listener(PlayerLink.status))
  }
  const command = changes[Config.PLAYER_COMMAND_STORAGE_KEY]?.newValue
  // Ignore anything that took too long to arrive
  if (command && Date.now() - command.at < STALE_AFTER) {
    PlayerLink.commandListeners.forEach(listener => listener(command))
  }
})
