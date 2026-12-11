import { RemoteConfig } from './remote-config.mjs'
import { YouTubeChanges } from './youtube-changes.mjs'

/**
 * Everything of YouTube's page that the extension finds by its elements, in
 * one place. YouTube renames and moves its elements whenever it likes, and
 * tries changes out on some visitors first, so each thing here is found in
 * more than one way, tried in order:
 *
 * 1. the selectors in the file on the website, if it has any for it (see
 *    remote-config.mjs), so a fix can go out without a store review
 * 2. the way YouTube has it now
 * 3. fallbacks: other ways that should still find it if that stops working
 *
 * Each remembers which way found it. When it's a fallback, that's a sign
 * YouTube has changed something (see YouTubeChanges), noticed before the
 * first way stops working for everyone: the YouTube check reports it too.
 *
 * Lists of things (every header the button goes in, every kind of menu)
 * aren't tried in order: all of their selectors are used.
 */

/**
 * @typedef {string | ((root: ParentNode) => Element | null | undefined)} YTKNWay
 * A selector, or a function that finds it some other way
 */

/** @type {Record<string, YTKNWay[]>} Things found the first way that works */
export const WAYS = {
  /** The watch page (kept in the page, hidden, after leaving one) */
  watchPage: [
    'ytd-watch-flexy',
    'ytd-watch-grid',
    root => root.querySelector('#movie_player')?.closest('ytd-page-manager > *'),
  ],
  /** YouTube's player on the watch page: the element the Player pins to the screen */
  watchPlayer: [
    'ytd-watch-flexy ytd-player#ytd-player',
    root => YouTubeDom.watchPage(root)?.querySelector('ytd-player'),
    root => YouTubeDom.watchPage(root)?.querySelector('#movie_player')?.parentElement,
  ],
  /** The player inside that (or anywhere) */
  moviePlayer: [
    '#movie_player',
    '.html5-video-player',
  ],
  /** Its video (YouTube reuses the one element for every video, and adverts) */
  mainVideo: [
    'video.html5-main-video',
    'video',
  ],
  /** The video's title, on its watch page */
  videoTitle: [
    'ytd-watch-metadata h1',
    'ytd-watch-flexy #title h1',
    'ytd-watch-flexy h1',
  ],
  /** YouTube's error in its player ("Something went wrong", "Sign in to confirm your age"…) */
  playerError: [
    '#movie_player .ytp-error',
    '.html5-video-player .ytp-error',
  ],
  /** Its reason, inside that */
  playerErrorReason: [
    '.ytp-error-content-wrap-reason',
  ],
  /**
   * A page in place of the player, for videos that are deleted, private or
   * blocked here, or YouTube's robot check ("Sign in to confirm you're
   * human"): its error screen, when it's showing something and the video
   * hasn't loaded at all (so one left behind can't stop a song that plays)
   */
  unavailablePage: [
    root => {
      const screens = [...root.querySelectorAll('ytd-watch-flexy yt-playability-error-supported-renderers')]
      // (Not measured: the Player's own layout can leave it no room)
      const showing = screens.filter(screen => !screen.closest('[hidden]'))
      const said = showing.filter(screen => screen.textContent.trim())
      // A video that's loaded means the screen's left over from before
      const found = YouTubeDom.mainVideo()?.readyState > 0 ? undefined : said[0]
      missed.unavailablePage = found ? '' : !screens.length ? 'none' : !showing.length ? 'hidden' : !said.length ? 'empty' : 'video loaded'
      return found
    },
    'ytd-watch-flexy[player-unavailable]',
  ],
  /** What that says */
  unavailableMessage: [
    'ytd-watch-flexy yt-playability-error-supported-renderers',
    'yt-playability-error-supported-renderers',
  ],
}

/** @type {Record<string, string[]>} Lists of things: all of them are used */
export const LISTS = {
  /** An advert's on, as YouTube marks it (see YouTubeDom.advertSigns for the others) */
  advertShowing: ['#movie_player.ad-showing', '#movie_player.ad-interrupting'],
  /** The advert's own UI (Skip, its countdown…), which YouTube puts in here */
  advertUi: ['#movie_player .video-ads', '#movie_player .ytp-ad-module', '#movie_player .ytp-ad-player-overlay-layout'],
  /** Where the Karaoke button goes: the buttons on the right of YouTube's header, or YouTube Music's */
  headerEnds: ['ytd-masthead #end', 'ytmusic-nav-bar #right-content'],
  /** The headers those are in */
  headerBars: ['ytd-masthead', 'ytmusic-nav-bar'],
  /** Where YouTube puts its popups */
  popups: ['ytd-popup-container', 'ytmusic-popup-container', 'tp-yt-iron-dropdown', 'yt-sheet-view-model'],
  /** Popups themselves, as opposed to where they're put (see video-menu.mjs) */
  dropdowns: ['tp-yt-iron-dropdown', 'yt-sheet-view-model', 'ytmusic-menu-popup-renderer'],
  /** Card elements more (see video-cards.mjs, which has the ones it knows) */
  cards: [],
  /** Signs on a card that it's live now, besides those video-cards.mjs knows */
  liveMarkers: [],
}

/**
 * YouTube's menus: the popup's list, and the items in it. ytd-menu-popup-renderer
 * (older cards), yt-list-view-model (newer ones), and YouTube Music's.
 * The file can add more: its menuLists and menuItems.
 */
const MENUS = [
  { list: 'ytd-menu-popup-renderer #items', item: 'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer' },
  { list: 'yt-list-view-model', item: 'yt-list-item-view-model' },
  {
    list: 'ytmusic-menu-popup-renderer #items',
    item: [
      'ytmusic-menu-navigation-item-renderer',
      'ytmusic-menu-service-item-renderer',
      'ytmusic-toggle-menu-service-item-renderer',
      'ytmusic-menu-service-item-download-renderer',
    ].join(', '),
  },
]

