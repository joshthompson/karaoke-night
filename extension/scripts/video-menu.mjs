import { Icon } from './svg.mjs'
import { VideoCards } from './video-cards.mjs'
import { ViewMode } from './view-mode.mjs'
import { t } from './i18n.mjs'
import { YouTubeDom } from './youtube-dom.mjs'
import { YouTubeChanges } from './youtube-changes.mjs'
import { RemoteConfig } from './remote-config.mjs'

/**
 * Adds an item to YouTube's ⋮ menu on videos: "Add to karaoke" at the top
 * during a session, or "Start a karaoke session" at the bottom otherwise
 * (which starts one with that video first in the queue).
 *
 * YouTube builds its menus on the fly, in one shared popup, and has two kinds:
 * ytd-menu-popup-renderer (older cards) and yt-list-view-model (newer ones).
 * YouTube Music has a third, ytmusic-menu-popup-renderer.
 * So this watches for clicks on buttons in video cards, and if a menu opens
 * just after, puts an item of ours in it.
 *
 * In yt-list-view-model menus that's a copy of YouTube's first item, relabelled, so
 * it looks just like YouTube's own. The older ytd-menu-* items (the ⋮ menu
 * under a video on its own page) are Polymer elements, which draw themselves
 * again from their data when copied, so a copy comes out blank. Those get a
 * plain item, styled to match (.ytkn-menu-item in youtube.css), as does any
 * copy that loses its label.
 */

/**
 * In yt-list-view-model menus, the class YouTube's script puts on an item's
 * container while the pointer's over it (that's its hover). Our copy has to
 * do this itself, as YouTube's script doesn't know it.
 */
const LIST_ITEM_CONTAINER = 'ytListItemViewModelContainer'
const LIST_ITEM_HOVERED = 'ytListItemViewModelHovered'

/** How long after a click to look for the menu it opened (ms). The website's file can change it (see remote-config.mjs). */
const MENU_WAIT = () => RemoteConfig.number('menuWait', 1500)

/*
 * The menus themselves (the popup's list, and the items in it) are in
 * youtube-dom.mjs, with everything else of YouTube's
 */

/**
 * @typedef {Object} YTKNVideoMenuOptions
 * @property {() => Promise<boolean>} isSessionOn
 * @property {(source: { card: HTMLElement | null, watchPage: boolean }) => void} onAdd
 * @property {(source: { card: HTMLElement | null, watchPage: boolean }) => void} onStart
 */

/** @type {YTKNVideoMenuOptions | null} */
let options = null

export const VideoMenu = {
  /**
   * @param {YTKNVideoMenuOptions} menuOptions
   */
  init(menuOptions) {
    if (options) return
    options = menuOptions
    document.addEventListener('click', onClick, true)
  },

  /** The extension's gone (see runDisconnect in youtube.mjs): no more items */
  stop() {
    document.removeEventListener('click', onClick, true)
    document.querySelectorAll('[ytkn-menu-item]').forEach(item => item.remove())
  },
}

/**
 * Remembers which video a menu button belongs to, then waits for its menu
 * @param {MouseEvent} event
 */
function onClick(event) {
  if (ViewMode.isPlayer() || ViewMode.isKiosk()) return
  // (Turned off by the website's file, if they've started doing harm)
  if (RemoteConfig.isOff('menuItems')) return
  const target = /** @type {Element} */ (event.target)
  if (!(target instanceof Element) || target.closest('[ytkn]')) return
  const button = target.closest('button, yt-icon-button, [role="button"]')
  if (!button || button.closest('ytd-popup-container, ytmusic-popup-container')) return

  // The ⋮ menu under the video on a watch page
  const watchPage = window.location.pathname === '/watch' && !!button.closest('ytd-watch-metadata')
  const card = watchPage ? null : VideoCards.cardFor(button)
  if (!card && !watchPage) return

  watchForMenu({ card, watchPage })
}

/** Where YouTube puts its popups (see YouTubeDom) */
const popupSelector = () => YouTubeDom.selector('popups')

/**
 * @returns {HTMLElement[]} The lists of the menus that are open
 */
function getOpenMenuLists() {
  return YouTubeDom.menus().flatMap(({ list }) => [...document.querySelectorAll(list)])
    .filter(list => list.closest(popupSelector()) && isVisible(list))
}

/** @returns {Element[]} YouTube's popups that are open (see YouTubeDom's dropdowns) */
function openDropdowns() {
  return YouTubeDom.all('dropdowns').filter(isVisible)
}

/**
 * Clicking outside a menu closes it, so a menu that's open soon after the
 * click is the one the click opened. If a popup opens but it's none of the
 * menus the extension knows, that's a sign YouTube's changed its menus
 * (see YouTubeChanges).
 * @param {{ card: HTMLElement | null, watchPage: boolean }} source
 */
