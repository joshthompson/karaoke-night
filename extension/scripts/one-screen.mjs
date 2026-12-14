import { ViewMode } from './view-mode.mjs'
import { State } from './state.mjs'
import { Queue } from './queue.mjs'
import { PlayerLink } from './player-link.mjs'
import { Confirm } from './modal.mjs'
import { Theme } from './theme.mjs'
import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

/**
 * One screen: a night with just the one screen (a TV, or a laptop on its
 * own). The tab is the Player, and Karaoke Controls are in a drawer at the
 * side, which guests walk up to, add themselves to the queue with, and
 * leave. With the drawer closed, the song fills the screen; open, the song
 * shrinks beside it rather than being covered, so the lyrics stay in view.
 *
 * This keeps what's shared between the Player (player.mjs, which plays the
 * songs and shows the floating bar that opens the drawer) and Karaoke
 * Controls (kiosk.mjs, which builds the drawer when this tab is one screen):
 * - whether the drawer's open, and how wide it is (see drawerWidth)
 * - notices along the top of the song: a song added, a song request
 * - keyboard shortcuts
 * - closing the drawer once nobody's used it for a while (IDLE_CLOSE), and
 *   starting it afresh for the next guest
 * - asking before a song's skipped, as anyone walking past could press it
 *
 * The Kiosk's rule that it never plays a sound still holds: in one screen
 * the drawer is part of the Player's tab, and only the Player plays.
 */

/** The drawer closes, and starts afresh, after this long with nobody using it (ms) */
export const IDLE_CLOSE = 60000
/** How long a notice stays (ms) */
const NOTICE_FOR = 6000
/** The most notices at once: older ones go first */
const MAX_NOTICES = 3

/**
 * How wide the drawer is, for a window this wide: about 30%, from 360 to
 * 480 pixels. In a window too narrow to share, it covers the song.
 * @param {number} windowWidth
 * @returns {number}
 */
export function drawerWidth(windowWidth) {
  if (windowWidth < 760) return windowWidth
  return Math.round(Math.min(480, Math.max(360, windowWidth * 0.3)))
}

/**
 * Which shortcut a key press is, in one screen (none while typing: see
 * onKeyDown)
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event
 * @returns {'play' | 'next' | 'search' | 'queue' | 'close' | null}
 */
export function shortcutFor({ key, ctrlKey, metaKey, altKey }) {
  if (ctrlKey || metaKey || altKey) return null
  if (key === ' ' || key === 'k' || key === 'K') return 'play'
  if (key === 'n' || key === 'N') return 'next'
  if (key === '/') return 'search'
  if (key === 'q' || key === 'Q') return 'queue'
  if (key === 'Escape') return 'close'
  return null
}

/**
 * @typedef {Object} YTKNDrawerChange
 * @property {boolean} open
 * @property {'search' | 'queue' | 'player' | null} view The panel to show, when it's asked for one
 * @property {boolean} focus Put the cursor in the search box
 * @property {boolean} reset Start afresh: back to search's Home, nothing half done
 */

/** @type {Set<(change: YTKNDrawerChange) => void>} */
const listeners = new Set()
let open = false
let idleTimer = 0
/** @type {HTMLElement | null} */
let noticesElement = null

