import { Config } from './config.mjs'
import { Storage, StorageMethod } from './storage.mjs'

/** The state as stored (a JSON string, or null when there's none), or undefined until it's first read */
let stored = undefined
/** Counts changes, so a read that's overtaken by one is dropped (see State.load) */
let changes = 0
/** This tab's updates, one after another (see State.update) */
let updating = Promise.resolve()

/**
 * @param {string | null | undefined} value
 * @returns {YTKNState}
 */
function parse(value) {
  try {
    return { ...State.Default, ...JSON.parse(value) }
  } catch {
    return { ...State.Default }
  }
}

export const State = {
  /**
   * @type {YTKNState}
   */
  Default: {
    on: false,
    singers: [],
    titleCards: false,
    cardTheme: 'auto',
    voice: true,
    voiceName: '',
    upNextBanner: true,
    stageAnimals: false,
    volume: 1,
    timeLeft: false,
    theme: 'system',
    avatars: {},
    sungResets: {},
    rememberOffsets: true,
    skipQuietEnds: true,
    autoPlaylist: false,
    requests: true,
    requestsLink: '',
    requestsPlaylist: '',
    requestsMaking: null,
    requestsToDelete: [],
    requestsCodeOnSong: true,
    requestsCodeSize: 1,
    requestsAutoAccept: false,
    playlists: null,
    hiddenPlaylists: [],
    playlistsOpened: {},
    sessionStart: 0,
    sessionKeptAt: 0,
    endWithAwards: true,
    screens: 'two',
    drawerWidth: 0,
    asleep: false,
    awakeSince: 0,
  },

  /**
   * The state, from memory after the first time: the Kiosk and Player ask
   * many times a second. Kept up to date by the listener at the bottom.
   * @return {YTKNState}
   */
  async load() {
    if (stored === undefined) {
      const changesBefore = changes
      const value = await State.read()
      // Unless it changed while being read: the change is newer
      if (stored === undefined && changes === changesBefore) stored = value
    }
    return parse(stored)
  },

  /**
   * The state as stored right now, not from memory: for changing it, so
   * another tab's change a moment ago isn't lost
   * @returns {Promise<string | null>}
   */
  async read() {
    return (await Storage.get(Config.STATE_STORAGE_KEY))?.[Config.STATE_STORAGE_KEY] ?? null
  },

  /**
   * @param {YTKNState} state
   */
  async save(state) {
    const value = JSON.stringify(state)
    // This tab has it straight away, before storage says it's changed
    stored = value
    changes++
    await Storage.set({ [Config.STATE_STORAGE_KEY]: value })
  },

  /**
   * Changes part of the state. A tab's updates take turns, so two at once
   * (leaving one screen, and waking as Karaoke Controls) can't each read
   * the state before the other's saved it, and put back what it changed.
   * @param {Partial<YTKNState>} partialState
   */
  update(partialState) {
    // Turning a session on or off wakes it (see sleep.mjs)
    if ('on' in partialState) partialState = { asleep: false, awakeSince: Date.now(), ...partialState }
    const done = updating.then(async () => State.save({ ...parse(await State.read()), ...partialState }))
    updating = done.catch(() => {})
    return done
  },

  changeListeners: [],
  addChangeListener(listener) {
    return State.changeListeners.push(listener) - 1
  },
  removeChangeListener(index) {
    State.changeListeners[index] = null
  },
}

chrome.storage.onChanged.addListener((changed, namespace) => {
  if (namespace === StorageMethod && changed[Config.STATE_STORAGE_KEY]) {
    const { newValue, oldValue } = changed[Config.STATE_STORAGE_KEY]
    stored = newValue ?? null
    changes++
    const parseOnly = value => {
      try { return JSON.parse(value) } catch { return {} }
    }
    State.changeListeners.filter(Boolean).forEach(listener => listener(parseOnly(newValue), parseOnly(oldValue)))
  }
});