/** How far a video's length can be from the song's before it may be an advert (s) */
const ADVERT_LENGTH_SLACK = 5

/** @type {Record<string, number>} Which way found each thing last: -1 for the file's, or the built-in one's index */
const found = {}

export const YouTubeDom = {
  /**
   * Finds a thing (see WAYS): the file's selectors first, then each
   * built-in way in turn
   * @param {string} name
   * @param {ParentNode=} root
   * @returns {Element | null}
   */
  find(name, root = document) {
    for (const selector of RemoteConfig.selectors(name)) {
      const element = root.querySelector(selector)
      if (element) return foundBy(name, -1, element)
    }
    const ways = WAYS[name] ?? []
    for (const [index, way] of ways.entries()) {
      const element = typeof way === 'string' ? root.querySelector(way) : way(root)
      if (element) return foundBy(name, index, element)
    }
    return null
  },

  /**
   * A list's selectors (see LISTS), with the file's first, as one selector
   * @param {string} name
   * @returns {string}
   */
  selector(name) {
    return [...RemoteConfig.selectors(name), ...(LISTS[name] ?? [])].join(', ')
  },

  /**
   * Everything a list's selectors match
   * @param {string} name
   * @param {ParentNode=} root
   * @returns {Element[]}
   */
  all(name, root = document) {
    const selector = YouTubeDom.selector(name)
    return selector ? [...root.querySelectorAll(selector)] : []
  },

  /** @param {ParentNode=} root */
  watchPage: (root = document) => YouTubeDom.find('watchPage', root),
  /** @param {ParentNode=} root */
  watchPlayer: (root = document) => YouTubeDom.find('watchPlayer', root),
  /** @param {ParentNode=} root */
  moviePlayer: (root = document) => YouTubeDom.find('moviePlayer', root),

  /**
   * @param {ParentNode=} root The player it's in, or anywhere
   * @returns {HTMLVideoElement | null}
   */
  mainVideo(root = YouTubeDom.moviePlayer() ?? document) {
    const video = YouTubeDom.find('mainVideo', root)
    return video instanceof HTMLVideoElement ? video : null
  },

  /**
   * Which video YouTube's watch page has loaded: not necessarily the one in
   * the address yet, while it's moving to another
   * @returns {string | null}
   */
  loadedVideoId() {
    const page = YouTubeDom.watchPage()
    const attribute = page?.getAttribute('video-id')
    if (attribute) return foundBy('loadedVideoId', 0, attribute)
    // Its player's title links to the video
    const link = YouTubeDom.moviePlayer(page ?? document)?.querySelector('a.ytp-title-link[href*="v="]')
    if (link) {
      const id = new URL(link.getAttribute('href'), location.origin).searchParams.get('v')
      if (id) return foundBy('loadedVideoId', 1, id)
    }
    return null
  },

  /**
   * The title of the video on its watch page, once YouTube's shown it
   * (see Utils.currentVideo)
   * @returns {string | null}
   */
  videoTitle() {
    return YouTubeDom.find('videoTitle')?.textContent.replace(/\s+/g, ' ').trim() || null
  },

  /**
   * What says an advert's on. YouTube marks its player with a class (the
   * Player relied on that alone), and shows the advert's UI. And an advert
   * is rarely within a few seconds of the song's length. When they don't
   * all agree, the Player waits before starting the song (see isAdShowing
   * in player.mjs).
   * @param {{ video?: HTMLVideoElement | null, songLength?: number | null }=} options
   * @returns {{ byClass: boolean, byUi: boolean, byLength: boolean }}
   */
  advertSigns({ video = null, songLength = null } = {}) {
    const byClass = !!document.querySelector(YouTubeDom.selector('advertShowing'))
    const byUi = YouTubeDom.all('advertUi').some(element => [...element.querySelectorAll('*')].some(isDrawn))
    const slack = RemoteConfig.number('advertLengthSlack', ADVERT_LENGTH_SLACK)
    const length = video?.duration
    const byLength = !!songLength && Number.isFinite(length) && length > 0 && Math.abs(length - songLength) > slack
    return { byClass, byUi, byLength }
  },

  /**
   * YouTube's menus that can be open (see video-menu.mjs)
   * @returns {{ list: string, item: string }[]}
   */
  menus() {
    const lists = RemoteConfig.selectors('menuLists')
    const items = RemoteConfig.selectors('menuItems')
    return lists.length && items.length ? [{ list: lists.join(', '), item: items.join(', ') }, ...MENUS] : MENUS
  },

  /**
   * Things only found by a fallback, since this page loaded
   * @returns {string[]}
   */
  fallbacks() {
    return Object.entries(found).filter(([, index]) => index > 0).map(([name]) => name)
  },
}

/** @type {Record<string, string>} Why a thing's first way last missed, where it says (see WAYS) */
const missed = {}

/**
 * Remembers which way found a thing, and notes it when that was a fallback
 * @template T
 * @param {string} name
 * @param {number} index
 * @param {T} result
 * @returns {T}
 */
function foundBy(name, index, result) {
  if (found[name] !== index) {
    found[name] = index
    // (With why the first way missed, where it says)
    if (index > 0) YouTubeChanges.note('fallback', missed[name] ? `${name} (${missed[name]})` : name)
  }
  return result
}

/**
 * @param {Element} element
 * @returns {boolean} Whether it draws something on screen
 */
function isDrawn(element) {
  const box = element.getBoundingClientRect()
  return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility === 'visible'
}
