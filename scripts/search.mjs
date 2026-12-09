import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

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
