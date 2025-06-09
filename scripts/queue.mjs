import { Config } from './config.mjs'

export const Queue = {
  /**
   * @returns {YTKNQueue} A current queue
   */
  async load() {
    const queueStringStorage = await chrome.storage.local.get()
    const queueString = queueStringStorage?.[Config.STORAGE_KEY]
    try {
      return JSON.parse(queueString)
    } catch {
      return {
        items: [],
      }
    }
  },

  /**
   * @param {YTKNQueueItem} item
   */
  async add(item) {
    const queue = await Queue.load()
    queue.items.push(item)
    Queue.save(queue)
  },

  /**
   * @param {YTKNQueue} queue
   */
  async save(queue) {
    console.log('Saved', queue)
    chrome.storage.local.set({
      [Config.STORAGE_KEY]: JSON.stringify(queue),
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
      [Config.STORAGE_KEY]: undefined,
    })
  },

  async start() {
    const queue = await Queue.load()
    const id = queue.items[0]?.video.id ?? 'frpfRwGv6KU'
    window.location.href = `https://www.youtube.com/watch?v=${id}#${Config.PLAYER_HASH}`
  },

  /**
   * @param {number} index
   */
  async setActive(index) {
    const queue = await Queue.load()
    queue.items[index].active = true
    await Queue.save(queue)
  },

  changeListeners: [],
  addChangeListener(listener) {
    Queue.changeListeners.push(listener)
  },
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes[Config.STORAGE_KEY]) {
    const newValue = JSON.parse(changes[Config.STORAGE_KEY].newValue)
    Queue.changeListeners.forEach(listener => listener(newValue))
  }
});
