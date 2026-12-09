import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

/** What YouTube video IDs look like */
const VIDEO_ID = /^[\w-]{11}$/

/**
 * Searches YouTube by fetching the normal results page and reading the data
 * YouTube embeds in it (ytInitialData). Runs on youtube.com so it uses the
 * user's own session, region and language.
 */
export const Search = {
  /**
   * @param {string} query
   * @param {{ karaokeOnly?: boolean, signal?: AbortSignal }=} options
   * @returns {Promise<YTKNVideo[]>}
   */
  async videos(query, { karaokeOnly = false, signal } = {}) {
    query = query.trim()
    if (!query) return []
    const linked = Search.linkedVideoId(query)
    if (linked) return Search.video(linked, { signal })
    // Maybe a video's ID on its own, or maybe an 11-letter word to search for
    // ("Bittersweet"): the video if there is one, or else a search
    if (VIDEO_ID.test(query)) {
      const found = await Search.video(query, { signal })
      if (found.length) return found
    }
    const fullQuery = karaokeOnly && !/karaoke|instrumental|backing track/i.test(query)
      ? `${query} karaoke`
      : query
    // sp=EgIQAQ%3D%3D is YouTube's "Type: Video" filter, which removes
    // playlists, channels and shorts shelves
    const url = `/results?search_query=${encodeURIComponent(fullQuery)}&sp=EgIQAQ%253D%253D`
    const response = await fetch(url, { credentials: 'include', signal })
    const html = await response.text()
    return parseResults(extractInitialData(html))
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
  const marker = html.match(/(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*/)
  if (!marker) return null
  const start = marker.index + marker[0].length
  const end = html.indexOf(';</script>', start)
  try {
    return JSON.parse(html.slice(start, end))
  } catch {
    return null
  }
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

    if (node.videoRenderer) {
      const video = fromVideoRenderer(node.videoRenderer)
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
 * @returns {YTKNVideo | null}
 */
function fromVideoRenderer(renderer) {
  const id = renderer.videoId
  const durationText = renderer.lengthText?.simpleText
  // No duration means it's live or upcoming
  if (!id || !durationText) return null
  return {
    id,
    title: text(renderer.title) || t('unknownVideo'),
    channel: text(renderer.ownerText) || text(renderer.longBylineText),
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
