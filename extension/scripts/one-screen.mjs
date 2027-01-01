import { Config } from './config.mjs'
import { ViewMode } from './view-mode.mjs'
import { State } from './state.mjs'
import { Queue } from './queue.mjs'
import { PlayerLink } from './player-link.mjs'
import { Requests } from './requests.mjs'
import { Confirm } from './modal.mjs'
import { Theme } from './theme.mjs'
import { Utils } from './utils.mjs'
import { localize, t } from './i18n.mjs'

/**
 * One screen: a night with just the one screen (a TV, or a laptop on its
 * own). The tab is the Player, and Karaoke Controls are in a drawer at the
 * side, which guests walk up to, add themselves to the queue with, and
 * leave. With the drawer closed, the song fills the screen; open, the song
 * shrinks beside it rather than being covered, so the lyrics stay in view.
 *
 * This keeps what's shared between the Player (player.mjs, which plays the
 * songs and shows the floating bar) and Karaoke
 * Controls (kiosk.mjs, which builds the drawer when this tab is one screen):
 * - whether the drawer's open, and how wide it is (see drawerWidth), with
 *   the handle on its edge to make it wider or narrower
 * - notices along the top of the song: a song added, a song request
 * - keyboard shortcuts
 * - closing the drawer once nobody's used it for a while (IDLE_CLOSE), and
 *   starting it afresh for the next guest
 * - asking before a song's skipped, as anyone walking past could press it
 *
 * - leaving: Exit, in the drawer, makes this tab Karaoke Controls again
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

/** Narrower than this, the window's too narrow to share: the drawer covers the song */
const NARROW = 760
/** The narrowest the drawer's handle makes it (px) */
export const DRAWER_MIN = 320
/** How far the drawer's handle moves with an arrow key (px) */
const KEY_STEP = 24

/**
 * The widest the drawer's handle makes it, in a window this wide: 60%, so
 * the song keeps the rest
 * @param {number} windowWidth
 * @returns {number}
 */
export function drawerMax(windowWidth) {
  return Math.max(DRAWER_MIN, Math.round(windowWidth * 0.6))
}

/**
 * How wide the drawer is, for a window this wide: as wide as it was made
 * with its handle (within DRAWER_MIN and drawerMax), or else about 30%,
 * from 360 to 480 pixels. In a window too narrow to share, it covers the
 * song.
 * @param {number} windowWidth
 * @param {number=} chosen The width it was made with its handle, or 0
 * @returns {number}
 */
export function drawerWidth(windowWidth, chosen = 0) {
  if (windowWidth < NARROW) return windowWidth
  if (chosen > 0) return Math.round(Math.min(drawerMax(windowWidth), Math.max(DRAWER_MIN, chosen)))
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
/** The width the drawer was made with its handle, or 0 (see YTKNState.drawerWidth) */
let chosenWidth = 0
/** Being dragged with its handle */
let resizing = false
/** @type {HTMLElement | null} */
let noticesElement = null

export const OneScreen = {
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
    const width = drawerWidth(window.innerWidth, chosenWidth)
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
    // (In our language's direction: it may have changed since)
    localize(noticesElement)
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
   * Makes the handle on the drawer's edge resize it: dragged, or with the
   * arrow keys (Home and End go to the narrowest and widest), or back to
   * the usual width with a double-click. The song beside it follows (see
   * ytkn-player.css). Remembered for next time.
   * @param {HTMLElement} handle
   */
  bindHandle(handle) {
    const root = document.documentElement
    // (The drawer's direction, from our language: YouTube's page has its own)
    const rtl = () => getComputedStyle(handle).direction === 'rtl'
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      event.preventDefault()
      handle.setPointerCapture(event.pointerId)
      resizing = true
      // (The song keeps up, rather than sliding after it)
      root.classList.add('ytkn-drawer-resizing')
      const move = (/** @type {PointerEvent} */ moved) => {
        const width = rtl() ? moved.clientX : window.innerWidth - moved.clientX
        chosenWidth = drawerWidth(window.innerWidth, width)
        setSizes()
      }
      const done = () => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('lostpointercapture', done)
        resizing = false
        root.classList.remove('ytkn-drawer-resizing')
        saveWidth()
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('lostpointercapture', done)
    })
    handle.addEventListener('keydown', event => {
      const current = drawerWidth(window.innerWidth, chosenWidth)
      const wider = rtl() ? 'ArrowRight' : 'ArrowLeft'
      const narrower = rtl() ? 'ArrowLeft' : 'ArrowRight'
      /** @type {number | null} */
      let width = null
      if (event.key === wider) width = current + KEY_STEP
      if (event.key === narrower) width = current - KEY_STEP
      if (event.key === 'Home') width = DRAWER_MIN
      if (event.key === 'End') width = drawerMax(window.innerWidth)
      if (width === null) return
      event.preventDefault()
      event.stopPropagation()
      chosenWidth = drawerWidth(window.innerWidth, width)
      setSizes()
      saveWidth()
    })
    handle.addEventListener('dblclick', () => {
      chosenWidth = 0
      setSizes()
      saveWidth()
    })
    setSizes()
  },

  /**
   * Exit, in the drawer: leaves one screen for Karaoke Controls (see leave),
   * once whoever pressed it says so, if a song's on (it stops: and Exit, by
   * the drawer's toggle, could be taken for closing the drawer)
   */
  async exit() {
    const [queue, state] = await Promise.all([Queue.load(), State.load()])
    const current = queue.items[0]
    if (current && PlayerLink.live()?.itemId === current.id) {
      const yes = await Confirm({
        title: t('oneScreenLeaveTitle'),
        text: t('oneScreenLeaveText', current.video.title),
        confirm: t('oneScreenLeave'),
        theme: Theme.resolve(state),
      })
      if (!yes || !OneScreen.active()) return
    }
    OneScreen.leave()
  },

  /**
   * This tab stops being one screen, and loads again as Karaoke Controls, on
   * YouTube's home page. The song stops here, and starts again from where it
   * got to when a Player opens (see startSong in player.mjs).
   */
  async leave() {
    await Requests.beforeLeaving()
    const status = PlayerLink.live()
    // The song stops here at once, so it isn't heard twice
    document.querySelectorAll('video').forEach(video => video.pause())
    const saved = status?.itemId && status.time >= 2
      ? PlayerLink.savePosition(status.itemId, status.time)
      : null
    // The address first: while it still says #ytkn-play, the tab takes
    // itself for the Player again (see ViewMode.isPlayer). Only its hash,
    // or YouTube's own navigation follows the change, and goes back to the
    // song's page.
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${Config.KIOSK_HASH}`)
    ViewMode.setKiosk(true)
    OneScreen.stop()
    // (So a Player opened next isn't taken for this one, still open)
    PlayerLink.closed()
    await Promise.all([saved, State.update({ screens: 'two' })])
    // (view-flag.js makes it Karaoke Controls, from the address, as it loads)
    window.location.replace(`/#${Config.KIOSK_HASH}`)
  },

  /** The notices go (this tab's stopped being one screen) */
  stop() {
    open = false
    clearTimeout(idleTimer)
    noticesElement?.remove()
    noticesElement = null
    document.documentElement.classList.remove('ytkn-drawer-open', 'ytkn-drawer-beside', 'ytkn-drawer-resizing')
  },
}

