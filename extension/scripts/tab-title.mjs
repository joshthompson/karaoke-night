import { LogoColourSvg } from './svg.mjs'

/**
 * Titles the tab of Karaoke Controls or the Player (both youtube.com pages),
 * and gives it the extension's icon, to tell them apart from other YouTube
 * tabs and windows. YouTube titles the page again whenever it changes, as it
 * does for each song, so the title's put straight back.
 *
 * YouTube's own icons stay in the page, switched off (their rel moved to
 * ytkn-rel), and are switched back on when it's released.
 */

const ICON = `data:image/svg+xml,${encodeURIComponent(LogoColourSvg())}`

/** YouTube's title for the page, put back on release */
let youtubeTitle = null
/** The title being kept */
let kept = null
/** Who's keeping it ('kiosk' or 'player'): only they can release it */
let owner = null
/** @type {MutationObserver | null} */
let observer = null
/** @type {HTMLLinkElement | null} */
let iconLink = null

function apply() {
  if (kept === null) return
  if (document.title !== kept) {
    youtubeTitle = document.title
    document.title = kept
  }
  // Any icon of YouTube's, even one it's just added, off; ours last
  document.querySelectorAll('link[rel~="icon"]:not([ytkn-favicon])').forEach(link => {
    link.setAttribute('ytkn-rel', link.rel)
    link.rel = 'ytkn-icon-off'
  })
  if (!iconLink) {
    iconLink = document.createElement('link')
    iconLink.rel = 'icon'
    iconLink.type = 'image/svg+xml'
    iconLink.href = ICON
    iconLink.setAttribute('ytkn-favicon', '')
  }
  if (iconLink.parentElement !== document.head) document.head.append(iconLink)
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
   * Hands the title and icon back to YouTube, if it's this one's to hand
   * back (Karaoke Controls and the Player both run in every YouTube tab)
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
    iconLink?.remove()
    iconLink = null
    document.querySelectorAll('link[ytkn-rel]').forEach(link => {
      link.rel = link.getAttribute('ytkn-rel')
      link.removeAttribute('ytkn-rel')
    })
  },
}
