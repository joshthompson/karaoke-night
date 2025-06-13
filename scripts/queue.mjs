import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { History } from './history.mjs'

export const Queue = {
  /**
   * @returns {YTKNQueue} A current queue
   */
  async load() {
    const queueStringStorage = await chrome.storage.local.get()
    const queueString = queueStringStorage?.[Config.QUEUE_STORAGE_KEY]
    try {
      return JSON.parse(queueString)
    } catch {
      return {
        items: [],
        updatedAt: Date.now(),
      }
    }
  },

  /**
   * @param {Partial<YTKNQueueItem>} item
   */
  async add(item) {
    const queue = await Queue.load()
    queue.items.push({
      active: false,
      position: 0,
      name: 'Everybody',
      ...item,
    })
    Queue.save(queue)
  },

  /**
   * @param {YTKNQueue} queue
   */
  async save(queue) {
    queue.updatedAt = Date.now()
    chrome.storage.local.set({
      [Config.QUEUE_STORAGE_KEY]: JSON.stringify(queue),
    })
  },

  /**
   * @param {number} index
   */
  async removeItem(index) {
    const queue = await Queue.load()
    queue.items.splice(index, 1)
    await Queue.save(queue)
  },

  async clear() {
    chrome.storage.local.set({
      [Config.QUEUE_STORAGE_KEY]: undefined,
    })
  },

  async start() {
    Queue.play()
  },

  async play() {
    const queue = await Queue.load()
    if (queue.items.length === 0) {
      await Queue.add({
        name: 'Everyone',
        speed: 1,
        video: Config.DEFAULT_VIDEOS[Math.floor(Math.random() * Config.DEFAULT_VIDEOS.length)],
      })
      await Queue.play()
    } else {
      const id = queue.items[0]?.video.id
      const url = `/watch?v=${id}#${Config.PLAYER_HASH}`
      Utils.youtubeNavigate(url)
    }
  },

  /**
   * @param {number} index
   * @param {boolean=} isActive
   */
  async setActive(index, isActive = true) {
    const queue = await Queue.load()
    queue.items[index].active = isActive
    History.add({
      item: queue.items[index],
      when: Date.now(),
    })
    await Queue.save(queue)
  },

  async next() {
    const queue = await Queue.load()
    queue.items.shift()
    Queue.save(queue)
    Queue.play()
  },

  /**
   * An array of callback functions that get called whenever the queue changes.
   * 
  * If they are removed, the index is replaced with null so other indexes are
   * not affected.
   * @type {Array.<YTKNQueueListener | null>}
   */
  changeListeners: [],

  /**
   * @param {YTKNQueueListener} listener 
   * @returns {number} Index of the listener so it can be removed
   */
  addChangeListener(listener) {
    return Queue.changeListeners.push(listener) - 1
  },

  /**
   * @param {number} index
   */
  removeChangeListener(index) {
    Queue.changeListeners[index] = null
  },

  /**
   * @param {number} index
   * @param {number} shift
   */
  async moveItem(index, shift) {
    const queue = await Queue.load()
    const item = queue.items[index]
    const temp = queue.items[index + shift]
    console.log({ index, shift, items, item, temp })
    if (item && temp) {
      queue.items[index + shift] = item
      queue.items[index] = temp
    }
    await Queue.save(queue)
  },
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes[Config.QUEUE_STORAGE_KEY]) {
    const newValue = JSON.parse(changes[Config.QUEUE_STORAGE_KEY].newValue)
    const oldValue = JSON.parse(changes[Config.QUEUE_STORAGE_KEY].oldValue)
    Queue.changeListeners.filter(Boolean).forEach(listener => listener(newValue, oldValue))
  }
});
