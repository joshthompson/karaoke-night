import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { History } from './history.mjs'
import { State } from './state.mjs'
import { Storage, StorageMethod } from './storage.mjs'
import { Singers } from './singers.mjs'
import { NightPlaylist } from './night-playlist.mjs'

export const Queue = {
  /**
   * @returns {YTKNQueue} A current queue
   */
  async load() {
    const queueStringStorage = await Storage.get(Config.QUEUE_STORAGE_KEY)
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
   * @param {{ first?: boolean }=} options first: next up (after the song
   *   that's playing, if one is), rather than at the end
   * @return {YTKNQueue} The queue
   */
  async add(item, { first = false } = {}) {
    const queue = await Queue.load()
    const entry = {
      id: Utils.generateID(),
      active: false,
      position: 0,
      name: '',
      ...item,
    }
    if (first) queue.items.splice(queue.items[0]?.active ? 1 : 0, 0, entry)
    else queue.items.push(entry)
    await Queue.save(queue)
    await Queue.updateSingers(item.name)
    // Into tonight's playlist on YouTube, if that's on (it doesn't wait)
    NightPlaylist.add(entry.video)
    return queue
  },

  /**
   * @param {YTKNQueue} queue
   */
  async save(queue) {
    queue.updatedAt = Date.now()
    await Storage.set({
      [Config.QUEUE_STORAGE_KEY]: JSON.stringify(queue),
    })
  },

  /**
   * Is this the last song of the night: the host's marked it as the last,
   * and nothing's been queued after it (see the flag in the Kiosk's queue)
   * @param {YTKNQueue} queue
   * @param {YTKNQueueItem | null | undefined} item
   */
  isLastSong(queue, item) {
    const end = queue.items.at(-1)
    return !!item?.last && end?.id === item.id
  },

  /**
   * Changes a song in the queue, wherever it is now (by its id, as the queue
   * may have moved on since it was picked)
   * @param {string} id
   * @param {Partial<YTKNQueueItem>} changes
   * @returns {Promise<boolean>} Whether it's still in the queue
   */
  async updateItem(id, changes) {
    const queue = await Queue.load()
    const item = queue.items.find(other => other.id === id)
    if (!item) return false
    Object.assign(item, changes)
    await Queue.save(queue)
    await Queue.updateSingers(changes.name)
    return true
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
    await Queue.save({ items: [] })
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
  
  /**
   * Puts a newly queued item's singers on the roster
   * @param {string=} nameString
   */
  async updateSingers(nameString) {
    if (nameString) await Singers.add(nameString)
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
  async moveTo(from, to) {
    const queue = await Queue.load()
    const [item] = queue.items.splice(from, 1)
    if (!item) return
    queue.items.splice(to, 0, item)
    await Queue.save(queue)
  },

  /**
   * Estimated seconds until each item in the queue starts
   * @param {YTKNQueue} queue
   * @param {number=} currentRemaining Seconds left of the song that's playing
   * @returns {number[]}
   */
  waitTimes(queue, currentRemaining) {
    let total = 0
    return queue.items.map((item, i) => {
      const wait = total
      const duration = item.video.duration || Config.DEFAULT_DURATION
      total += i === 0 && currentRemaining !== undefined
        ? currentRemaining
        : duration / (item.speed || 1)
      return wait
    })
  },

  async moveItem(index, shift) {
    const queue = await Queue.load()
    const item = queue.items[index]
    const temp = queue.items[index + shift]
    if (item && temp) {
      queue.items[index + shift] = item
      queue.items[index] = temp
    }
    await Queue.save(queue)
  },

  /**
   * Reorders the songs after the first one so singers take turns, without
   * moving the song that's on now (or up first)
   * @param {YTKNQueueItem[]} items
   * @returns {YTKNQueueItem[]}
   */
  mixedItems(items) {
    const [first, ...rest] = items
    if (!first || rest.length < 2) return items

    const key = item => (item.name || '').trim().toLowerCase()
    /** @type {{ id: string, items: YTKNQueueItem[] }[]} */
    const groups = []
    rest.forEach(item => {
      const group = groups.find(group => group.id === key(item))
      if (group) group.items.push(item)
      else groups.push({ id: key(item), items: [item] })
    })
    // Whoever is singing now shouldn't go straight again
    const firstGroup = groups.findIndex(group => group.id === key(first))
    if (firstGroup === 0 && groups.length > 1) groups.push(groups.shift())

    const mixed = [first]
    while (groups.some(group => group.items.length)) {
      groups.forEach(group => {
        const item = group.items.shift()
        if (item) mixed.push(item)
      })
    }
    return mixed
  },

  /**
   * Would mixing up the singers change the order?
   * @param {YTKNQueueItem[]} items
   * @returns {boolean}
   */
  canMix(items) {
    return Queue.mixedItems(items).some((item, i) => item.id !== items[i].id)
  },

  async redistribute() {
    const queue = await Queue.load()
    await Queue.save({ ...queue, items: Queue.mixedItems(queue.items) })
  },
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === StorageMethod && changes[Config.QUEUE_STORAGE_KEY]) {
    const parse = value => {
      try { return JSON.parse(value) } catch { return {} }
    }
    const newValue = parse(changes[Config.QUEUE_STORAGE_KEY].newValue)
    const oldValue = parse(changes[Config.QUEUE_STORAGE_KEY].oldValue)
    Queue.changeListeners.filter(Boolean).forEach(listener => listener(newValue, oldValue))
  }
});
