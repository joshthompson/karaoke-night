/**
 * The application state
 * @typedef {Object} YTKNState
 * @property {boolean} on - Is the karaoke mode active or not
 * @property {Array.<string>} singers - List of singers that can be selected
 */

/**
 * The queue and data about it
 * @typedef {Object} YTKNQueue
 * @property {Array.<YTKNQueueItem>} items - List of items in the queue
 * @property {number} updatedAt - When the list was last updated
 */

/**
 * An item from the queue
 * @typedef {Object} YTKNQueueItem
 * @property {string} id - Unique ID for this item
 * @property {string} name - Name of singer
 * @property {number} speed - Playback speed
 * @property {YTKNVideo} video - YouTube video data
 * @property {boolean} active - Is the item the current active song
 * @property {number} position - The playback position of the song
 */

/**
 * The history
 * @typedef {Object} YTKNHistory
 * @property {Array.<YTKNHistoryItem>} items - List of items in the queue
 * @property {number} updatedAt - When the list was last updated
 */

/**
 * An item from the queue
 * @typedef {Object} YTKNHistoryItem
 * @property {YTKNQueueItem} queueItem - Original queue item
 * @property {number} when - When the item was sang
 */

/**
 * Video data
 * @typedef {Object} YTKNVideo
 * @property {string} id - The YouTube video ID
 * @property {string} title - The title of the video
 * @property {string} url - The YouTube video URL
 * @property {string} image - The YouTube video's image URL
 * @property {number} duration - The duration in seconds
 */

/**
 * @typedef {Object} chrome.storage.StorageArea
 * @property {() => Promise<Object>} get - Get values from storage
 * @property {(value: any) => Promise<void>} set - Set a value to storage
 */

/**
 * The callback for when an item is added
 * @callback YTKNQueueItemCallback
 * @param {YTKNQueueItem} item
 */

/**
 * @callback YTKNQueueListener
 * @param {YTKNQueue} newQueue
 * @param {YTKNQueue} oldQueue
 * @return {void}
 */
