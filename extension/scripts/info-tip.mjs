import { localize } from './i18n.mjs'
import { Icon } from './svg.mjs'
import { Utils } from './utils.mjs'

/**
 * Our own tooltips, in place of the browser's (which are slow to appear,
 * look out of place, and can't be tapped open), for the Kiosk, the Player's
 * buttons and our dialogs.
 *
 * - Anything with a title: its title shows a moment after the pointer
 *   arrives, or straight away when it's reached with the keyboard. The title
 *   moves to ytkn-title as it's shown, so the browser's own never shows too.
 * - InfoButton(): an (i) that explains a setting. Its tooltip shows straight
 *   away, and opens when it's tapped too.
 *
 * A tooltip goes as what it's for fades away (the Player's buttons, once the
 * mouse is still), and is back if the mouse moves on it again.
 *
 * Down the side of the Kiosk (the rail) they open beside it, to the right
 * (to the left, right to left, where the rail's on the right); anywhere
 * else above, or below if there's no room. (The Kiosk's stats have tooltips
 * of their own: see KioskStats.bindTips.)
 */

/** How long the pointer rests on something before its title shows */
const TITLE_DELAY = 350
const GAP = 6
const EDGE = 8

/**
 * @param {string} text What the tooltip says
 * @param {{ inline?: boolean }=} options inline: just after a label, rather than in its card's corner
 * @returns {string} HTML
 */
export function InfoButton(text, { inline = false } = {}) {
  const safe = Utils.safeText(text)
  return `<button type="button" class="ytkn-info ${inline ? 'ytkn-info-inline' : ''}" ytkn-info="${safe}" aria-label="${safe}">${Icon('info')}</button>`
}

/**
 * Shows tooltips for everything in an element, now and as it changes
 * @param {HTMLElement} root The Kiosk, a dialog or the Player's overlay
 */
export function bindTips(root) {
  const tip = localize(document.createElement('div'))
  tip.className = 'ytkn-info-tip ytkn-themed'
  tip.setAttribute('role', 'tooltip')
  /** @type {Element | null} */
  let showing = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let waiting
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let watching
  /** @type {Element | null} What's faded away with the pointer still on it */
  let faded = null

  /** @param {Element} target */
  const show = target => {
    clearTimeout(waiting)
    const text = textOf(target)
    if (!text || !isSeen(target)) return hide()
    showing = target
    tip.textContent = text
    tip.setAttribute('ytkn-theme', root.getAttribute('ytkn-theme') ?? 'dark')
    // A dialog is drawn above everything else, and a full-screen element
    // instead of everything else, so it goes in those
    const container = root instanceof HTMLDialogElement ? root : document.fullscreenElement ?? document.body
    if (tip.parentElement !== container) container.append(tip)
    tip.style.left = '0px' // (measured at full width, not squeezed by the screen's edge)
    tip.style.top = '0px'
    tip.classList.add('ytkn-info-tip-on')
    place(tip, target)
    // Gone from under the pointer (the Kiosk redraws often), or faded away
    clearInterval(watching)
    watching = setInterval(() => {
      if (!showing?.isConnected) hide()
      else if (!isSeen(showing)) fade()
    }, 250)
  }
  const hide = () => {
    clearTimeout(waiting)
    clearInterval(watching)
    showing = null
    faded = null
    tip.classList.remove('ytkn-info-tip-on')
  }
  const fade = () => {
    const target = showing
    hide()
    faded = target
  }

  root.addEventListener('pointerover', event => {
    const target = targetOf(event.target)
    if (!target || target === showing) return
    if (target.hasAttribute('ytkn-info')) return show(target)
    takeTitle(target)
    hide()
    if (event.pointerType !== 'touch') waiting = setTimeout(() => show(target), TITLE_DELAY)
  })
  root.addEventListener('pointerout', event => {
    const target = targetOf(event.target)
    if (target && targetOf(event.relatedTarget) !== target) hide()
  })
  // It goes with its button, as that starts to fade
  root.addEventListener('transitionrun', event => {
    if (showing && event.propertyName === 'opacity' && event.target instanceof Element &&
      event.target.contains(showing) && isFadingOut(event.target)) fade()
  })
  root.addEventListener('pointermove', event => {
    if (!faded || targetOf(event.target) !== faded) return
    const target = faded
    faded = null
    waiting = setTimeout(() => show(target), TITLE_DELAY)
  })
  root.addEventListener('focusin', event => {
    const target = targetOf(event.target)
    if (!target) return
    takeTitle(target)
    if (target.hasAttribute('ytkn-info') || target.matches(':focus-visible')) show(target)
  })
  root.addEventListener('focusout', event => {
    if (targetOf(event.target)) hide()
  })
  root.addEventListener('click', event => {
    const target = targetOf(event.target)
    if (!target) return
    // An (i) opens with a tap (there's no hover on a touch screen), or closes
    // if it's open; anything else has done what it's for
    if (target.hasAttribute('ytkn-info')) {
      event.preventDefault()
      if (showing === target && event.pointerType !== 'mouse') hide()
      else show(target)
    } else {
      hide()
    }
  })
  root.addEventListener('scroll', hide, true)
  // Gone with what it's for
  new MutationObserver(() => {
    if (!root.isConnected) {
      hide()
      tip.remove()
    }
  }).observe(document.body, { childList: true })
}

