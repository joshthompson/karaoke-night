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
 * @property {number=} views How many times it's been watched, if YouTube said: exactly, or roughly (YouTube's own "57M") (see viewCount)
 * @property {string=} addedBy On a playlist others can add to (song requests' is one): the picture of whoever added it, if YouTube shows it (see addedBy)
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
 * Where YouTube puts ytInitialData in its pages: in a script, or (tried out
 * on some visitors since December 2026) as JSON in an element of its own,
 * <script id="yt-initial-data" type="application/json">
 */
const INITIAL_DATA = [
  /(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*/,
  /<script\b[^>]*\sid=(["']?)yt-initial-data\1(?:\s[^>]*)?>\s*/,
]

/**
 * A page's ytInitialData, wherever in the page it is (see INITIAL_DATA)
 * @param {string} html
 * @returns {any}
 */
export function extractInitialData(html) {
  // Matched by its braces (see extractJson), not by what YouTube happens to
  // put after it in the script, which it can change
  for (const marker of INITIAL_DATA) {
    const data = extractJson(html, marker)
    if (data) return data
  }
  return null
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
    // Only the playlist's own list: below it, on a playlist of the user's
    // own, YouTube can suggest videos to add to it
    page: {
      videos: parseResults(findKey(data.contents, 'playlistVideoListRenderer') ?? data),
      more: firstContinuation(data.contents),
      collaborate: collaboratePanel(data),
    },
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
      ...withViews(viewCount(details.viewCount)),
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
    ...withViews(viewCount(text(renderer.viewCountText))),
    ...addedBy(renderer),
  }
}

/** YouTube's pictures of people: anything else isn't shown */
const PERSON_PICTURE = /^https:\/\/yt\d\.(?:ggpht|googleusercontent)\.com\/[\w\-./=~]+$/

/**
 * A picture of a person from YouTube's avatarViewModel: the one closest to
 * 88px square, sharp enough for the Kiosk's small round pictures
 * @param {any} avatar
 * @returns {string | null}
 */
function personPicture(avatar) {
  const sources = (avatar?.image?.sources ?? []).filter(source => PERSON_PICTURE.test(source?.url ?? ''))
  if (!sources.length) return null
  const size = source => source.width ?? Number(source.url.match(/=s(\d+)/)?.[1] ?? 88)
  return sources.reduce((best, source) => Math.abs(size(source) - 88) < Math.abs(size(best) - 88) ? source : best).url
}

/**
 * Who added a song to a playlist others can add to: YouTube puts their
 * picture in the corner of its thumbnail (but not their name: see
 * parseCollaborators)
 * @param {any} renderer playlistVideoRenderer
 * @returns {{ addedBy?: string }}
 */
function addedBy(renderer) {
  for (const overlay of renderer.thumbnailOverlays ?? []) {
    const stack = overlay?.thumbnailOverlayAvatarStackViewModel?.avatarStack?.avatarStackViewModel
    const picture = personPicture(stack?.avatars?.[0]?.avatarViewModel)
    if (picture) return { addedBy: picture }
  }
  return {}
}

/**
 * The same person's picture at any size: YouTube's address for it, without
 * the size and style after the "="
 * @param {string} url
 */
export function pictureKey(url) {
  return url.split('=')[0]
}

/**
 * The people who can add to a playlist, from YouTube's Collaborate panel
 * (get_panel, see Requests in requests.mjs): their names and pictures
 * @param {any} data
 * @returns {{ name: string, picture: string }[]}
 */
export function parseCollaborators(data) {
  const people = []
  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    const item = node.contentListItemViewModel
    if (item) {
      const name = text(item.title)
      const picture = personPicture(item.avatar?.avatarViewModel)
      if (name && picture) people.push({ name, picture })
      return
    }
    Object.values(node).forEach(visit)
  }
  visit(findKey(data, 'playlistCollaborators') ?? data?.content)
  return people
}

/**
 * The first value under the key, anywhere in the data
 * @param {any} data
 * @param {string} key
 */
function findKey(data, key) {
  let found
  const visit = node => {
    if (found !== undefined || !node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    if (key in node) {
      found = node[key]
      return
    }
    Object.values(node).forEach(visit)
  }
  visit(data)
  return found
}

/**
 * How to ask for a playlist's Collaborate panel (the people adding to it):
 * the command YouTube's own page runs when its people are tapped
 * @param {any} data A playlist's page
 * @returns {{ panelId: string, params: string } | null}
 */
function collaboratePanel(data) {
  let found = null
  const visit = node => {
    if (found || !node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    const panel = node.showEngagementPanelEndpoint
    const panelId = panel?.identifier?.tag ?? panel?.globalConfiguration?.initialState?.engagementPanelSectionListRenderer?.targetId
    const params = panel?.globalConfiguration?.params ?? panel?.params
    if (panelId === 'PAplaylist_collaborate' && typeof params === 'string') {
      found = { panelId, params }
      return
    }
    Object.values(node).forEach(visit)
  }
  visit(data?.header)
  return found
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
    ...withViews(viewCount(text(viewsPart(rows)?.text))),
  }
}

/**
 * Where a lockup's rows have its views: by the play icon ("▷ 10 Mio.", in
 * 2026's), or else first on the second row ("57M views • 5 years ago"). With
 * only one thing there, it's not sure which it is.
 * @param {any[]} rows metadataRows
 * @returns {any} The part, or undefined
 */
function viewsPart(rows) {
  const parts = rows.flatMap(row => row?.metadataParts ?? [])
  const marked = parts.find(part => /PLAY_ARROW/.test(part?.leadingIcon?.name ?? ''))
  if (marked) return marked
  return rows[1]?.metadataParts?.length >= 2 ? rows[1].metadataParts[0] : undefined
}

/**
 * @param {number | undefined} views
 * @returns {{ views?: number }} To spread into a video: nothing if not known
 */
function withViews(views) {
  return views === undefined ? {} : { views }
}

/** @type {Map<string, number> | null} Each language's short way of writing big numbers ("M", "Mio.", "万"), and what it stands for */
let compactUnits = null

/**
 * The short ways of writing big numbers, in any language YouTube might use,
 * as Intl writes them: YouTube writes views the same way
 * @returns {Map<string, number>} Lower case
 */
function units() {
  if (compactUnits) return compactUnits
  // (and some YouTube writes that Intl doesn't)
  compactUnits = new Map([['lakh', 1e5], ['crore', 1e7], ['nghìn', 1e3], ['tr', 1e6], ['tỷ', 1e9],
    ['พัน', 1e3], ['หมื่น', 1e4], ['แสน', 1e5], ['ล้าน', 1e6]])
  const languages = ['en', 'ar', 'cy', 'de', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'pt-PT', 'ru', 'sv', 'th', 'tr', 'vi', 'zh-TW', 'zh-CN', 'uk', 'cs', 'da', 'fi', 'no', 'ro', 'hu', 'el', 'he', 'ms', 'fil']
  for (const language of languages) {
    let format
    try {
      format = new Intl.NumberFormat(language, { notation: 'compact', numberingSystem: 'latn' })
    } catch {
      continue
    }
    for (let power = 3; power <= 12; power++) {
      const parts = format.formatToParts(10 ** power)
      const unit = parts.find(part => part.type === 'compact')?.value
      const shown = Number(parts.filter(part => part.type === 'integer').map(part => part.value).join(''))
      if (unit && shown && !compactUnits.has(unit.toLowerCase())) compactUnits.set(unit.toLowerCase(), 10 ** power / shown)
    }
  }
  return compactUnits
}

/**
 * How many views YouTube's text says, in whatever language it's in:
 * "57,960,703 views", "1.234 Aufrufe", "5,796万 回視聴", or short, "57M
 * views", "10 Mio.", "1,2 k" (those only roughly)
 * @param {string | number | undefined} views
 * @returns {number | undefined} undefined if it doesn't say (or "No views": no number)
 */
export function viewCount(views) {
  if (typeof views === 'number') return Number.isFinite(views) ? views : undefined
  // (spaces are between thousands only when there are digits after them: "57 960 703 vues")
  const match = String(views ?? '').match(/(\d(?:[\d.,']|[\s\u00a0\u202f](?=\d))*)[\s\u00a0\u202f]*([^\d\s\u00a0\u202f]*)/u)
  if (!match) return undefined
  const [, number, after] = match
  const word = after.toLowerCase()
  // A short way, if what follows the number is one (the longest it could be)
  const unit = [...units().keys()].filter(key => word === key || (word.startsWith(key) && !/\p{Script=Latin}|\p{Script=Cyrillic}/u.test(word[key.length])))
    .sort((a, b) => b.length - a.length)[0]
  const digits = number.trim()
  // A decimal point (or comma), with a digit or two after it: "1,2"
  const decimal = /\d[.,]\d{1,2}$/.test(digits)
  if (unit) {
    // (without the separators between thousands: "5,796万")
    const value = Number(digits.replace(/[.,'\s\u00a0\u202f](?=\d{3}(?:\D|$))/g, '').replace(',', '.'))
    return Number.isFinite(value) ? Math.round(value * units().get(unit)) : undefined
  }
  // A short way this doesn't know: it can't be sure how many
  if (decimal) return undefined
  const whole = Number(digits.replace(/\D/g, ''))
  return Number.isFinite(whole) ? whole : undefined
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
