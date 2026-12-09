import { Config } from './config.mjs'
import { Storage, StorageMethod } from './storage.mjs'

export const State = {
  /**
   * @type {YTKNState}
   */
  Default: {
    on: false,
    singers: [],
    titleCards: false,
    voice: true,
    voiceName: '',
    upNextBanner: true,
    volume: 1,
    theme: 'system',
    avatars: {},
    sungResets: {},
    rememberOffsets: true,
    autoPlaylist: false,
    playlists: null,
    hiddenPlaylists: [],
    playlistsOpened: {},
  },

  /**
   * @return {YTKNState}
   */
  async load() {
    const storage = await Storage.get()
    try {
      return {
        ...State.Default,
        ...JSON.parse(storage?.[Config.STATE_STORAGE_KEY]),
      }
    } catch {
      return State.Default
    }
  },

  /**
   * @param {YTKNState} state
   */
  async save(state) {
    await Storage.set({
      [Config.STATE_STORAGE_KEY]: JSON.stringify(state),
    })
  },

  /**
   * @param {Partial<YTKNState>} partialState
   */
  async update(partialState) {
    const state = await State.load()
    await State.save({ ...state, ...partialState })
  },

  changeListeners: [],
  addChangeListener(listener) {
    return State.changeListeners.push(listener) - 1
  },
  removeChangeListener(index) {
    State.changeListeners[index] = null
  },
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === StorageMethod && changes[Config.STATE_STORAGE_KEY]) {
    const parse = value => {
      try { return JSON.parse(value) } catch { return {} }
    }
    const newValue = parse(changes[Config.STATE_STORAGE_KEY].newValue)
    const oldValue = parse(changes[Config.STATE_STORAGE_KEY].oldValue)
    State.changeListeners.filter(Boolean).forEach(listener => listener(newValue, oldValue))
  }
});