function watchForMenu(source) {
  const until = Date.now() + MENU_WAIT()
  const openBefore = new Set(openDropdowns())
  let sessionOn = null
  let added = false
  options.isSessionOn().then(on => sessionOn = on)

  const check = () => {
    if (Date.now() > until) {
      if (!added && !getOpenMenuLists().length && openDropdowns().some(popup => !openBefore.has(popup) && popup.textContent.trim())) {
        YouTubeChanges.note('menu', 'unknown')
      }
      return
    }
    requestAnimationFrame(check)
    if (sessionOn === null) return
    const list = getOpenMenuLists()[0]
    if (list) {
      added = true
      addItem(list, source, sessionOn)
    }
  }
  check()
}

/**
 * Puts our item in a menu, if it isn't there already: at the top during a
 * session, when adding songs is what it's for, or else at the bottom, out of
 * the way of YouTube's own. Keeps being called while the menu opens, as
 * YouTube may re-render its items.
 * @param {HTMLElement} list
 * @param {{ card: HTMLElement | null, watchPage: boolean }} source
 * @param {boolean} sessionOn
 */
function addItem(list, source, sessionOn) {
  const itemSelector = YouTubeDom.menus().find(menu => list.matches(menu.list))?.item
  const items = [...list.querySelectorAll(`:scope > ${itemSelector}, :scope > * > ${itemSelector}`)]
    .filter(item => !item.hasAttribute('ytkn-menu-item'))
  const first = items[0]
  const last = items.at(-1)
  if (!first) return

  const label = sessionOn ? t('menuAddToKaraoke') : t('menuStartSession')
  const existing = list.querySelector('[ytkn-menu-item]')
  const inPlace = sessionOn ? existing?.nextElementSibling === first : existing?.previousElementSibling === last
  if (existing && inPlace && existing.ytknSource === source) return
  existing?.remove()

  const onChoose = () => {
    closeMenu(list)
    if (sessionOn) options.onAdd(source)
    else options.onStart(source)
  }

  // Polymer items can't be copied (see above)
  const polymer = first.localName.startsWith('ytd-') || first.localName.startsWith('ytmusic-')
  const item = polymer ? plainItem(label) : copiedItem(first, label)
  setUp(item, source, onChoose)
  if (sessionOn) first.before(item)
  else last.after(item)

  requestAnimationFrame(() => {
    if (!item.isConnected) return
    // A copy that drew itself again without our label or icon: swap in a plain item
    if (!polymer && (!item.textContent.includes(label) || !hasIcon(item))) {
      const plain = plainItem(label)
      setUp(plain, source, onChoose)
      item.replaceWith(plain)
      makeRoom(list, plain)
    } else {
      makeRoom(list, item)
    }
  })
}

/**
 * @param {HTMLElement} item
 * @returns {boolean} Whether our microphone is showing
 */
function hasIcon(item) {
  const icon = item.querySelector('[ytkn-menu-icon] svg')
  return !!icon && icon.getBoundingClientRect().width > 0
}

/**
 * YouTube sizes its popup for the items it had, before ours went in, so ours
 * can be cut short or scrolled out of sight. Make it wider (and anything in
 * it holding it in) so our label fits, and taller so nothing scrolls, moving
 * it left or up if that takes it off the screen.
 * @param {HTMLElement} list
 * @param {HTMLElement} item
 */
function makeRoom(list, item) {
  const popup = list.closest('tp-yt-iron-dropdown') ?? list.closest(popupSelector())
  /** @type {HTMLElement[]} */
  const boxes = []
  for (let box = list; box; box = box.parentElement) {
    boxes.push(box)
    if (box === popup) break
  }

  // Our label cut short inside the item (a copy, sized like YouTube's), or
  // the whole list wider than a box it's in
  const cut = item.scrollWidth - item.clientWidth
  const sideways = boxes.findIndex(box => box.scrollWidth > box.clientWidth + 1)
  const wider = cut > 0 ? cut : sideways === -1 ? 0 : boxes[sideways].scrollWidth - boxes[sideways].clientWidth
  const widerFrom = cut > 0 ? 0 : sideways
  const scroller = boxes.findIndex(box => box.scrollHeight > box.clientHeight + 1)
  const taller = scroller === -1 ? 0 : boxes[scroller].scrollHeight - boxes[scroller].clientHeight

  // Measured first, then set, so one box's change doesn't skew the next
  const sizes = boxes.map(box => ({ width: box.getBoundingClientRect().width, maxHeight: parseFloat(getComputedStyle(box).maxHeight) }))
  boxes.forEach((box, i) => {
    if (wider > 0 && i >= widerFrom) {
      box.style.setProperty('min-width', `${Math.ceil(sizes[i].width + wider)}px`, 'important')
      box.style.setProperty('max-width', 'none', 'important')
    }
    if (taller > 0 && i >= scroller && !Number.isNaN(sizes[i].maxHeight)) {
      box.style.setProperty('max-height', `${Math.ceil(sizes[i].maxHeight + taller)}px`, 'important')
    }
  })

  if (!popup) return
  const rect = popup.getBoundingClientRect()
  const overflowRight = rect.right - (document.documentElement.clientWidth - 8)
  if (overflowRight > 0) popup.style.setProperty('left', `${Math.max(8, rect.left - overflowRight)}px`, 'important')
  const overflowBottom = rect.bottom - (window.innerHeight - 8)
  if (overflowBottom > 0) popup.style.setProperty('top', `${Math.max(8, rect.top - overflowBottom)}px`, 'important')
}

