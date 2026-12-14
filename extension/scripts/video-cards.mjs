import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'
import { Search } from './search.mjs'
import { YouTubeDom } from './youtube-dom.mjs'

/**
 * Finds the "cards" (thumbnail + title blocks) for videos anywhere on a YouTube
 * page and reads video details out of them.
 *
 * YouTube changes its component names regularly, so rather than relying on
 * specific tags this starts from every link to a video and works out which
 * card it belongs to. Known card tags are used where possible, with a generic
 * fallback for any card type we don't know about yet.
 */

/** Links that point at a single video (YouTube Music's are relative: watch?v=) */
const VIDEO_LINK_SELECTOR = 'a[href*="watch?v="], a[href*="/shorts/"]'

/**
 * Known card elements. `closest()` returns the innermost match, so wrapper
 * elements (like ytd-rich-item-renderer) are only used when nothing more
 * specific exists inside them.
 */
const KNOWN_CARD_SELECTOR = [
  'yt-lockup-view-model',
  'ytm-shorts-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
  'ytd-video-renderer',
  'ytd-rich-grid-media',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-playlist-video-renderer',
  'ytd-playlist-panel-video-renderer',
  'ytd-reel-item-renderer',
  'ytd-movie-renderer',
  'ytd-playlist-renderer',
  'ytd-grid-playlist-renderer',
  'ytd-compact-playlist-renderer',
  'ytd-radio-renderer',
  'ytd-compact-radio-renderer',
  'ytd-rich-item-renderer',
  // YouTube Music: rows of songs and videos, cards in its shelves, and the
  // top result of a search (which holds rows of its own)
  'ytmusic-responsive-list-item-renderer',
  'ytmusic-two-row-item-renderer',
  'ytmusic-card-shelf-renderer',
].join(', ')

/** YouTube Music's cards that hold rows of other songs, which aren't theirs */
const MUSIC_ROW_SELECTOR = 'ytmusic-responsive-list-item-renderer'

/** Cards that are always a playlist or mix rather than a single video */
const PLAYLIST_CARD_SELECTOR = [
  'ytd-playlist-renderer',
  'ytd-grid-playlist-renderer',
  'ytd-compact-playlist-renderer',
  'ytd-radio-renderer',
  'ytd-compact-radio-renderer',
].join(', ')

/** Elements that only appear in playlist / mix thumbnails */
const PLAYLIST_MARKER_SELECTOR = [
  'yt-collection-thumbnail-view-model',
  'yt-collections-stack',
  'ytd-playlist-thumbnail',
  'a[href*="/playlist?list="]',
].join(', ')

/**
 * Signs on a card that its video is live now, which aren't YouTube's words
 * (so they work in every language): attributes, and the classes of its
 * badges. The website's file can add more (see YouTubeDom's liveMarkers).
 */
const LIVE_MARKER_SELECTOR = [
  '[is-live-video]',
  '.badge-style-type-live-now',
  '.badge-style-type-live-now-alternate',
  '[class*="thumbnail-live"]',
  '[class*="badge-shape--live"]',
  'badge-shape[class*="live"]',
  'yt-thumbnail-overlay-badge-view-model [class*="live"]',
  'ytd-thumbnail-overlay-time-status-renderer[overlay-style="LIVE"]',
].join(', ')

/** The same, in English words: only a further sign, as other languages have their own */
const LIVE_LABEL_SELECTOR = '[aria-label="LIVE"]'

/** Places that contain video links which aren't cards we should touch */
const IGNORE_SELECTOR = [
  '[ytkn]',
  '#movie_player',
  'ytd-player',
  'ytd-masthead',
  'tp-yt-app-drawer',
  'ytd-mini-guide-renderer',
  'ytmusic-nav-bar',
  'ytmusic-player-bar',
  'ytmusic-miniplayer',
].join(', ')

/** When climbing the DOM for an unknown card type, never go past these */
const GENERIC_STOP_SELECTOR = [
  'body',
  'ytd-app',
  'ytd-page-manager',
  'ytd-browse',
  'ytd-search',
  'ytd-watch-flexy',
  '#primary',
  '#secondary',
  '#contents',
  '#items',
].join(', ')

const DURATION_REGEX = /^\d{1,2}(:\d{2}){1,2}$/
const LIVE_TEXT_REGEX = /^live( now)?$/i

