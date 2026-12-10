import { Config } from './config.mjs'
import { Playlists } from './playlists.mjs'
import { Search } from './search.mjs'
import { Storage } from './storage.mjs'

/**
 * Song requests: guests add songs to a collaborative YouTube playlist from
 * their phones, by scanning the Player's QR code of its invite link, in
 * YouTube's own app. The Kiosk lists what they've added, for the host to
 * queue (picking who's singing) or turn down.
 *
 * There's no server: the playlist is the inbox. Its page is fetched like
 * any other playlist's (see Playlists.page), only when the Kiosk opens, when
 * a song finishes and from the host's refresh button, never on a timer, so
 * YouTube sees no more than a person opening the playlist now and then.
 *
 * The host's answers are kept by playlist, so a request queued or turned
 * down doesn't come back. They're kept by video, as that's all the
 * playlist's page gives (not who added it, nor which time it was added).
 */

/** The most answers kept for each playlist: the oldest go first */
const MAX_ANSWERED = 500

export const Requests = {
  /**
   * Is it turned on, with a playlist to take requests in
   * @param {YTKNState} state
   */
  isOn(state) {
    return !!state.requests && !!state.requestsLink && !!state.requestsPlaylist
  },

  /**
   * An invite link pasted in the settings: the playlist it's for, and the
   * whole link for the QR code (the invite part is what lets guests add to
   * it). Only a link will do: a playlist's ID on its own can't be scanned.
   * @param {string} text
   * @returns {{ link: string, id: string } | null}
   */
  parseLink(text) {
    const trimmed = text.trim()
    if (!/(^|[/.])youtube\.com\//i.test(trimmed)) return null
    const id = Search.linkedPlaylistId(trimmed)
    if (!id) return null
    return { link: /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`, id }
  },

  /**
   * The requests waiting for the host: the playlist's songs that haven't been
   * queued or turned down, the newest first (guests add to the end)
   * @param {string} playlistId
   * @returns {Promise<YTKNVideo[] | null>} null if there's no such playlist, or it's private
   */
  async load(playlistId) {
    const [found, answered] = await Promise.all([Playlists.page(playlistId), loadAnswered()])
    if (!found) return null
    const done = new Set(answered[playlistId] ?? [])
    const seen = new Set()
    return [...found.page.videos].reverse()
      .filter(video => !done.has(video.id) && !seen.has(video.id) && seen.add(video.id))
  },

  /**
   * The host's queued or turned down a request: it doesn't come back
   * @param {string} playlistId
   * @param {string} videoId
   */
  async answer(playlistId, videoId) {
    const answered = await loadAnswered()
    const list = (answered[playlistId] ?? []).filter(id => id !== videoId)
    answered[playlistId] = [...list, videoId].slice(-MAX_ANSWERED)
    await Storage.set({ [Config.REQUESTS_STORAGE_KEY]: answered })
  },
}

/** @returns {Promise<Record<string, string[]>>} The requests answered, by playlist */
async function loadAnswered() {
  return (await Storage.get(Config.REQUESTS_STORAGE_KEY))?.[Config.REQUESTS_STORAGE_KEY] ?? {}
}
