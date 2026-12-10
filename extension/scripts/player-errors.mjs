/**
 * Has YouTube given up on the song on this page? For the Player, which
 * skips songs YouTube can't play (see checkSongError in player.mjs) rather
 * than sit on them all night.
 *
 * YouTube shows that in more than one way, and changes how, so this looks
 * for any of them:
 * - an error in its player ("Something went wrong", "Sign in to confirm
 *   your age"…): .ytp-error
 * - a page in place of the player, for videos that are deleted, private or
 *   blocked here: ytd-watch-flexy[player-unavailable]
 * - and, needing none of YouTube's elements, the Player itself noticing a
 *   song that never starts (STUCK_AFTER in player.mjs)
 */

export const PlayerErrors = {
  /**
   * What YouTube says is wrong with the song on this page, if anything
   * @returns {string | null} YouTube's own words, '' if it says nothing readable, or null if there's no error
   */
  reason() {
    const error = document.querySelector('#movie_player .ytp-error')
    if (error && isShowing(error)) {
      return clean(error.querySelector('.ytp-error-content-wrap-reason')?.textContent) || firstText(error)
    }
    if (document.querySelector('ytd-watch-flexy[player-unavailable]')) {
      // (YouTube's page in its place has its own message, which moves about;
      // this one, hidden behind it, has the same news)
      return firstText(document.querySelector('ytd-watch-flexy yt-playability-error-supported-renderers'))
    }
    return null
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
