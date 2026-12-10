import { Utils } from './utils.mjs'
import { lang, t } from './i18n.mjs'
import { searchQuery } from './search-words.mjs'
import { YouTubeApi } from './youtube-api.mjs'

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
      const data = extractInitialData(await searchPage(`/results?search_query=${encodeURIComponent(full)}&sp=EgIQAQ%253D%253D`, signal))
      return { videos: parseResults(data), more: firstContinuation(data?.contents) }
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
    return { videos: parseResults(items), more: firstContinuation(items) }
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
    return remembered(`playlists ${full}`, async () => parsePlaylists(extractInitialData(await searchPage(`/results?search_query=${encodeURIComponent(full)}&sp=EgIQAw%253D%253D`, signal))))
  },

  /**
   * The signed-in user's own playlists (YouTube's Playlists page)
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<YTKNPlaylistInfo[]>}
   */
  async myPlaylists({ signal } = {}) {
    const response = await fetch('/feed/playlists', { credentials: 'include', signal })
    return parsePlaylists(extractInitialData(await response.text()))
  },

  /**
   * A playlist and its first lot of songs, from its page
   * @param {string} id
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<{ info: YTKNPlaylistInfo, page: YTKNVideoPage } | null>} null if there's no such playlist
   */
  async playlist(id, { signal } = {}) {
    const response = await fetch(`/playlist?list=${encodeURIComponent(id)}`, { credentials: 'include', signal })
    const data = extractInitialData(await response.text())
    const title = data?.metadata?.playlistMetadataRenderer?.title
    if (!title) return null
    const rows = data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? []
    const parts = rows.flatMap(row => row.metadataParts ?? []).map(part => text(part.text))
    const thumbnails = data.microformat?.microformatDataRenderer?.thumbnail?.thumbnails ?? []
    const videos = parseResults(data)
    const image = Utils.lastingImage(thumbnails.at(-1)?.url)
    return {
      info: {
        id,
        title,
        // "372 videos" (next to "6,711,543 views", which comes after)
        count: parts.find(part => /\d/.test(part)),
        // (A picture of its own may not last: its first song's does)
        image: image?.startsWith('https://i.ytimg.com/vi/') || !videos.length ? image : Utils.videoImage(videos[0].id, 'mqdefault'),
      },
      page: { videos, more: firstContinuation(data.contents) },
    }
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
    const player = extractJson(await response.text(), /var\s+ytInitialPlayerResponse\s*=\s*/)
    const details = player?.videoDetails
    if (!details?.videoId || details.isLive || player.playabilityStatus?.status === 'ERROR') return []
    return [{
      id: details.videoId,
      title: details.title || t('unknownVideo'),
      channel: details.author,
      url: `/watch?v=${details.videoId}`,
      image: Utils.videoImage(details.videoId),
      duration: Number(details.lengthSeconds) || 0,
    }]
  },
}

/**
 * The object after a marker in a page's scripts, found by matching its braces
 * (so whatever follows it in the script doesn't matter)
 * @param {string} html
 * @param {RegExp} marker
 * @returns {any}
 */
function extractJson(html, marker) {
  const found = html.match(marker)
  if (!found) return null
  const start = found.index + found[0].length
  if (html[start] !== '{') return null
  let depth = 0
  let inString = false
  for (let i = start; i < html.length; i++) {
    const character = html[i]
    if (inString) {
      if (character === '\\') i++
      else if (character === '"') inString = false
    } else if (character === '"') {
      inString = true
    } else if (character === '{') {
      depth++
    } else if (character === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1))
      } catch {
        return null
      }
    }
  }
  return null
}

/**
 * @param {string} html
 * @returns {any}
 */
function extractInitialData(html) {
  // Matched by its braces (see extractJson), not by what YouTube happens to
  // put after it in the script, which it can change
  return extractJson(html, /(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*/)
}

/**
 * Walks the (deeply nested, frequently changing) data looking for anything
 * that looks like a video, so small layout changes don't break search.
 * @param {any} data
 * @returns {YTKNVideo[]}
 */
function parseResults(data) {
  /** @type {Map<string, YTKNVideo>} */
  const videos = new Map()

  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)

    // (A playlist the user owns, or a private one, lists its songs the
    // older way, as playlistVideoRenderers)
    const renderer = node.videoRenderer ?? node.playlistVideoRenderer
    if (renderer) {
      const video = fromVideoRenderer(renderer)
      if (video && !videos.has(video.id)) videos.set(video.id, video)
      return
    }
    if (node.lockupViewModel) {
      const video = fromLockup(node.lockupViewModel)
      if (video && !videos.has(video.id)) videos.set(video.id, video)
      return
    }
    // Skip shelves of shorts and ads
    if (node.reelShelfRenderer || node.adSlotRenderer || node.promotedSparklesWebRenderer) return

    Object.values(node).forEach(visit)
  }

  visit(data?.contents ?? data)
  return [...videos.values()]
}

