import { YouTubeDom } from './youtube-dom.mjs'

/**
 * Has YouTube given up on the song on this page? For the Player, which
 * skips songs YouTube can't play (see checkSongError in player.mjs) rather
 * than sit on them all night.
 *
 * YouTube shows that in more than one way, and changes how, so this looks
 * for any of them (see youtube-dom.mjs for how each is found):
 * - a page in place of the player, for videos that are deleted, private or
 *   blocked here (kind 'unavailable'): there's no use trying again
 * - an error in its player ("Something went wrong", "Sign in to confirm
 *   your age"…) (kind 'player'): sometimes a passing problem, which
 *   loading the page again gets past (see retrySong in player.mjs)
 * - and, needing none of YouTube's elements, the Player itself noticing a
 *   song that never starts (STUCK_AFTER in player.mjs)
 */

/**
 * @typedef {Object} YTKNPlayerError
 * @property {'unavailable' | 'player'} kind
 * @property {string} reason YouTube's own words, or '' if it says nothing readable
 */

export const PlayerErrors = {
  /**
   * What YouTube says is wrong with the song on this page, if anything
   * @returns {YTKNPlayerError | null}
   */
  find() {
    // (First: YouTube may show an error in its player too, behind the page)
    if (YouTubeDom.find('unavailablePage')) {
      // (YouTube's page in its place has its own message, which moves about;
      // this one, hidden behind it, has the same news)
      return { kind: 'unavailable', reason: firstText(YouTubeDom.find('unavailableMessage')) }
    }
    const error = YouTubeDom.find('playerError')
    if (error && isShowing(error)) {
      return { kind: 'player', reason: clean(YouTubeDom.find('playerErrorReason', error)?.textContent) || firstText(error) }
    }
    return null
  },

  /**
   * @returns {string | null} YouTube's own words, '' if it says nothing readable, or null if there's no error
   */
  reason() {
    return PlayerErrors.find()?.reason ?? null
  },
}

/**
 * @param {Element} element
 */
function isShowing(element) {
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden'
}

/**
 * The first thing an element says ("Video unavailable"), without what follows
 * (an explanation, "Learn more")
 * @param {Element | null} element
 */
function firstText(element) {
  if (!element) return ''
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = clean(walker.currentNode.textContent)
    if (text) return text
  }
  return ''
}

/**
 * YouTube's text, short enough to show
 * @param {string | null | undefined} text
 */
function clean(text) {
  const tidy = (text ?? '').replace(/\s+/g, ' ').trim()
  return tidy.length > 160 ? `${tidy.slice(0, 157)}…` : tidy
}
