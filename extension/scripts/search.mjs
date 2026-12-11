import { lang, t } from './i18n.mjs'
import { searchQuery } from './search-words.mjs'
import { YouTubeApi } from './youtube-api.mjs'
import { YouTubeChanges } from './youtube-changes.mjs'
import {
  extractInitialData, extractPlayerResponse, firstContinuation, hasUnreadVideos,
  parsePlayerResponse, parsePlaylistPage, parsePlaylists, parseResults,
} from './youtube-data.mjs'

/** What YouTube video IDs look like */
const VIDEO_ID = /^[\w-]{11}$/
/** What YouTube playlist IDs look like, pasted on their own (PL…, OLAK5uy_… for albums, and so on) */
const PLAYLIST_ID = /^(?:PL|OLAK5uy_|UU|FL|RDCLAK5uy_)[\w-]{10,}$/

/**
 * Some videos, and a token for the next lot if there are more (see more)
 * @typedef {Object} YTKNVideoPage
 * @property {YTKNVideo[]} videos
 * @property {string | null} more
 */

/**
 * A playlist on YouTube, as listed. count is YouTube's own text ("372
 * videos"), in the language YouTube's showing.
 * @typedef {Object} YTKNPlaylistInfo
 * @property {string} id
 * @property {string} title
 * @property {string=} channel
 * @property {string=} count
 * @property {string=} image
 */

/**
 * YouTube (Google) stopped a search to check it's a person searching: too
 * many searches from this connection, it thinks. Its search page then
 * redirects to a page of Google's to do the check on (google.com/sorry/…),
 * which can't be read from here. That's for the person to do, in a tab of
 * their own (url).
 *
 * It must never come to that: anyone stopped is stopped on all of YouTube
 * and Google, not just here. So everything here asks as little of YouTube
 * as it can: one search at a time, for each thing typed (never several to
 * merge), and none again that's just been done (see remembered). This is
 * for if it happens anyway: to say so, rather than that searching failed,
 * and for nothing more to be searched for until asked.
 */
export class YouTubeCheckError extends Error {
  /** @param {string} url The search's page on YouTube, which shows the check */
  constructor(url) {
    super('YouTube wants to check this is a person searching')
    this.url = url
  }
}

/**
 * Searches just done, by exactly what was searched for, kept for the tab
 * (sessionStorage, so through the Kiosk being reloaded): going back to one
 * (deleting what was typed, picking a kind of video again, reopening the
 * Kiosk) doesn't search YouTube again. For RECENT_FOR, the latest RECENT_KEPT.
 */
const RECENT_KEY = 'ytkn-searches'
const RECENT_FOR = 30 * 60 * 1000
const RECENT_KEPT = 40

/** @type {Map<string, { found: any, at: number }>} */
const recent = (() => {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? '[]'))
  } catch {
    return new Map()
  }
})()

/**
 * What a search found, from recent if it's just been done, or else from
 * YouTube (and then kept in recent)
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} search
 * @returns {Promise<T>}
 */
async function remembered(key, search) {
  const kept = recent.get(key)
  if (kept && Date.now() - kept.at < RECENT_FOR) return kept.found
  const found = await search()
  recent.delete(key)
  recent.set(key, { found, at: Date.now() })
  for (const [old, entry] of recent) {
    if (recent.size > RECENT_KEPT || Date.now() - entry.at >= RECENT_FOR) recent.delete(old)
  }
  try {
    sessionStorage.setItem(RECENT_KEY, JSON.stringify([...recent]))
  } catch {
    // Full: they're just kept for this page, then
  }
  return found
}

/**
 * A YouTube search page's HTML. Searching never redirects, unless YouTube
 * wants to check it's a person searching (see YouTubeCheckError).
 * @param {string} url e.g. /results?search_query=…
 * @param {AbortSignal=} signal
 * @returns {Promise<string>}
 */
async function searchPage(url, signal) {
  const response = await fetch(url, { credentials: 'include', signal, redirect: 'manual' })
  if (response.type === 'opaqueredirect') throw new YouTubeCheckError(new URL(url, location.origin).href)
  return response.text()
}

/**
 * Searches YouTube by fetching the normal results page and reading the data
 * YouTube embeds in it (ytInitialData). Runs on youtube.com so it uses the
 * user's own session, region and language.
 */
