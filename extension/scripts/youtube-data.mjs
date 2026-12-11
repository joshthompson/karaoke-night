/**
 * Reads the data YouTube puts in its pages (ytInitialData,
 * ytInitialPlayerResponse) and its API's answers: videos, playlists, and
 * tokens for more. YouTube's layouts of this data change, and differ from
 * visitor to visitor (A/B tests), so this looks for anything that looks
 * like a video wherever it is, rather than following one path.
 *
 * Nothing here touches chrome.* or the page, and it imports nothing, so
 * Node can load it: tests/unit/ checks it against YouTube's data from past
 * runs of the YouTube check (tests/fixtures/), every layout it's met, on
 * every commit.
 *
 * Titles YouTube doesn't give are left empty, for the caller to fill in
 * (search.mjs puts "Unknown video", in the user's language).
 */

/**
 * A video, as read from YouTube's data
 * @typedef {Object} YTKNDataVideo
 * @property {string} id
 * @property {string} title '' if YouTube didn't give one
 * @property {string=} channel
 * @property {string} url
 * @property {string} image
 * @property {number} duration Seconds
 */

/**
 * A playlist, as read from YouTube's data
 * @typedef {Object} YTKNDataPlaylist
 * @property {string} id
 * @property {string} title '' if YouTube didn't give one
 * @property {string=} channel
 * @property {string=} count YouTube's own text ("372 videos")
 * @property {string=} image
 */

/**
 * @param {string} id The ID of the video
 * @param {string=} size hqdefault (4:3) or mqdefault (16:9, smaller)
 * @returns {string} Its picture's address
 */
export function videoImage(id, size = 'hqdefault') {
  return `https://i.ytimg.com/vi/${id}/${size}.jpg`
}

/**
 * @param {string} text e.g. 3:05 or 1:02:03
 * @returns {number} Seconds
 */
export function durationSeconds(text) {
  const parts = text.split(':').map(Number)
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return parts[0] * 60 + parts[1]
}

/**
 * The object after a marker in a page's scripts, found by matching its braces
 * (so whatever follows it in the script doesn't matter)
 * @param {string} html
 * @param {RegExp} marker
 * @returns {any}
 */
export function extractJson(html, marker) {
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
 * A page's ytInitialData
 * @param {string} html
 * @returns {any}
 */
export function extractInitialData(html) {
  // Matched by its braces (see extractJson), not by what YouTube happens to
  // put after it in the script, which it can change
  return extractJson(html, /(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*/)
}

/**
 * A watch page's ytInitialPlayerResponse
 * @param {string} html
 * @returns {any}
 */
export function extractPlayerResponse(html) {
  return extractJson(html, /var\s+ytInitialPlayerResponse\s*=\s*/)
}

/**
 * Walks the (deeply nested, frequently changing) data looking for anything
 * that looks like a video, so small layout changes don't break search.
 * @param {any} data
 * @returns {YTKNDataVideo[]}
 */
export function parseResults(data) {
  /** @type {Map<string, YTKNDataVideo>} */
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
 * Has YouTube's data got videos in it that parseResults didn't read? A sign
 * it's changed how it lays them out (see YouTubeChanges): an empty search
 * has none at all.
 * @param {any} data
 * @returns {boolean}
 */
export function hasUnreadVideos(data) {
  if (!data) return false
  return parseResults(data).length === 0 && /"videoId":"[\w-]{11}"/.test(JSON.stringify(data.contents ?? data))
}

/**
 * The token for more of a list: the first in the data, which is the list's
 * own (a playlist's page has another, after it, for more of the page)
 * @param {any} data
 * @returns {string | null}
 */
export function firstContinuation(data) {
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
 * @returns {YTKNDataPlaylist[]}
 */
export function parsePlaylists(data) {
  /** @type {Map<string, YTKNDataPlaylist>} */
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
        image: (renderer.thumbnails?.[0] ?? renderer.thumbnail)?.thumbnails?.at(-1)?.url,
      })
    }
    Object.values(node).forEach(visit)
  }
  visit(data?.contents ?? data)
  return [...playlists.values()]
}

