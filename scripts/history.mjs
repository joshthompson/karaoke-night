import { Config } from './config.mjs'
import { Storage } from './storage.mjs'

export const History = {
  /**
   * @returns {YTKNHistory} The history
   */
  async load() {
    const historyStringStorage = await Storage.get()
    const historyString = historyStringStorage?.[Config.HISTORY_STORAGE_KEY]
    try {
      return JSON.parse(historyString)
    } catch {
      return {
        items: [],
        updatedAt: Date.now(),
      }
    }
  },

  /**
   * @param {YTKNHistoryItem} item
   */
  async add(item) {
    const history = await History.load()
    history.items.push(item)
    History.save(history)
  },

  /**
   * @param {YTKNHistory} history
   */
  async save(history) {
    history.updatedAt = Date.now
    Storage.set({
      [Config.HISTORY_STORAGE_KEY]: JSON.stringify(history),
    })
  },

  async clear() {
    Storage.set({
      [Config.HISTORY_STORAGE_KEY]: undefined,
    })
  },
}