/**
 * @param {HTMLElement} first YouTube's first item
 * @param {string} label
 * @returns {HTMLElement}
 */
function copiedItem(first, label) {
  const item = /** @type {HTMLElement} */ (first.cloneNode(true))
  item.removeAttribute('id')
  item.removeAttribute('focused')
  item.removeAttribute('aria-selected')
  item.classList.remove('iron-selected')
  item.querySelectorAll(`.${LIST_ITEM_HOVERED}`).forEach(element => element.classList.remove(LIST_ITEM_HOVERED))
  for (const [type, hovered] of [['pointerenter', true], ['pointerleave', false]]) {
    item.addEventListener(type, () => {
      item.querySelectorAll(`.${LIST_ITEM_CONTAINER}`).forEach(element => element.classList.toggle(LIST_ITEM_HOVERED, hovered))
    })
  }
  setLabel(item, label)
  setIcon(item, first)
  return item
}

/**
 * @param {string} label
 * @returns {HTMLElement}
 */
function plainItem(label) {
  const item = document.createElement('div')
  item.className = 'ytkn-menu-item'
  item.setAttribute('role', 'menuitem')
  item.tabIndex = 0
  item.innerHTML = `<span ytkn-menu-icon>${Icon('mic')}</span><span class="ytkn-menu-item-label"></span>`
  item.querySelector('.ytkn-menu-item-label').textContent = label
  return item
}

/**
 * Marks the item as ours and makes it work
 * @param {HTMLElement & { ytknSource?: object }} item
 * @param {object} source
 * @param {() => void} onChoose
 */
function setUp(item, source, onChoose) {
  item.setAttribute('ytkn', '')
  item.setAttribute('ytkn-menu-item', '')
  item.ytknSource = source

  // Keep the click away from YouTube's menu, which doesn't know this item
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend']) {
    item.addEventListener(type, event => event.stopPropagation())
  }
  item.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onChoose()
    }
  })
  item.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    onChoose()
  })
}

/**
 * Replaces the first piece of text in the item, and empties any others
 * @param {HTMLElement} item
 * @param {string} label
 */
function setLabel(item, label) {
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)
  let done = false
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent.trim()) continue
    node.textContent = done ? '' : label
    done = true
  }
  item.querySelectorAll('[aria-label]').forEach(element => element.setAttribute('aria-label', label))
}

/** YouTube's icon elements, outermost first */
const ICON_SELECTOR = 'yt-icon, .yt-icon-shape, svg'

/**
 * Puts our microphone where the copy's icon is. YouTube's icon element is
 * swapped out whole: copied, it draws itself again (empty), and its picture
 * may be in a shadow root, which isn't copied at all.
 * @param {HTMLElement} item The copy
 * @param {HTMLElement} first The item it's a copy of, for the icon's size
 */
function setIcon(item, first) {
  const host = item.querySelector(ICON_SELECTOR)
  if (!host) return
  const size = first.querySelector(ICON_SELECTOR)?.getBoundingClientRect()
  const icon = document.createElement('span')
  icon.setAttribute('ytkn-menu-icon', '')
  // Keep its place in the layout (margins and so on come from its classes)
  if (host.getAttribute('class')) icon.setAttribute('class', host.getAttribute('class'))
  icon.style.cssText = `display: inline-flex; flex-shrink: 0; width: ${size?.width || 24}px; height: ${size?.height || 24}px`
  icon.innerHTML = Icon('mic')
  const svg = icon.firstElementChild
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.style.display = 'block'
  host.replaceWith(icon)
}

/**
 * YouTube's popups close on Escape, or on a click outside them
 * @param {HTMLElement} list
 */
function closeMenu(list) {
  const init = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true }
  list.dispatchEvent(new KeyboardEvent('keydown', init))
  document.dispatchEvent(new KeyboardEvent('keydown', init))
  setTimeout(() => {
    if (isVisible(list)) document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
  }, 100)
}

/**
 * @param {Element} element
 * @returns {boolean}
 */
function isVisible(element) {
  if (!element.isConnected) return false
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && !element.closest('[aria-hidden="true"]')
}
