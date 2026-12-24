import { Config } from './config.mjs'
import { baseLanguage, lang } from './i18n.mjs'
import { Search } from './search.mjs'
import { State } from './state.mjs'
import { Storage } from './storage.mjs'

/**
 * The playlists in the Kiosk's search panel, to explore and sing from.
 *
 * Everyone starts with DEFAULTS. Any can be removed, and others added (found
 * by searching, picked from the user's own or pasted as a link): from then
 * on the list is the user's own (state.playlists).
 *
 * Two kinds join the top of the list, unless they've been removed
 * (state.hiddenPlaylists): first, one of popular karaoke songs in the
 * language the extension's in (LANGUAGE_PLAYLISTS); then SEASONAL ones, at
 * their time of year.
 *
 * Their titles and pictures come from their YouTube pages, kept for a week
 * (INFO_FOR) so the panel doesn't fetch every page every time.
 */

/** @type {string[]} */
export const DEFAULT_PLAYLISTS = [
  'PL8D4Iby0Bmm-g8xzHZUzNmj25Jf_N-Nnc',
  'PLdZzClTcgSlUnaDOeYrxtOF33CNYc6Iq4',
  'PL8D4Iby0Bmm8wob_KNgW8crCdQ5pxA2Pv',
  'PL8D4Iby0Bmm8jRM7u1CwgpZ8-cYjF5V5r',
]

/**
 * A playlist of popular karaoke songs in each language, shown first for
 * those using the extension in it (keyed by the messages' language, as
 * i18n's lang has it, or by just its base language). None for English, which
 * the defaults are mostly in. If one goes (deleted, or made private), it's
 * left out (see gone).
 * @type {Record<string, string>}
 */
export const LANGUAGE_PLAYLISTS = {
  ar: 'PLGOgoCWGvtff_VaVn4zxuVTAk-MYvusaZ',
  de: 'PLXycFkoHPcHpGzgXQ4Pyn2kg9oZL5Gm_y',
  es: 'PLAciPHROzKC7Ot9Hoh--ZT_68vCSdhXpm',
  fr: 'PLAciPHROzKC7IxuQRJ6ZrWj5P25PyG0jH',
  hi: 'PL1hBdPd2aztnEBiZi8AvIcp1fQQ7K2sHc',
  id: 'PLIpQfV4Lf4pdwSOLvevyC_C3rK83GxTSa',
  it: 'PLAciPHROzKC4-mK-tSMTlFQUjr4UPz0q1',
  ja: 'PLbMd4D9VyUrg-boUcy8qrkEOL_fFsXdLP',
  ko: 'PL0Z8jPXfRxOdp4rP7lcmL-d_qG7iVGkwA',
  nl: 'PLJN8uDz7XVeeFArqeXjquTmUzrM6fLFJI',
  pl: 'PL0D9EA0ABF7F80B91',
  'pt-BR': 'PLfqMCrp1JZC7pUcN6J9UpooUoXFQjA8LI',
  'pt-PT': 'PLHXukuxdkKlUdMquqY6qufZCuc1lQvNTt',
  ru: 'PLEONmyp8GGcWcPDocg0JPYhFSdLOUEJJy',
  cy: 'PLnaP3EKf8UZqqqHhp7yDTkVY3LstpLqVZ',
  sv: 'PLG0Rv2B1oObMlToU9bih19qSyW3sd1yO8',
  th: 'PLy69120f2ngd125j-HNcFA3zlvV23EOH7',
  tr: 'PLiRZlJOfnjngQ3gZhxAqeaywM3BHqHGy3',
  vi: 'PLrmTEOc0uij8CRvf-yKeADPASdKF00qP4',
  'zh-TW': 'PL61cyPguHn_x9Y7TvkZR0jZcXOR_I3_sw',
}

/**
 * Only shown at their time of year: from and to are [month, day], both
 * days included. season is the message for the label on them. languages:
 * another playlist in place of it for those using the extension in a
 * language (keyed as LANGUAGE_PLAYLISTS is).
 * @type {{ id: string, season: string, from: [number, number], to: [number, number], languages?: Record<string, string> }[]}
 */
const SEASONAL = [
  { id: 'PL7ZDdNFR89BVfRTGoexx2E7cGKjzet-5o', season: 'seasonChristmas', from: [12, 1], to: [12, 31] },
  { id: 'PL8D4Iby0Bmm9GuYnOyMmpidjIS9g8xDtC', season: 'seasonHalloween', from: [10, 24], to: [11, 7] },
  {
    id: 'PLPnYnrYl7-6y5eGJpb_8INJC2IBFZbpUp', season: 'seasonValentines', from: [2, 10], to: [2, 18],
    languages: { hi: 'PLiNOWmcC25BnhHEJ8Ejl1UBIvIqExs7DE' },
  },
  // Pride month, all June
  { id: 'PL8D4Iby0Bmm8JKpuXNscifeVJxONw0zEW', season: 'seasonPride', from: [6, 1], to: [6, 30] },
  { id: 'PLBXUDwJU8lxGdMhogpSoWovVUOk_FP4QI', season: 'seasonPride', from: [6, 1], to: [6, 30] },
]

