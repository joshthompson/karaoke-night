/**
 * Notes:
 *
 * For now, always use local as limits are larger.
 *
 * Perhaps in the future, sync storage can be used just as a temp way to add to
 * a queue that can then be sent to the local storage of the host
 */

/**
 * @type {'sync' | 'local'}
 */
export const StorageMethod = 'local'

/**
 * When the extension is reloaded or updated, content scripts already running
 * in open tabs are orphaned: `chrome.runtime.id` disappears and every
 * extension API call throws "Extension context invalidated".
 * @returns {boolean}
 */
export function isExtensionAlive() {
  try {
    return !!chrome.runtime?.id
  } catch {
    return false
  }
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
function isInvalidatedError(error) {
  return !isExtensionAlive() || /Extension context invalidated/i.test(String(error?.message ?? error))
}

/**
 * Wrapper around chrome.storage that stays quiet once the extension context is
 * gone, so an orphaned content script doesn't spam uncaught errors before it
 * notices and shuts itself down.
 */
export const Storage = {
  /**
   * @param {string | string[] | null=} keys
   * @returns {Promise<Record<string, any>>}
   */
  async get(keys) {
    if (!isExtensionAlive()) return {}
    try {
      return await chrome.storage[StorageMethod].get(keys)
    } catch (error) {
      if (isInvalidatedError(error)) return {}
      throw error
    }
  },

  /**
   * @param {Record<string, any>} items
   * @returns {Promise<void>}
   */
  async set(items) {
    if (!isExtensionAlive()) return
    try {
      await chrome.storage[StorageMethod].set(items)
    } catch (error) {
      if (isInvalidatedError(error)) return
      throw error
    }
  },

  /**
   * @param {string | string[]} keys
   * @returns {Promise<void>}
   */
  async remove(keys) {
    if (!isExtensionAlive()) return
    try {
      await chrome.storage[StorageMethod].remove(keys)
    } catch (error) {
      if (isInvalidatedError(error)) return
      throw error
    }
  },
}