/**
 * The token for more of a list: the first in the data, which is the list's
 * own (a playlist's page has another, after it, for more of the page)
 * @param {any} data
 * @returns {string | null}
 */
function firstContinuation(data) {
  let found = null
  const visit = node => {
    if (found || !node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    if (typeof node.continuationCommand?.token === 'string') {
      found = node.continuationCommand.token
      return
    }
    Object.values(node).forEach(visit)
  }
  visit(data)
  return found
}

/**
 * The playlists in a page's data: search results, or the user's own
 * @param {any} data
 * @returns {YTKNPlaylistInfo[]}
 */
function parsePlaylists(data) {
  /** @type {Map<string, YTKNPlaylistInfo>} */
  const playlists = new Map()
  const keep = playlist => {
    if (playlist?.id && !playlists.has(playlist.id)) playlists.set(playlist.id, playlist)
  }
  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    if (node.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') return keep(fromPlaylistLockup(node.lockupViewModel))
    // Older layouts
    const renderer = node.playlistRenderer ?? node.gridPlaylistRenderer
    if (renderer) {
      return keep({
        id: renderer.playlistId,
        title: text(renderer.title),
        channel: text(renderer.shortBylineText) || undefined,
        count: text(renderer.videoCountText) || (renderer.videoCount ? String(renderer.videoCount) : undefined),
        image: Utils.lastingImage((renderer.thumbnails?.[0] ?? renderer.thumbnail)?.thumbnails?.at(-1)?.url),
      })
    }
    Object.values(node).forEach(visit)
  }
  visit(data?.contents ?? data)
  return [...playlists.values()]
}

/**
 * @returns {YTKNPlaylistInfo | null}
 */
function fromPlaylistLockup(lockup) {
  const id = lockup.contentId
  const metadata = lockup.metadata?.lockupMetadataViewModel
  if (!id || !metadata) return null
  const rows = metadata.metadata?.contentMetadataViewModel?.metadataRows ?? []
  const primary = lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel
  const badges = JSON.stringify(primary?.overlays ?? [])
  return {
    id,
    title: text(metadata.title) || t('unknownVideo'),
    channel: text(rows[0]?.metadataParts?.[0]?.text) || undefined,
    // "3,023 videos", on the thumbnail
    count: badges.match(/"thumbnailBadgeViewModel":\{[^{}]*?"text":"([^"]+)"/)?.[1] ?? badges.match(/"text":"([^"]*\d[^"]*)"/)?.[1],
    image: Utils.lastingImage(primary?.image?.sources?.[0]?.url),
  }
}

/**
 * @returns {YTKNVideo | null}
 */
function fromVideoRenderer(renderer) {
  const id = renderer.videoId
  const durationText = renderer.lengthText?.simpleText ?? text(renderer.lengthText)
  // No duration means it's live or upcoming; and a playlist keeps songs since
  // deleted or made private, which won't play
  if (!id || !durationText || renderer.isPlayable === false) return null
  return {
    id,
    title: text(renderer.title) || t('unknownVideo'),
    channel: text(renderer.ownerText) || text(renderer.longBylineText) || text(renderer.shortBylineText),
    url: `/watch?v=${id}`,
    image: Utils.videoImage(id),
    duration: Utils.durationStringToInt(durationText),
  }
}

/**
 * @returns {YTKNVideo | null}
 */
function fromLockup(lockup) {
  if (lockup.contentType && lockup.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null
  const id = lockup.contentId
  if (!id) return null
  const metadata = lockup.metadata?.lockupMetadataViewModel
  const json = JSON.stringify(lockup.contentImage ?? {})
  const durationText = json.match(/"text":"(\d{1,2}(?::\d{2}){1,2})"/)?.[1]
  if (!durationText) return null
  const rows = metadata?.metadata?.contentMetadataViewModel?.metadataRows ?? []
  return {
    id,
    title: metadata?.title?.content || t('unknownVideo'),
    channel: rows[0]?.metadataParts?.[0]?.text?.content,
    url: `/watch?v=${id}`,
    image: Utils.videoImage(id),
    duration: Utils.durationStringToInt(durationText),
  }
}

/**
 * YouTube text is either { simpleText } or { runs: [{ text }] }
 * @returns {string}
 */
function text(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (value.simpleText) return value.simpleText
  if (value.content) return value.content
  return (value.runs ?? []).map(run => run.text).join('')
}