export const VideoCards = {
  /**
   * The card something inside it (like its ⋮ menu button) belongs to
   * @param {Element} element
   * @returns {HTMLElement | null}
   */
  cardFor(element) {
    if (element.closest(IGNORE_SELECTOR)) return null
    const known = element.closest(knownCards())
    if (known) return primaryLink(known) ? known : null
    // Unknown card types: the nearest parent with links to exactly one video
    let parent = element.parentElement
    while (parent && !parent.matches(GENERIC_STOP_SELECTOR)) {
      const ids = new Set(
        [...parent.querySelectorAll(VIDEO_LINK_SELECTOR)].map(a => idFromHref(a.getAttribute('href'))).filter(Boolean),
      )
      if (ids.size === 1) return parent
      if (ids.size > 1) return null
      parent = parent.parentElement
    }
    return null
  },

  /**
   * Works out whether a card can be added to the queue
   * @param {HTMLElement} card
   * @returns {string | null} A reason the card can't be queued, or null if it can
   */
  blockReason(card) {
    if (isLive(card)) return t('liveNotSupported')
    return null
  },

  /**
   * Is a card live now, by signs that aren't YouTube's words? (For the
   * YouTube check: see isLive)
   * @param {HTMLElement} card
   * @returns {boolean}
   */
  isLiveBySigns(card) {
    return !!card.querySelector(liveMarkers())
  },

  /**
   * Could a card read with details() be live, without it showing? A video
   * that isn't live shows its length on its card, so one that doesn't may
   * be: its data says (see addVideoFromMenu in youtube.mjs). Not shorts,
   * which never show it, nor playlists.
   * @param {HTMLElement} card
   * @param {YTKNVideo} video What details() read from it
   * @returns {boolean}
   */
  isLiveMaybe(card, video) {
    return !video.duration && !isPlaylist(card) && !isShort(card)
  },

  /**
   * Reads the video a card links to. Playlist and mix cards link to their first
   * video, but show the playlist's title, so that video's details are looked up.
   * @param {HTMLElement} card
   * @returns {Promise<YTKNVideo | null>}
   */
  async details(card) {
    const link = primaryLink(card)
    const id = link && idFromHref(link.getAttribute('href'))
    if (!id) return null

    const video = {
      id,
      title: findTitle(card, link) || t('unknownVideo'),
      url: `/watch?v=${id}`,
      image: Utils.videoImage(id),
      duration: null,
      ...(findArtist(card) && { channel: findArtist(card) }),
    }

    if (isPlaylist(card)) {
      // The first video's own title, from its data. (Only if that can't be
      // had, the mix's, without the "Mix - " YouTube puts before it in English)
      video.title = video.title.replace(/^Mix\s*[-–]\s*/i, '')
      return { ...video, ...await fetchDetails(id) }
    }

    const durationText = findText(card, DURATION_REGEX)
    if (durationText) video.duration = Utils.durationStringToInt(durationText)
    return video
  },
}

/**
 * Looks up a video's title and duration from its watch page's data
 * (Search.video)
 * @param {string} id
 * @returns {Promise<Partial<YTKNVideo>>}
 */
async function fetchDetails(id) {
  try {
    const [video] = await Search.video(id)
    if (!video) return {}
    return {
      ...(video.title && { title: video.title }),
      ...(video.duration > 0 && { duration: video.duration }),
      ...(video.channel && { channel: video.channel }),
      ...(video.views !== undefined && { views: video.views }),
    }
  } catch {
    return {}
  }
}

/**
 * @param {string | null} href
 * @returns {string | null}
 */
function idFromHref(href) {
  if (!href) return null
  try {
    const url = new URL(href, window.location.origin)
    if (url.pathname.startsWith('/shorts/')) return url.pathname.split('/')[2] || null
    if (url.pathname === '/watch') return url.searchParams.get('v')
  } catch {}
  return null
}

/**
 * @param {HTMLAnchorElement} link
 * @returns {HTMLElement | null}
 */
function findCard(link) {
  return link.closest(knownCards()) ?? findGenericCard(link)
}

/**
 * For card types we don't know: starting from a thumbnail link, climb up the
 * DOM as long as every video link inside still points at the same video.
 * @param {HTMLAnchorElement} link
 * @returns {HTMLElement | null}
 */
function findGenericCard(link) {
  // Only start from thumbnail links, so text links (descriptions, comments,
  // timestamps) don't turn random parts of the page into cards
  if (!link.querySelector('img')) return null

  const id = idFromHref(link.getAttribute('href'))
  let card = link
  let parent = link.parentElement

  while (parent && !parent.matches(GENERIC_STOP_SELECTOR)) {
    if (parent.querySelector('video')) break
    const ids = new Set(
      [...parent.querySelectorAll(VIDEO_LINK_SELECTOR)].map(a => idFromHref(a.getAttribute('href'))),
    )
    if (ids.size > 1 || !ids.has(id)) break
    card = parent
    parent = parent.parentElement
  }

  return card
}

