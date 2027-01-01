import { formatNumber, locale, t } from './i18n.mjs'
import { YouTubeDom } from './youtube-dom.mjs'

/** @type {{ url: string, at: number } | null} See Utils.youtubeNavigate */
let lastNavigation = null

export const Utils = {
  /**
   * @param {string} url
   * @returns {string}
   */
  urlToID(
    url = window.location.search
  ) {
    const params = new URLSearchParams(url.split('?')[1])
    return params.get('v')
  },

  /**
   * The video on this watch page, once YouTube has shown which it is: its
   * title, for the one in the address (see YouTubeDom.videoTitle). Until
   * then, null: wait and ask again (see watchVideo in watch-video.mjs, which
   * also has a way that needs none of YouTube's elements).
   *
   * Not the page's title meta, which YouTube leaves on the first video when
   * moving between videos, nor the player's own title, which is the
   * advert's during one.
   * @returns {YTKNVideo | null}
   */
  currentVideo() {
    const id = Utils.urlToID()
    const title = YouTubeDom.videoTitle()
    const loaded = YouTubeDom.loadedVideoId()
    // (Still the last video's, while moving to this one)
    if (!id || !title || (loaded && loaded !== id)) return null
    const video = YouTubeDom.mainVideo()
    const advert = YouTubeDom.advertSigns()
    return {
      id,
      title,
      url: `${window.location.pathname}${window.location.search}`,
      image: Utils.videoImage(id),
      // (Not an advert's)
      duration: Number.isFinite(video?.duration) && video.duration > 0 && !advert.byClass && !advert.byUi ? video.duration : null,
    }
  },

  /**
   * @param {string} id The ID of the video
   * @param {string=} size hqdefault (4:3) or mqdefault (16:9, smaller)
   * @returns {string} The image URL
   */
  videoImage(id, size = 'hqdefault') {
    return `https://i.ytimg.com/vi/${id}/${size}.jpg`
  },

  /**
   * @param {string} durationString
   * @returns {number}
   */
  durationStringToInt(durationString) {
    const durationSplit = durationString.split(':').map(Number)
    if (durationSplit.length === 3) return durationSplit[0] * 60 * 60 + durationSplit[1] * 60 + durationSplit[2]
    return durationSplit[0] * 60 + durationSplit[1]
  },

  /**
   * @param {number} seconds
   * @return {string} e.g. 3:05
   */
  clockString(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
    const h = Math.floor(seconds / 3600)
    const m = Math.floor(seconds / 60) % 60
    const s = String(Math.floor(seconds) % 60).padStart(2, '0')
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
  },

  /**
   * @param {number} seconds
   * @return {string} e.g. "4 min"
   */
  minutesString(seconds) {
    if (!Number.isFinite(seconds) || seconds < 60) return t('lessThanAMinute')
    return formatNumber(Math.round(seconds / 60), { style: 'unit', unit: 'minute', unitDisplay: 'short' })
  },

  /**
   * @param {number} timestamp
   * @return {string} e.g. "12 min ago"
   */
  timeAgoString(timestamp) {
    const minutes = Math.floor((Date.now() - timestamp) / 60000)
    if (minutes < 1) return t('justNow')
    const ago = new Intl.RelativeTimeFormat(locale, { style: 'short' })
    if (minutes < 60) return ago.format(-minutes, 'minute')
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return ago.format(-hours, 'hour')
    return new Date(timestamp).toLocaleDateString(locale)
  },

  /**
   * @param {string} html
   * @returns {HTMLElement}
   */
  stringToDOM(html) {
    const parent = document.createElement('div')
    parent.innerHTML = html
    const element = parent.children[0]
    element.setAttribute('ytkn', '')
    return element
  },

  /**
   * Draws an element's contents, keeping the pictures already there: a new
   * one, even of the same picture, can be blank for a frame before it's
   * painted, so they'd all flicker each time it's drawn again
   * @param {HTMLElement} container
   * @param {string} html
   */
  redraw(container, html) {
    /** @type {Map<string, HTMLImageElement[]>} Those that have loaded, by their HTML (one may be there twice) */
    const loaded = new Map()
    for (const image of container.querySelectorAll('img')) {
      if (image.complete && image.naturalWidth) loaded.set(image.outerHTML, [...(loaded.get(image.outerHTML) ?? []), image])
    }
    container.innerHTML = html
    for (const image of container.querySelectorAll('img')) {
      const same = loaded.get(image.outerHTML)?.shift()
      if (same) image.replaceWith(same)
    }
  },

  /**
   * @param {string} text
   * @return {string} 
   */
  safeText(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Goes to another YouTube page without reloading this one, the way
   * YouTube's own links do: with its yt-navigate event. (A pushState and a
   * made-up popstate makes YouTube reload the whole page, which flashes the
   * page under Karaoke Controls and resets them.)
   *
   * If that doesn't work (YouTube may change it), asking for the same page
   * again soon after loads it the ordinary way.
   * @param {string} url e.g. /watch?v=..., or /
   */
  youtubeNavigate(url) {
    const now = Date.now()
    const app = document.querySelector('ytd-app')
    const again = lastNavigation?.url === url && now - lastNavigation.at < 15000
    lastNavigation = { url, at: now }
    if (!app || again) {
      window.location.assign(url)
      return
    }
    const { pathname, searchParams } = new URL(url, window.location.origin)
    const videoId = pathname === '/watch' ? searchParams.get('v') : null
    const endpoint = videoId
      ? {
          commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } },
          watchEndpoint: { videoId },
        }
      : {
          commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 3854 } },
          browseEndpoint: { browseId: 'FEwhat_to_watch' },
        }
    app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, detail: { endpoint } }))
  },

  /**
   * @return {string}
   */
  generateID() {
    return Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
  },
 
  /**
   * @param {string} string
   * @return {string}
   */
  titleCase(string) {
    return string.toLowerCase().replace(/(^\w|\s\w)/g, m => m.toUpperCase());
  },

  /**
   * A playback speed, for showing to people
   * @param {number|string} speed
   * @return {string} e.g. "1.05×" ("1,05×" in some languages)
   */
  speedString(speed) {
    return `${formatNumber(Number(speed) || 1, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`
  },

  /**
   * A key change, for showing to people
   * @param {number=} semitones
   * @return {string} e.g. "+2", "−1" or "0"
   */
  keyString(semitones) {
    const pitch = Math.round(Number(semitones) || 0)
    if (pitch > 0) return `+${pitch}`
    if (pitch < 0) return `−${-pitch}`
    return '0'
  },

  /**
   * A lyrics timing (see lyrics.mjs), for showing to people
   * @param {number=} seconds
   * @return {string} e.g. "+0.3s", "−1.2s" or "0s" (in the language's own way)
   */
  lyricsString(seconds) {
    const value = Math.round((Number(seconds) || 0) * 10) / 10
    const digits = value ? 1 : 0
    const parts = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', unitDisplay: 'narrow', minimumFractionDigits: digits, maximumFractionDigits: digits })
      .formatToParts(Math.abs(value))
    // It sits in a small box: the SI "s" where the language's own is longer
    // (German "Sek."), and never split over two lines
    const text = parts.map(part => {
      if (part.type === 'unit' && part.value.length > 2) return 's'
      if (part.type === 'literal') return part.value.replace(/\s/g, '\u202f')
      return part.value
    }).join('')
    return `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`
  },

  /**
   * Marks every element around an element with an attribute, from its parent
   * up to <body>, and unmarks any other element with it. For styles on the
   * elements around YouTube's player: `:has(.its-class)` would do it, but it
   * makes Chrome test every element of YouTube's page, and with YouTube's
   * watch page loaded Chrome then sometimes lost the Kiosk's own `:has()`
   * rules. YouTube moves its player (into theatre mode, for one), so call
   * this again whenever it might have: it only changes what's changed.
   * @param {Element | null} element Null unmarks everything
   * @param {string} name The attribute
   */
  markAncestors(element, name) {
    const around = new Set()
    for (let node = element?.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      around.add(node)
    }
    for (const node of document.querySelectorAll(`[${name}]`)) {
      if (!around.has(node)) node.removeAttribute(name)
    }
    for (const node of around) {
      if (!node.hasAttribute(name)) node.setAttribute(name, '')
    }
  },
}
