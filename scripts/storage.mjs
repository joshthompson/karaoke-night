/**
 * Notes:
 * 
 * For now, always use local as limits are larger.
 * 
 * Perhaps in the future, sync storage can be used just as a temp way to add to
 * a queue that can then be sent to the local storage of the host
 */

/**
 * @type {chrome.storage.StorageArea}
 */
export const Storage = chrome.storage.local

/**
 * @type {'sync' | 'local'}
 */
export const StorageMethod = Storage === chrome.storage.sync ? 'sync' : 'local'
