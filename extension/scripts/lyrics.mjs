import { Config } from './config.mjs'
import { State } from './state.mjs'
import { Storage } from './storage.mjs'

/**
 * Lining a song's lyrics up with its music, for karaoke uploads whose words
 * come up too early or too late: a song's `lyrics` setting, in seconds.
 *
 * - Negative moves the lyrics earlier: the Player holds the audio back
 *   (see pitch.mjs), for words that come up after they're sung.
 * - Positive moves them later: the Player holds the picture back (see
 *   video-delay.mjs), for words that come up before they're sung.
 *
 * Each video's setting is remembered, so a badly synced upload is right the
 * next time anyone queues it.
 */

/** How far either way, in seconds. Holding the picture back keeps this many seconds of frames. */
export const MAX_LYRICS = 1.5
export const LYRICS_STEP = 0.1

/**
 * @param {number=} seconds
 * @returns {number} A tenth of a second within ±MAX_LYRICS
 */
export function clampLyrics(seconds) {
  const tenths = Math.round((Number(seconds) || 0) * 10) / 10
  return Math.max(-MAX_LYRICS, Math.min(MAX_LYRICS, tenths))
}

export const LyricsMemory = {
  /**
   * @param {string} videoId
   * @returns {Promise<number>} The setting last used for this video, or 0
   */
  async get(videoId) {
    if (!(await State.load()).rememberOffsets) return 0
    const saved = (await Storage.get(Config.LYRICS_STORAGE_KEY))[Config.LYRICS_STORAGE_KEY] ?? {}
    return clampLyrics(saved[videoId])
  },

  /**
   * @param {string} videoId
   * @param {number} seconds 0 forgets it
   */
  async set(videoId, seconds) {
    if (!(await State.load()).rememberOffsets) return
    const saved = (await Storage.get(Config.LYRICS_STORAGE_KEY))[Config.LYRICS_STORAGE_KEY] ?? {}
    const value = clampLyrics(seconds)
    if ((saved[videoId] ?? 0) === value) return
    if (value) saved[videoId] = value
    else delete saved[videoId]
    await Storage.set({ [Config.LYRICS_STORAGE_KEY]: saved })
  },
}