/** How long a playlist's title and picture are kept before they're fetched again */
const INFO_FOR = 7 * 24 * 60 * 60 * 1000
/** After failing to fetch them, how long before trying again */
const RETRY_AFTER = 5 * 60 * 1000
/** A video's plain picture, unsigned: YouTube never gives a playlist's like this, only we did (see loadInfos) */
const SWAPPED_PICTURE = /^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/mqdefault\.jpg$/

/**
 * @typedef {Object} YTKNShownPlaylist
 * @property {string} id
 * @property {string=} season Message for its label, if it's a seasonal one
 */

/** @typedef {import('./search.mjs').YTKNPlaylistInfo & { savedAt: number }} YTKNSavedPlaylistInfo */

/** @type {Record<string, YTKNSavedPlaylistInfo> | null} Loaded from storage the first time it's needed */
let infos = null
/** @type {Map<string, number>} When fetching each one's info last started, so it's not asked for twice at once (or too often after failing) */
const fetching = new Map()
/** @type {Set<() => void>} */
const infoListeners = new Set()
/** @type {Set<string>} Playlists YouTube has no page for (this session), so not to put first */
const gone = new Set()

/** How many playlists' last opened times to keep */
const OPENED_KEPT = 100

export const Playlists = {
  /**
   * The playlists to show now: the most recently opened first, then the
   * rest in order: the language's, seasonal ones, and the list's own
   * @param {YTKNState} state
   * @param {Date=} today
   * @param {string=} language As i18n's lang has it
   * @returns {YTKNShownPlaylist[]}
   */
  shown(state, today = new Date(), language = lang) {
    const own = state.playlists ?? DEFAULT_PLAYLISTS
    const hidden = new Set(state.hiddenPlaylists ?? [])
    const joins = id => !hidden.has(id) && !own.includes(id) && !gone.has(id)
    const languageId = LANGUAGE_PLAYLISTS[language] ?? LANGUAGE_PLAYLISTS[baseLanguage(language)]
    const first = languageId && joins(languageId) ? [{ id: languageId }] : []
    const seasonal = SEASONAL
      .filter(playlist => inSeason(playlist, today))
      .map(({ id, season, languages }) => ({ id: languages?.[language] ?? languages?.[baseLanguage(language)] ?? id, season }))
      .filter(playlist => joins(playlist.id))
    const opened = state.playlistsOpened ?? {}
    // (Sorting's stable, so those never opened keep their order)
    return [...first, ...seasonal, ...own.map(id => ({ id }))].sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0))
  },

  /**
   * Remembers when a playlist was opened, to put it first. Only the most
   * recent ones are kept.
   * @param {string} id
   */
  async opened(id) {
    const state = await State.load()
    const opened = Object.entries({ ...state.playlistsOpened, [id]: Date.now() })
      .sort((a, b) => b[1] - a[1])
      .slice(0, OPENED_KEPT)
    await State.update({ playlistsOpened: Object.fromEntries(opened) })
  },

  /**
   * @param {YTKNState} state
   * @param {string} id
   */
  isShown(state, id) {
    return Playlists.shown(state).some(playlist => playlist.id === id)
  },

  /**
   * Adds one to the end of the list (the user's from now on)
   * @param {import('./search.mjs').YTKNPlaylistInfo} info
   */
  async add(info) {
    const state = await State.load()
    const own = (state.playlists ?? DEFAULT_PLAYLISTS).filter(id => id !== info.id)
    await Playlists.remember(info)
    await State.update({
      playlists: [...own, info.id],
      hiddenPlaylists: (state.hiddenPlaylists ?? []).filter(id => id !== info.id),
    })
  },

  /**
   * Takes one off the list. A seasonal one stays away in its seasons to come.
   * @param {string} id
   */
  /**
   * Has the user removed any of the playlists that come with the extension
   * (the language's and seasonal ones included)
   * @param {YTKNState} state
   */
  removedDefaults(state) {
    const own = state.playlists ?? DEFAULT_PLAYLISTS
    return DEFAULT_PLAYLISTS.some(id => !own.includes(id)) || !!state.hiddenPlaylists?.length
  },

  /**
   * Brings back the playlists that come with the extension, first, as they
   * started; and the language's and seasonal ones. Ones the user added stay,
   * after them.
   */
  async restoreDefaults() {
    const state = await State.load()
    const own = state.playlists ?? DEFAULT_PLAYLISTS
    await State.update({
      playlists: [...DEFAULT_PLAYLISTS, ...own.filter(id => !DEFAULT_PLAYLISTS.includes(id))],
      hiddenPlaylists: [],
    })
  },

  async remove(id) {
    const state = await State.load()
    const own = state.playlists ?? DEFAULT_PLAYLISTS
    const changes = { playlists: own.filter(other => other !== id) }
    // (One that joins the list, rather than being in it, would come back)
    const seasonal = SEASONAL.some(playlist => playlist.id === id || Object.values(playlist.languages ?? {}).includes(id))
    if (seasonal || Object.values(LANGUAGE_PLAYLISTS).includes(id)) {
      changes.hiddenPlaylists = [...new Set([...(state.hiddenPlaylists ?? []), id])]
    }
    await State.update(changes)
  },

  /**
   * A playlist's title and picture, if they're known. If they're not (or
   * they're old), they're fetched, and the listeners hear when they come.
   * @param {string} id
   * @returns {import('./search.mjs').YTKNPlaylistInfo | null}
   */
  info(id) {
    const saved = infos?.[id] ?? null
    if (!infos) loadInfos()
    else if (!saved || Date.now() - saved.savedAt > INFO_FOR) fetchInfo(id)
    return saved
  },

  /**
   * Fetches a playlist's title and picture again, now: its picture didn't
   * load. YouTube signs its address for a day or so, and the page has a
   * new one
   * @param {string} id
   */
  refresh(id) {
    fetchInfo(id)
  },

  /**
   * A playlist's page (see Search.playlist), fetched in turn with the others
   * (see fetchingInTurn)
   * @param {string} id
   * @returns {ReturnType<typeof Search.playlist>}
   */
  page(id) {
    const turn = fetchingInTurn.then(() => Search.playlist(id))
    fetchingInTurn = turn.catch(() => {})
    return turn
  },

  /**
   * Keeps a playlist's title and picture, e.g. from a search
   * @param {import('./search.mjs').YTKNPlaylistInfo} info
   */
  async remember(info) {
    if (!infos) await loadInfos()
    // A search result may know its channel when its page doesn't say
    infos[info.id] = { ...infos[info.id], ...withoutBlanks(info), savedAt: Date.now() }
    await Storage.set({ [Config.PLAYLIST_INFO_STORAGE_KEY]: infos })
  },

  /**
   * @param {() => void} listener Hears when playlists' titles and pictures come in
   * @returns {() => void} Stops listening
   */
  onInfo(listener) {
    infoListeners.add(listener)
    return () => infoListeners.delete(listener)
  },
}

