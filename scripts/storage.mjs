/**
 * @type {chrome.storage.StorageArea}
 */
export const Storage = chrome.storage.sync ?? chrome.storage.local
/**
 * @type {'sync' | 'local'}
 */
export const StorageMethod = Storage === chrome.storage.sync ? 'sync' : 'local'
