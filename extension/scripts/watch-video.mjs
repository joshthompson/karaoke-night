import { Utils } from './utils.mjs'
import { Search } from './search.mjs'

/** How long to wait for YouTube to show the video's title before looking it up instead (ms) */
const TITLE_WAIT = 5000

/**
 * The video on this watch page: from the page, once YouTube has shown its
 * title (see Utils.currentVideo), or if it doesn't within a few seconds
 * (YouTube's moved its heading, say), from YouTube's page data for the
 * video (Search.video), which doesn't depend on its elements. That's one
 * request to YouTube, as opening the video would be.
 * @param {{ wait?: number, signal?: AbortSignal }=} options
 * @returns {Promise<YTKNVideo | null>} null if it can't be found either way
 */
export async function watchVideo({ wait = TITLE_WAIT, signal } = {}) {
  const id = Utils.urlToID()
  if (!id) return null
  const until = Date.now() + wait
  for (;;) {
    const video = Utils.currentVideo()
    if (video) return video
    if (Date.now() >= until || signal?.aborted || Utils.urlToID() !== id) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  if (Utils.urlToID() !== id) return null
  try {
    const [video] = await Search.video(id, { signal })
    return video ? { ...video, url: `${window.location.pathname}${window.location.search}` } : null
  } catch {
    return null
  }
}