/**
 * A playlist's page: about the playlist, its first lot of songs, and a
 * token for more
 * @param {string} id
 * @param {any} data The page's ytInitialData
 * @returns {{ info: YTKNDataPlaylist, page: { videos: YTKNDataVideo[], more: string | null } } | null} null if there's no such playlist
 */
export function parsePlaylistPage(id, data) {
  const title = data?.metadata?.playlistMetadataRenderer?.title
  if (!title) return null
  const rows = data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? []
  const parts = rows.flatMap(row => row.metadataParts ?? []).map(part => text(part.text))
  const thumbnails = data.microformat?.microformatDataRenderer?.thumbnail?.thumbnails ?? []
  return {
    info: {
      id,
      title,
      // "372 videos" (next to "6,711,543 views", which comes after)
      count: parts.find(part => /\d/.test(part)),
      // Its own picture, if it has one. YouTube signs the address for a
      // day or so: when it stops loading, the page is fetched again for
      // a new one (see Playlists.refresh)
      image: thumbnails.at(-1)?.url,
    },
    page: { videos: parseResults(data), more: firstContinuation(data.contents) },
  }
}

/**
 * The video on a watch page, from its ytInitialPlayerResponse
 * @param {any} player
 * @returns {{ video: YTKNDataVideo | null, live: boolean, status: string | null }}
 *   status is YouTube's playability status (OK, ERROR, LOGIN_REQUIRED…)
 */
export function parsePlayerResponse(player) {
  const details = player?.videoDetails
  const status = player?.playabilityStatus?.status ?? null
  if (!details?.videoId || status === 'ERROR') return { video: null, live: false, status }
  return {
    video: {
      id: details.videoId,
      title: details.title ?? '',
      channel: details.author,
      url: `/watch?v=${details.videoId}`,
      image: videoImage(details.videoId),
      duration: Number(details.lengthSeconds) || 0,
    },
    live: !!details.isLive,
    status,
  }
}

/**
 * @returns {YTKNDataPlaylist | null}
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
    title: text(metadata.title),
    channel: text(bylineOf(rows)) || undefined,
    // "3,023 videos", on the thumbnail
    count: badges.match(/"thumbnailBadgeViewModel":\{[^{}]*?"text":"([^"]+)"/)?.[1] ?? badges.match(/"text":"([^"]*\d[^"]*)"/)?.[1],
    image: primary?.image?.sources?.[0]?.url,
  }
}

/**
 * @returns {YTKNDataVideo | null}
 */
function fromVideoRenderer(renderer) {
  const id = renderer.videoId
  const durationText = renderer.lengthText?.simpleText ?? text(renderer.lengthText)
  // No duration means it's live or upcoming; and a playlist keeps songs since
  // deleted or made private, which won't play
  if (!id || !durationText || renderer.isPlayable === false) return null
  return {
    id,
    title: text(renderer.title),
    channel: text(renderer.ownerText) || text(renderer.longBylineText) || text(renderer.shortBylineText),
    url: `/watch?v=${id}`,
    image: videoImage(id),
    duration: durationSeconds(durationText),
  }
}

/**
 * The channel's name in a lockup's rows: the first part of the first row,
 * on its own or (since late 2026, for some) beside the channel's picture
 * @param {any[]} rows metadataRows
 * @returns {any} YouTube's text
 */
function bylineOf(rows) {
  const part = rows[0]?.metadataParts?.[0]
  return part?.text ?? part?.avatarStack?.avatarStackViewModel?.text
}

/**
 * @returns {YTKNDataVideo | null}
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
    title: metadata?.title?.content ?? '',
    channel: text(bylineOf(rows)) || undefined,
    url: `/watch?v=${id}`,
    image: videoImage(id),
    duration: durationSeconds(durationText),
  }
}

/**
 * YouTube text is either { simpleText } or { runs: [{ text }] }
 * @returns {string}
 */
export function text(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (value.simpleText) return value.simpleText
  if (value.content) return value.content
  return (value.runs ?? []).map(run => run.text).join('')
}