/**
 * @param {YTKNDrawerChange} change
 */
function changed(change) {
  document.documentElement.classList.toggle('ytkn-drawer-open', change.open)
  setSizes()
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

/**
 * How wide the drawer is, and how much of the width it takes from the song,
 * for the styles (the drawer in ytkn-kiosk.css, the song in ytkn-player.css),
 * and for the handle's screen reader
 */
function setSizes() {
  const root = document.documentElement
  const width = drawerWidth(window.innerWidth, chosenWidth)
  root.style.setProperty('--ytkn-drawer-width', `${width}px`)
  root.style.setProperty('--ytkn-drawer-shared', `${OneScreen.sharedWidth()}px`)
  // (Or it covers the song, and has no handle)
  root.classList.toggle('ytkn-drawer-beside', width < window.innerWidth)
  const handle = document.querySelector('.ytkn-kiosk-drawer-handle')
  if (!handle) return
  handle.setAttribute('aria-valuemin', String(Math.min(DRAWER_MIN, width)))
  handle.setAttribute('aria-valuemax', String(drawerMax(window.innerWidth)))
  handle.setAttribute('aria-valuenow', String(width))
}

/** Remembers the width the handle's made the drawer, and YouTube sizes the video for it */
function saveWidth() {
  State.update({ drawerWidth: chosenWidth })
  window.dispatchEvent(new Event('resize'))
}

window.addEventListener('resize', () => {
  if (OneScreen.active()) setSizes()
})

// The width it was made last time (or on another tab)
State.load().then(state => {
  chosenWidth = state.drawerWidth
  if (OneScreen.active()) setSizes()
})
State.addChangeListener(state => {
  if (resizing || state.drawerWidth === chosenWidth) return
  chosenWidth = state.drawerWidth
  if (OneScreen.active()) setSizes()
})

/** The keys held down that were shortcuts here (their codes), whose release YouTube mustn't see either */
const held = new Set()

/**
 * The shortcuts, before YouTube's own see them (YouTube's watch page has its
 * own, and some are the same keys). Not while typing, or in a dialog.
 * @param {KeyboardEvent} event
 */
function onKeyDown(event) {
  held.delete(event.code)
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
  held.add(event.code)
  if (event.repeat) return
  if (shortcut === 'play') PlayerLink.send('toggle-play')
  if (shortcut === 'next') OneScreen.skip()
  if (shortcut === 'search') OneScreen.open('search', { focus: true })
  if (shortcut === 'queue') OneScreen.toggle('queue', document.querySelector('.ytkn-kiosk-drawer')?.getAttribute('ytkn-view') ?? null)
  if (shortcut === 'close') OneScreen.close()
}

/**
 * A shortcut's key let go. YouTube plays or pauses when space is let go, not
 * when it's pressed (holding it plays faster), even if it never saw it
 * pressed: it would undo what the shortcut just did.
 * @param {KeyboardEvent} event
 */
function onKeyUp(event) {
  if (!held.delete(event.code)) return
  event.preventDefault()
  event.stopImmediatePropagation()
}

window.addEventListener('keydown', onKeyDown, true)
window.addEventListener('keyup', onKeyUp, true)