export const OneScreen = {
  /** Requests waiting in Karaoke Controls for someone to queue (see loadRequests in kiosk.mjs), for the floating bar */
  requestsWaiting: 0,

  /** Is this tab one screen */
  active() {
    return ViewMode.isOneScreen()
  },

  isOpen() {
    return open && OneScreen.active()
  },

  /**
   * How much of the window's width the drawer takes from the song: none while
   * it's closed, or when it covers the song (a narrow window)
   */
  sharedWidth() {
    if (!OneScreen.isOpen()) return 0
    const width = drawerWidth(window.innerWidth)
    return width >= window.innerWidth ? 0 : width
  },

  /**
   * @param {'search' | 'queue' | 'player' | null=} view
   * @param {{ focus?: boolean }=} options
   */
  open(view = null, { focus = false } = {}) {
    if (!OneScreen.active()) return
    open = true
    changed({ open, view, focus, reset: false })
  },

  /**
   * @param {{ reset?: boolean }=} options reset: start afresh for whoever's next
   */
  close({ reset = false } = {}) {
    const was = open
    open = false
    // (A dialog closed this way answers no, see Modal)
    if (reset) document.querySelectorAll('dialog.ytkn-modal').forEach(dialog => dialog.closeModal ? dialog.closeModal() : dialog.remove())
    if (was || reset) changed({ open, view: null, focus: false, reset })
  },

  /**
   * Opens on this panel, or closes if it's open on it already
   * @param {'search' | 'queue' | 'player'} view
   * @param {string | null} showing The panel showing now
   */
  toggle(view, showing) {
    if (OneScreen.isOpen() && showing === view) OneScreen.close()
    else OneScreen.open(view)
  },

  /**
   * @param {(change: YTKNDrawerChange) => void} listener
   * @returns {() => void} Stops listening
   */
  onChange(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /**
   * A notice along the top of the song, for a few seconds
   * @param {string} text
   * @param {{ picture?: string, onClick?: () => void }=} options picture: the address of a small picture before it
   */
  notice(text, { picture, onClick } = {}) {
    if (!OneScreen.active()) return
    if (!noticesElement?.isConnected) {
      noticesElement = Utils.stringToDOM('<div class="ytkn-one-notices" role="status" aria-live="polite"></div>')
      document.body.append(noticesElement)
    }
    const notice = Utils.stringToDOM(`
      <button type="button" class="ytkn-one-notice" ${onClick ? '' : 'tabindex="-1"'}>
        ${picture ? `<img src="${Utils.safeText(picture)}" alt="" referrerpolicy="no-referrer" />` : ''}
        <span>${Utils.safeText(text)}</span>
      </button>
    `)
    if (onClick) {
      notice.classList.add('ytkn-one-notice-action')
      notice.addEventListener('click', () => {
        notice.remove()
        onClick()
      })
    }
    noticesElement.append(notice)
    while (noticesElement.children.length > MAX_NOTICES) noticesElement.firstElementChild.remove()
    setTimeout(() => notice.remove(), NOTICE_FOR)
  },

  /**
   * Skips the song, once whoever pressed it says so. During its intro, it
   * skips just that, to the song, without asking.
   */
  async skip() {
    const [queue, state] = await Promise.all([Queue.load(), State.load()])
    const current = queue.items[0]
    if (!current) return
    const status = PlayerLink.live()
    if (status?.itemId === current.id && status.titleCard) return PlayerLink.send('skip-intro')
    const yes = await Confirm({
      title: t('oneScreenSkipTitle'),
      text: t('oneScreenSkipText', current.video.title),
      confirm: t('oneScreenSkip'),
      theme: Theme.resolve(state),
    })
    // (Unless it's moved on by itself while they were asked)
    if (yes && (await Queue.load()).items[0]?.id === current.id) await Queue.removeItem(0)
  },

  /**
   * Back to two screens: this tab carries on as the Player, the song full
   * screen, and Karaoke Controls open in a window of their own, to drag to
   * the other screen
   */
  async useTwoScreens() {
    ViewMode.setOneScreen(false)
    OneScreen.stop()
    await State.update({ screens: 'two' })
    chrome.runtime.sendMessage({ type: 'ytkn-open-kiosk', newWindow: true }).catch(() => {})
  },

  /** The notices go (this tab's stopped being one screen) */
  stop() {
    open = false
    clearTimeout(idleTimer)
    noticesElement?.remove()
    noticesElement = null
    document.documentElement.classList.remove('ytkn-drawer-open')
  },
}

/**
 * @param {YTKNDrawerChange} change
 */
function changed(change) {
  const root = document.documentElement
  root.classList.toggle('ytkn-drawer-open', change.open)
  root.style.setProperty('--ytkn-drawer-width', `${drawerWidth(window.innerWidth)}px`)
  root.style.setProperty('--ytkn-drawer-shared', `${OneScreen.sharedWidth()}px`)
  stillUsed()
  listeners.forEach(listener => listener(change))
}

/** Someone's using the drawer: it stays open a while longer */
function stillUsed() {
  clearTimeout(idleTimer)
  if (!open) return
  idleTimer = setTimeout(() => {
    if (open) OneScreen.close({ reset: true })
  }, IDLE_CLOSE)
}

// Anything done in the drawer or a dialog over it, and any key, counts as
// using it. Moving the mouse over the song doesn't.
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input']) {
  document.addEventListener(type, event => {
    if (!open) return
    const target = /** @type {Element | null} */ (event.target instanceof Element ? event.target : null)
    if (type === 'pointermove' && !target?.closest('.ytkn-kiosk-drawer, dialog')) return
    stillUsed()
  }, { capture: true, passive: true })
}

window.addEventListener('resize', () => {
  if (!OneScreen.active()) return
  const root = document.documentElement
  root.style.setProperty('--ytkn-drawer-width', `${drawerWidth(window.innerWidth)}px`)
  root.style.setProperty('--ytkn-drawer-shared', `${OneScreen.sharedWidth()}px`)
})

/**
 * The shortcuts, before YouTube's own see them (YouTube's watch page has its
 * own, and some are the same keys). Not while typing, or in a dialog.
 * @param {KeyboardEvent} event
 */
function onKeyDown(event) {
  if (!OneScreen.active() || event.defaultPrevented) return
  const target = /** @type {Element | null} */ (event.target instanceof Element ? event.target : null)
  if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return
  if (document.querySelector('dialog[open]')) return
  const shortcut = shortcutFor(event)
  if (!shortcut) return
  // Space on a button presses the button
  if (shortcut === 'play' && event.key === ' ' && target?.closest('button')) return
  if (shortcut === 'close' && !OneScreen.isOpen()) return
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.repeat) return
  if (shortcut === 'play') PlayerLink.send('toggle-play')
  if (shortcut === 'next') OneScreen.skip()
  if (shortcut === 'search') OneScreen.open('search', { focus: true })
  if (shortcut === 'queue') OneScreen.toggle('queue', document.querySelector('.ytkn-kiosk-drawer')?.getAttribute('ytkn-view') ?? null)
  if (shortcut === 'close') OneScreen.close()
}

window.addEventListener('keydown', onKeyDown, true)