/**
 * @param {HTMLElement} card
 * @returns {HTMLAnchorElement | null}
 */
function primaryLink(card) {
  if (card.matches('a') && card.matches(VIDEO_LINK_SELECTOR)) return card
  const links = [...card.querySelectorAll(VIDEO_LINK_SELECTOR)]
    .filter(link => link.closest(MUSIC_ROW_SELECTOR) === card.closest(MUSIC_ROW_SELECTOR))
  // Prefer the thumbnail link, as title links may include timestamps etc.
  return links.find(link => link.querySelector('img')) ?? links[0] ?? null
}

/**
 * @param {HTMLElement} card
 * @param {HTMLAnchorElement} link
 * @returns {string | null}
 */
function findTitle(card, link) {
  const candidates = [
    '#video-title',
    '#video-title-link',
    // YouTube Music
    'ytmusic-responsive-list-item-renderer .title-column .title',
    'ytmusic-two-row-item-renderer .title',
    'ytmusic-card-shelf-renderer .main-card-content-container .title',
    'h3',
    '[class*="Title"]',
    '[class*="title"]',
  ]
  for (const selector of candidates) {
    const element = card.querySelector(selector)
    const title = clean(element?.getAttribute('title')) || clean(element?.textContent)
    if (title) return title
  }
  const textLink = [...card.querySelectorAll(VIDEO_LINK_SELECTOR)].find(a => !a.querySelector('img') && clean(a.textContent))
  return clean(link.getAttribute('title'))
    || clean(textLink?.textContent)
    || clean(card.querySelector('img[alt]')?.getAttribute('alt'))
    || null
}

/**
 * YouTube Music only shows a song's name as its title, so the artist goes
 * underneath it (in YouTube, that's where the channel goes)
 * @param {HTMLElement} card
 * @returns {string | null}
 */
function findArtist(card) {
  if (!card.localName.startsWith('ytmusic-')) return null
  const artist = [...card.querySelectorAll('a[href^="channel/"], a[href^="browse/UC"]')]
    .find(link => link.closest(MUSIC_ROW_SELECTOR) === card.closest(MUSIC_ROW_SELECTOR))
  return clean(artist?.textContent) || null
}

/**
 * @param {HTMLElement} card
 * @returns {boolean}
 */
function isPlaylist(card) {
  if (card.matches(PLAYLIST_CARD_SELECTOR)) return true
  // YouTube Music's mixes link to their first song, in the mix
  if (card.matches('ytmusic-two-row-item-renderer') && /[?&]list=/.test(primaryLink(card)?.getAttribute('href'))) return true
  if (card.querySelector(PLAYLIST_MARKER_SELECTOR)) return true
  // Lockups are used for videos, playlists and mixes, and tag themselves with a
  // content-id-<id> class. For playlists/mixes that ID is a playlist ID rather
  // than the video ID. (Don't use `list=` in links: on watch pages YouTube links
  // ordinary videos as the start of a mix.)
  const contentId = card.querySelector('[class*="content-id-"]')?.className.match(/content-id-([\w-]+)/)?.[1]
  const videoId = idFromHref(primaryLink(card)?.getAttribute('href'))
  return !!contentId && !!videoId && contentId !== videoId
}

/**
 * @param {HTMLElement} card
 * @returns {boolean}
 */
function isLive(card) {
  return VideoCards.isLiveBySigns(card) || !!card.querySelector(LIVE_LABEL_SELECTOR) || !!findText(card, LIVE_TEXT_REGEX)
}

/**
 * @param {HTMLElement} card
 * @returns {boolean}
 */
function isShort(card) {
  return card.localName.startsWith('ytm-shorts') || !!card.querySelector('a[href*="/shorts/"]')
}

/** The card elements: the website file's (see YouTubeDom), then those known here */
function knownCards() {
  return [YouTubeDom.selector('cards'), KNOWN_CARD_SELECTOR].filter(Boolean).join(', ')
}

/** Signs a card's live: the website file's, then those known here */
function liveMarkers() {
  return [YouTubeDom.selector('liveMarkers'), LIVE_MARKER_SELECTOR].filter(Boolean).join(', ')
}

/**
 * Finds the first text node inside an element that entirely matches a regex
 * @param {HTMLElement} root
 * @param {RegExp} regex
 * @returns {string | null}
 */
function findText(root, regex) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim()
    if (regex.test(text)) return text
  }
  return null
}

/**
 * @param {string | null | undefined} text
 * @returns {string}
 */
function clean(text) {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}
