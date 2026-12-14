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
 * - When the Player closes (or stops being the Player) it says so at once
 *   over a BroadcastChannel, which every YouTube page can hear, so the
 *   Kiosk needn't wait for its status to go stale (see closed).
 */
const STALE_AFTER = 3000

/** Where the Player says it's closing */
const CLOSING_CHANNEL = 'ytkn-player-closing'
/** @type {BroadcastChannel | null} The Player's end of it */
let closingChannel = null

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
 * @property {YTKNSongErrorStatus | null} songError YouTube can't play the first song in the queue (see checkSongError in player.mjs)
 * @property {{ title: string, reason: string, at: number } | null} skipped A song skipped just now because YouTube couldn't play it
 * @property {number} at When this was published
 */

/**
 * @typedef {Object} YTKNSongErrorStatus
 * @property {string} itemId
 * @property {string} title
 * @property {string} reason What YouTube says is wrong, or the Player's own words if it says nothing
 * @property {number | null} skipAt When the Player will skip it
 * @property {boolean} waiting Too many songs have failed in a row: the Player's waiting for the host to skip it
 */

/**
 * skip-intro: cut a song's intro short and start the song
 * @typedef {'toggle-play' | 'restart' | 'seek' | 'skip-intro' | 'play-awards'} YTKNPlayerAction
 */

export const PlayerLink = {
  /** @type {YTKNPlayerStatus | null} Latest status, kept up to date by the storage listener */
  status: null,

  /** When the session last woke up (see sleep.mjs), or 0 */
  wokeAt: 0,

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

  /**
   * The Player: its window is closing, or it's stopped being the Player.
   * Safe to call as the page goes away: the message is sent straight off.
   */
  closed() {
    closingChannel ??= new BroadcastChannel(CLOSING_CHANNEL)
    closingChannel.postMessage({ closed: true, at: Date.now() })
    // And for any Kiosk that opens later (if this gets out before the page goes)
    Storage.set({ [Config.PLAYER_STATUS_STORAGE_KEY]: null }).catch(() => {})
  },

  /** @returns {Promise<YTKNPlayerStatus | null>} */
  async load() {
    const storage = await Storage.get(Config.PLAYER_STATUS_STORAGE_KEY)
    PlayerLink.status = storage?.[Config.PLAYER_STATUS_STORAGE_KEY] ?? null
    return PlayerLink.status
  },

  /**
   * The status, if a Player is open. Just after the session wakes up, the
   * Player's last status is from before it slept: it counts for a moment,
   * till the Player sends a new one.
   * @returns {YTKNPlayerStatus | null}
   */
  live() {
    const status = PlayerLink.status
    return status && Date.now() - Math.max(status.at, PlayerLink.wokeAt) < STALE_AFTER ? status : null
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

/** The Kiosk: the Player's closed, so no status is live any more */
new BroadcastChannel(CLOSING_CHANNEL).onmessage = event => {
  if (!event.data?.closed) return
  // Unless a new Player has already reported in since
  if (PlayerLink.status && PlayerLink.status.at > event.data.at) return
  PlayerLink.status = null
  PlayerLink.statusListeners.forEach(listener => listener(null))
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
