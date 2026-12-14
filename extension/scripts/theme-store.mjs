import { Storage } from './storage.mjs'
import { FILE_TYPES, MOST_BYTES, MOST_FILES, TEXT_TYPES, ThemeError, checkManifest, extensionOf, themePath } from './theme-package.mjs'
import { readZip } from './zip.mjs'

/**
 * The host's own card themes, added as .zip files in the settings (see
 * theme-package.mjs for what's in one). Kept in the extension's storage,
 * which the Kiosk and the Player share: a list of them, and each one's files
 * under a key of its own, so the list loads without their pictures.
 */

/** @type {string} Their IDs start with this, so none can be taken for a built-in one */
export const CUSTOM = 'custom:'

const INDEX = 'ytkn-themes'
/** @param {string} id */
const key = id => `ytkn-theme:${id}`

/**
 * @typedef {Object} YTKNStoredThemeInfo
 * @property {string} id CUSTOM and its id
 * @property {import('./theme-package.mjs').YTKNThemeManifest} manifest
 * @property {number} bytes
 * @property {number} added When
 */

/**
 * @typedef {Object} YTKNStoredTheme
 * @property {import('./theme-package.mjs').YTKNThemeManifest} manifest
 * @property {Record<string, string>} files Text files as their text, the rest as data: URLs
 */

export const ThemeStore = {
  /** @returns {Promise<YTKNStoredThemeInfo[]>} */
  async list() {
    return (await Storage.get(INDEX))[INDEX] ?? []
  },

  /**
   * @param {string} id
   * @returns {Promise<YTKNStoredTheme | null>}
   */
  async get(id) {
    return (await Storage.get(key(id)))[key(id)] ?? null
  },

  /**
   * Adds a theme (or replaces the one with its id)
   * @param {Blob} file A .zip
   * @returns {Promise<YTKNStoredThemeInfo>}
   * @throws {ThemeError}
   */
  async add(file) {
    if (file.size > MOST_BYTES * 1.2) throw new ThemeError('tooBig', 'The zip is too big')
    let zip
    try {
      zip = await readZip(await file.arrayBuffer(), { mostBytes: MOST_BYTES, mostFiles: MOST_FILES })
    } catch (error) {
      if (error?.message === 'tooBig') throw new ThemeError('tooBig', 'Its files are too big')
      throw new ThemeError('notTheme', `Not a zip: ${error?.message ?? error}`)
    }

    // Zipped as a folder: what's in the folder
    if (!zip.has('theme.json')) {
      const tops = new Set([...zip.keys()].map(path => path.split('/')[0]))
      const [top] = tops
      if (tops.size !== 1 || !zip.has(`${top}/theme.json`)) throw new ThemeError('notTheme', 'No theme.json')
      zip = new Map([...zip].map(([path, data]) => [path.slice(top.length + 1), data]))
    }

    const decoder = new TextDecoder()
    /** @type {Record<string, string>} */
    const files = {}
    let bytes = 0
    for (const [name, data] of zip) {
      const path = themePath(name)
      const type = FILE_TYPES[extensionOf(name)]
      // (Anything else in there is left out)
      if (!path || !type) continue
      files[path] = TEXT_TYPES.has(extensionOf(path)) ? decoder.decode(data) : `data:${type};base64,${base64(data)}`
      bytes += data.length
    }

    let json
    try {
      json = JSON.parse(files['theme.json'])
    } catch (error) {
      throw new ThemeError('broken', `theme.json isn't JSON: ${error.message}`)
    }
    const manifest = checkManifest(json, path => path in files)
    const id = CUSTOM + manifest.id
    /** @type {YTKNStoredThemeInfo} */
    const info = { id, manifest, bytes, added: Date.now() }
    const others = (await ThemeStore.list()).filter(theme => theme.id !== id)
    await Storage.set({ [key(id)]: { manifest, files }, [INDEX]: [...others, info] })
    return info
  },

  /** @param {string} id */
  async remove(id) {
    await Storage.set({ [INDEX]: (await ThemeStore.list()).filter(theme => theme.id !== id) })
    await Storage.remove(key(id))
  },

  /**
   * @param {() => void} listener Hears when one's added or removed
   */
  onChange(listener) {
    chrome.storage.onChanged.addListener((changed, area) => {
      if (area === 'local' && changed[INDEX]) listener()
    })
  },
}

/**
 * @param {Uint8Array} data
 * @returns {string}
 */
function base64(data) {
  let text = ''
  for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(text)
}