export const Search = {
  /**
   * @param {string} query
   * @param {{ kind?: YTKNSearchKind, signal?: AbortSignal }=} options
   * @returns {Promise<YTKNVideo[]>}
   */
  async videos(query, options) {
    return (await Search.page(query, options)).videos
  },

  /**
   * The first lot of results, and a token for more (see more). For a kind
   * of video, a word for it is added to what's typed, in the language the
   * song's probably in, or words in both if it could be either (see
   * search-words.mjs).
   * @param {string} query
   * @param {{ kind?: YTKNSearchKind, signal?: AbortSignal }=} options
   * @returns {Promise<YTKNVideoPage>}
   */
  async page(query, { kind = 'any', signal } = {}) {
    query = query.trim()
    if (!query) return { videos: [], more: null }
    const linked = Search.linkedVideoId(query)
    if (linked) return { videos: await Search.video(linked, { signal }), more: null }
    // Maybe a video's ID on its own, or maybe an 11-letter word to search for
    // ("Bittersweet"): the video if there is one, or else a search
    if (VIDEO_ID.test(query)) {
      const found = await Search.video(query, { signal })
      if (found.length) return { videos: found, more: null }
    }
    const full = searchQuery(query, kind, lang)
    return remembered(`videos ${full}`, async () => {
      // sp=EgIQAQ%3D%3D is YouTube's "Type: Video" filter, which removes
      // playlists, channels and shorts shelves
      const data = pageData(await searchPage(`/results?search_query=${encodeURIComponent(full)}&sp=EgIQAQ%253D%253D`, signal), 'search')
      noteUnreadVideos('search', data)
      return { videos: titled(parseResults(data)), more: firstContinuation(data?.contents) }
    })
  },

  /**
   * The next lot of a list: search results (endpoint 'search') or a
   * playlist's songs ('browse'). YouTube's pages only hold the first lot;
   * the rest come from its API (see youtube-api.mjs), as they do when
   * YouTube's own pages scroll.
   * @param {'search' | 'browse'} endpoint
   * @param {string} token The page's (or the last lot's) more
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<YTKNVideoPage>}
   */
  async more(endpoint, token, { signal } = {}) {
    const data = await YouTubeApi.call(endpoint, { continuation: token }, { signal })
    const items = data.onResponseReceivedActions ?? data.onResponseReceivedCommands ?? data
    return { videos: titled(parseResults(items)), more: firstContinuation(items) }
  },

  /**
   * Karaoke playlists on YouTube for what's typed: a word for karaoke is
   * added, as the Karaoke kind of video search does (see search-words.mjs)
   * @param {string} query
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<YTKNPlaylistInfo[]>}
   */
  async playlists(query, { signal } = {}) {
    const full = searchQuery(query.trim(), 'karaoke', lang)
    // sp=EgIQAw%3D%3D is YouTube's "Type: Playlist" filter
    return remembered(`playlists ${full}`, async () => {
      const data = pageData(await searchPage(`/results?search_query=${encodeURIComponent(full)}&sp=EgIQAw%253D%253D`, signal), 'playlists')
      const playlists = parsePlaylists(data)
      // (Playlists, not videos: each playlist's first song is in the data too)
      if (!playlists.length && /"(?:playlistId|contentId)":"[\w-]{10,}"/.test(JSON.stringify(data?.contents ?? ''))) {
        YouTubeChanges.note('search', 'playlists: unread')
      }
      return titled(playlists)
    })
  },

  /**
   * The signed-in user's own playlists (YouTube's Playlists page)
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<YTKNPlaylistInfo[]>}
   */
  async myPlaylists({ signal } = {}) {
    const response = await fetch('/feed/playlists', { credentials: 'include', signal })
    return titled(parsePlaylists(extractInitialData(await response.text())))
  },

  /**
   * A playlist and its first lot of songs, from its page
   * @param {string} id
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<{ info: YTKNPlaylistInfo, page: YTKNVideoPage } | null>} null if there's no such playlist
   */
  async playlist(id, { signal } = {}) {
    // (Like a search: YouTube can stop it to check it's a person)
    const data = pageData(await searchPage(`/playlist?list=${encodeURIComponent(id)}`, signal), 'playlist')
    noteUnreadVideos('playlist', data)
    const playlist = parsePlaylistPage(id, data)
    if (!playlist) return null
    return { info: playlist.info, page: { ...playlist.page, videos: titled(playlist.page.videos) } }
  },

  /**
   * The playlist a YouTube link points to (…?list=…), or a playlist's ID
   * pasted on its own
   * @param {string} text
   * @returns {string | null}
   */
  linkedPlaylistId(text) {
    const trimmed = text.trim()
    if (PLAYLIST_ID.test(trimmed)) return trimmed
    try {
      const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
      if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null
      const id = url.searchParams.get('list')
      return id && /^[\w-]{10,}$/.test(id) ? id : null
    } catch {
      return null
    }
  },

  /**
   * The video a YouTube link points to: youtube.com/watch?v=…, youtu.be/…,
   * /shorts/…, /live/… or /embed/…, on any of YouTube's addresses, with or
   * without https://
   * @param {string} text
   * @returns {string | null} Its ID, or null if it isn't a link to a video
   */
  linkedVideoId(text) {
    let url
    try {
      url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`)
    } catch {
      return null
    }
    const host = url.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '')
    let id = null
    if (host === 'youtu.be') id = url.pathname.split('/')[1]
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/]+)/)?.[1] ?? null
    }
    return id && VIDEO_ID.test(id) ? id : null
  },

  /**
   * One video, from its watch page (the data YouTube embeds in it,
   * ytInitialPlayerResponse)
   * @param {string} id
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<YTKNVideo[]>} It, or nothing if it can't be found or is live now
   */
  async video(id, { signal } = {}) {
    const response = await fetch(`/watch?v=${encodeURIComponent(id)}`, { credentials: 'include', signal })
    const { video, live } = parsePlayerResponse(extractPlayerResponse(await response.text()))
    return video && !live ? titled([video]) : []
  },
}

/**
 * Fills in what YouTube's data left out: "Unknown video", in the user's language
 * @template {{ title: string }} T
 * @param {T[]} items
 * @returns {T[]}
 */
function titled(items) {
  return items.map(item => item.title ? item : { ...item, title: t('unknownVideo') })
}

/**
 * Reads a page's ytInitialData, noting when it looks like YouTube's changed
 * its layout (see YouTubeChanges): YouTube's whole page came (its settings,
 * ytcfg, are in it) without the data in it. A page that isn't YouTube's
 * whole page, like a check that the user's a person, isn't a change.
 * @param {string} html
 * @param {string} what For the note: which kind of page
 * @returns {any}
 */
function pageData(html, what) {
  const data = extractInitialData(html)
  if (!data && /\bytcfg\.set\(/.test(html)) YouTubeChanges.note('search', `${what}: no data`)
  return data
}

/**
 * Notes when a page had videos in it and none were read: a sign YouTube's
 * changed how it lays them out (see YouTubeChanges)
 * @param {string} what Which kind of page
 * @param {any} data
 */
function noteUnreadVideos(what, data) {
  if (hasUnreadVideos(data)) YouTubeChanges.note('search', `${what}: unread`)
}