/**
 * @param {{ from: number[], to: number[] }} playlist
 * @param {Date} date
 */
function inSeason({ from, to }, date) {
  const day = (date.getMonth() + 1) * 100 + date.getDate()
  const start = from[0] * 100 + from[1]
  const end = to[0] * 100 + to[1]
  // (A season can run over the new year)
  return start <= end ? day >= start && day <= end : day >= start || day <= end
}

/** @type {Promise<void> | null} */
let loading = null

function loadInfos() {
  loading ??= Storage.get(Config.PLAYLIST_INFO_STORAGE_KEY).then(storage => {
    infos = storage?.[Config.PLAYLIST_INFO_STORAGE_KEY] ?? {}
    // Kept while a playlist's picture was swapped for its first song's
    // (10 December 2026): fetched again, when next shown, for its own
    for (const info of Object.values(infos)) {
      if (SWAPPED_PICTURE.test(info.image ?? '')) info.savedAt = 0
    }
    infoListeners.forEach(listener => listener())
  })
  return loading
}

/**
 * Fetching playlists' pages one after another, never side by side: the
 * Kiosk can want several at once, and too much at once gets YouTube asking
 * whether it's a person (see YouTubeCheckError in search.mjs)
 * @type {Promise<unknown>}
 */
let fetchingInTurn = Promise.resolve()

/**
 * @param {string} id
 */
async function fetchInfo(id) {
  if (Date.now() - (fetching.get(id) ?? 0) < RETRY_AFTER) return
  fetching.set(id, Date.now())
  try {
    const found = await Playlists.page(id)
    if (!found) {
      gone.add(id)
      infoListeners.forEach(listener => listener())
      return
    }
    await Playlists.remember(found.info)
    fetching.delete(id)
    infoListeners.forEach(listener => listener())
  } catch (error) {
    console.log('YTKN Playlist info', id, error)
  }
}

/**
 * @template T
 * @param {T} object
 * @returns {Partial<T>} Without its empty values
 */
function withoutBlanks(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''))
}
