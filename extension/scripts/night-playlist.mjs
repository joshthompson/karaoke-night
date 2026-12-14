import { Config } from './config.mjs'
import { formatDate } from './i18n.mjs'
import { State } from './state.mjs'
import { Storage } from './storage.mjs'
import { YouTubeApi } from './youtube-api.mjs'
import { RemoteConfig } from './remote-config.mjs'
import { PlaylistCover } from './playlist-cover.mjs'

/**
 * Each song queued goes into a private playlist of the night on the YouTube
 * account that's signed in, called "Karaoke Night - 9 Dec 2026". Turned on
 * in the Kiosk's settings (autoPlaylist).
 *
 * YouTube has no API for this that an extension can use without its own
 * Google sign-in, so this does what YouTube's own "Save to playlist" does,
 * with YouTube's internal API (see youtube-api.mjs). That can break whenever
 * YouTube changes it.
 *
 * One playlist a night: a song queued within REUSE_FOR of the playlist being
 * made goes in the same one, even after midnight. Each video goes in once.
 *
 * Only for users signed in to YouTube (see signedIn): the setting can't be
 * turned on otherwise, and nothing's sent if they've signed out since.
 */

/** How long after it's made a playlist is still tonight's */
const REUSE_FOR = 12 * 60 * 60 * 1000

/**
 * The night's playlist, in storage
 * @typedef {Object} YTKNNightPlaylist
 * @property {string} playlistId
 * @property {string} title
 * @property {number} createdAt
 * @property {string[]} videoIds Videos added so far
 */

/** Adds one song at a time, so two queued at once can't make two playlists */
let chain = Promise.resolve()

export const NightPlaylist = {
  /**
   * A song's just been queued: into tonight's playlist, if that's on
   * @param {YTKNVideo} video
   */
  add(video) {
    // (Turned off by the website's file, if it's started doing harm: see remote-config.mjs)
    if (!video?.id || RemoteConfig.isOff('nightPlaylist')) return
    chain = chain
      .then(() => addNow(video.id))
      .catch(error => console.log('YTKN Night playlist', error))
  },

  /**
   * Is someone signed in to YouTube here, so there's an account to make
   * the playlist on
   * @returns {Promise<boolean>}
   */
  signedIn() {
    return YouTubeApi.signedIn()
  },
}

/**
 * @param {string} videoId
 */
async function addNow(videoId) {
  if (!(await State.load()).autoPlaylist) return
  // (Not on YouTube Music either, whose pages have an API of their own)
  if (!(await NightPlaylist.signedIn())) return console.log('YTKN Night playlist: not signed in to YouTube')

  /** @type {YTKNNightPlaylist | undefined} */
  const saved = (await Storage.get(Config.PLAYLIST_STORAGE_KEY))?.[Config.PLAYLIST_STORAGE_KEY]
  const tonight = saved && Date.now() - saved.createdAt < REUSE_FOR ? saved : null
  if (tonight?.videoIds.includes(videoId)) return

  if (tonight) {
    if (await addToPlaylist(tonight.playlistId, videoId)) {
      await save({ ...tonight, videoIds: [...tonight.videoIds, videoId] })
      return
    }
    // Deleted since, perhaps: start another
  }
  const date = new Date()
  const title = `Karaoke Night - ${formatDate(date)}`
  const playlistId = await createPlaylist(title, videoId)
  await save({ playlistId, title, createdAt: Date.now(), videoIds: [videoId] })
  console.log(`YTKN Night playlist: made "${title}"`)
  // Its cover, in the card theme, with the date (without holding up the songs)
  PlaylistCover.upload(playlistId, { theme: (await State.load()).cardTheme, kind: 'night', date })
}

/**
 * @param {YTKNNightPlaylist} playlist
 */
async function save(playlist) {
  await Storage.set({ [Config.PLAYLIST_STORAGE_KEY]: playlist })
}

/**
 * @param {string} title
 * @param {string} videoId Its first song
 * @returns {Promise<string>} Its ID
 */
async function createPlaylist(title, videoId) {
  const result = await YouTubeApi.call('playlist/create', { title, privacyStatus: 'PRIVATE', videoIds: [videoId] })
  if (!result.playlistId) throw new Error('No playlist made')
  return result.playlistId
}

/**
 * @param {string} playlistId
 * @param {string} videoId
 * @returns {Promise<boolean>} Whether it went in
 */
async function addToPlaylist(playlistId, videoId) {
  try {
    const result = await YouTubeApi.call('browse/edit_playlist', {
      playlistId,
      actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId }],
    })
    return result.status === 'STATUS_SUCCEEDED'
  } catch (error) {
    console.log('YTKN Night playlist: couldn\'t add to it', error)
    return false
  }
}