/**
 * Changes what something's tooltip says, for something already on the page
 * (a title set now would show the browser's tooltip as well as ours)
 * @param {Element} element
 * @param {string} text
 */
export function setTip(element, text) {
  element.removeAttribute('title')
  if (element.getAttribute('ytkn-title') !== text) element.setAttribute('ytkn-title', text)
  if (!element.textContent.trim() && element.getAttribute('aria-label') !== text) element.setAttribute('aria-label', text)
}

/**
 * @param {EventTarget | null} target
 * @returns {Element | null} What a tooltip would be for
 */
function targetOf(target) {
  return target instanceof Element ? target.closest('[ytkn-info], [title], [ytkn-title]') : null
}

/**
 * @param {Element} target
 * @returns {boolean} Can it be seen: not hidden or faded away, nor anything it's in
 */
function isSeen(target) {
  return target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
}

/**
 * @param {Element} element
 * @returns {boolean} Has it started to fade away to nothing
 */
function isFadingOut(element) {
  return element.getAnimations().some(animation => animation instanceof CSSTransition &&
    animation.transitionProperty === 'opacity' &&
    /** @type {KeyframeEffect} */ (animation.effect).getKeyframes().at(-1)?.opacity === '0')
}

/**
 * Moves a title to ytkn-title so the browser doesn't show it as well. Things
 * named only by their title (icon buttons) keep the name for screen readers.
 * The page may set a new title any time: that one's moved next time.
 * @param {Element} target
 */
function takeTitle(target) {
  const title = target.getAttribute('title')
  if (title === null) return
  target.removeAttribute('title')
  target.setAttribute('ytkn-title', title)
  if (!target.hasAttribute('aria-label') && !target.textContent.trim()) target.setAttribute('aria-label', title)
}

/**
 * @param {Element} target
 * @returns {string}
 */
function textOf(target) {
  return target.getAttribute('ytkn-info') ?? target.getAttribute('title') ?? target.getAttribute('ytkn-title') ?? ''
}

/**
 * @param {HTMLElement} tip
 * @param {Element} target
 */
function place(tip, target) {
  const box = target.getBoundingClientRect()
  const width = tip.offsetWidth
  const height = tip.offsetHeight
  const clampX = x => Math.min(Math.max(EDGE, x), window.innerWidth - width - EDGE)
  const clampY = y => Math.min(Math.max(EDGE, y), window.innerHeight - height - EDGE)
  // Down the Kiosk's rail: beside it
  if (target.closest('.ytkn-kiosk-rail') && target.parentElement && getComputedStyle(target.parentElement).flexDirection === 'column') {
    tip.style.left = `${getComputedStyle(target).direction === 'rtl' ? box.left - GAP - width : box.right + GAP}px`
    tip.style.top = `${clampY(box.top + box.height / 2 - height / 2)}px`
    return
  }
  const above = box.top - height - GAP
  tip.style.left = `${clampX(box.left + box.width / 2 - width / 2)}px`
  tip.style.top = `${above >= EDGE ? above : box.bottom + GAP}px`
}
