/**
 * Titles the tab of Karaoke Controls or the Player (both youtube.com pages),
 * to tell them apart from other YouTube tabs and windows. YouTube titles the
 * page again whenever it changes, as it does for each song, so the title's
 * put straight back.
 */

/** YouTube's title for the page, put back on release */
let youtubeTitle = null
/** The title being kept */
let kept = null
/** Who's keeping it ('kiosk' or 'player'): only they can release it */
let owner = null
/** @type {MutationObserver | null} */
let observer = null

function apply() {
  if (kept === null || document.title === kept) return
  youtubeTitle = document.title
  document.title = kept
}

export const TabTitle = {
  /**
   * Call as often as you like: it only changes the title if it's different
   * @param {'kiosk' | 'player'} by
   * @param {string} title
   */
  keep(by, title) {
    owner = by
    kept = title
    apply()
    if (observer) return
    observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, characterData: true, subtree: true })
  },

  /**
   * Hands the title back to YouTube, if it's this one's to hand back
   * (Karaoke Controls and the Player both run in every YouTube tab)
   * @param {'kiosk' | 'player'} by
   */
  release(by) {
    if (kept === null || owner !== by) return
    owner = null
    observer?.disconnect()
    observer = null
    kept = null
    if (youtubeTitle !== null) document.title = youtubeTitle
    youtubeTitle = null
  },
}
