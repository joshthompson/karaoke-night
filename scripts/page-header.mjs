/**
 * Keeps the Karaoke button in YouTube's header (or YouTube Music's) from
 * running into the search box. When there isn't room for the whole button it
 * shrinks to just the icon, and it grows back once there is. In the few window widths where even
 * the icon doesn't fit (YouTube has squeezed its own search box down to
 * nothing just before it collapses it), the button is hidden until there's room.
 */

/** From the most room needed to the least: the whole button, just the icon, hidden */
const FIT_CLASSES = ['', 'ytkn-page-header-compact', 'ytkn-page-header-hidden']

/** The space to keep between the button and whatever is to its left, in px */
const MIN_GAP = 8

/**
 * The headers the button goes in: YouTube's, and YouTube Music's. In each,
 * the parts on the left (the logo), in the middle (the search box) and on the
 * right (the buttons, ours first).
 */
const HEADERS = [
  { bar: 'ytd-masthead', start: '#start > *', center: '#center > *', end: '#end > *' },
  // YouTube Music's middle part runs under its buttons, so measure the search box itself
  { bar: 'ytmusic-nav-bar', start: '#left-content > *', center: 'ytmusic-search-box', end: '#right-content > *' },
]

/** Any of the headers */
const BAR_SELECTOR = HEADERS.map(({ bar }) => bar).join(', ')

let fitFrame = 0
const resizeObserver = new ResizeObserver(() => {
  // On the next frame, not in this callback: shrinking the button resizes the
  // header it's watching, which inside the callback is a "ResizeObserver loop" error
  cancelAnimationFrame(fitFrame)
  fitFrame = requestAnimationFrame(() => PageHeader.fitAll())
})

export const PageHeader = {
  /**
   * Fits the button now, and again whenever the header changes size: the
   * window being resized, or YouTube adding its own buttons
   * @param {HTMLElement} header The .ytkn-page-header element
   */
  watch(header) {
    const masthead = header.closest(BAR_SELECTOR)
    if (!masthead) return
    resizeObserver.observe(masthead)
    resizeObserver.observe(header.parentElement)
    PageHeader.fit(header)
  },

  fitAll() {
    document.querySelectorAll('.ytkn-page-header').forEach(header => PageHeader.fit(header))
  },

  /** @param {HTMLElement} header */
  fit(header) {
    const masthead = header.closest(BAR_SELECTOR)
    if (!masthead) return
    // Try each size, biggest first, measuring before the browser paints so
    // the button never flickers
    header.classList.remove(...FIT_CLASSES.filter(Boolean))
    for (const fitClass of FIT_CLASSES) {
      if (fitClass) header.classList.add(fitClass)
      if (fitClass === FIT_CLASSES.at(-1) || isClear(header, masthead)) return
      if (fitClass) header.classList.remove(fitClass)
    }
  },
}

/**
 * Whether YouTube's header still fits with the button in it: nothing on the
 * button's left (the logo, search box or voice search button) runs into it,
 * the search box isn't pushed into the logo, and YouTube's own buttons aren't
 * pushed off the right edge. The last two happen in narrow windows, where
 * YouTube has collapsed its search box to an icon.
 * @param {HTMLElement} header
 * @param {HTMLElement} masthead
 * @return {boolean}
 */
function isClear(header, masthead) {
  const parts = HEADERS.find(({ bar }) => masthead.matches(bar))
  const boxes = selector => [...masthead.querySelectorAll(selector)]
    .map(element => element.getBoundingClientRect())
    .filter(box => box.width > 0)
  const start = boxes(parts.start)
  const center = boxes(parts.center)
  const end = boxes(parts.end)
  const startRight = Math.max(...start.map(box => box.right))
  const centerLeft = Math.min(...center.map(box => box.left))
  const centerRight = Math.max(...center.map(box => box.right))
  const endRight = Math.max(...end.map(box => box.right))
  // Half a pixel of slack, for boxes at fractional positions
  return header.getBoundingClientRect().left >= Math.max(startRight, centerRight) + MIN_GAP
    && centerLeft >= startRight - 0.5
    && endRight <= masthead.getBoundingClientRect().right + 0.5
}
