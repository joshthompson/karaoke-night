import { Config } from './config.mjs'
import { Storage } from './storage.mjs'

export const History = {
  /**
   * @returns {YTKNHistory} The history
   */
  async load() {
    const historyStringStorage = await Storage.get(Config.HISTORY_STORAGE_KEY)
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
    // The same song starting again (the Player was reloaded) is still
    // one go at it
    const last = history.items.at(-1)
    if (last?.item?.id !== undefined && last.item.id === item.item?.id) return
    history.items.push(item)
    await History.save(history)
  },

  /**
   * Merges runs of the same song by the same singer into one entry, keeping
   * the first, with the whole run in `repeats`
   * @param {YTKNHistoryItem[]} items In order (either way)
   * @returns {(YTKNHistoryItem & { repeats: YTKNHistoryItem[] })[]}
   */
  collapse(items) {
    /** @type {(YTKNHistoryItem & { repeats: YTKNHistoryItem[] })[]} */
    const collapsed = []
    for (const entry of items) {
      const previous = collapsed.at(-1)
      const same = previous
        && previous.item?.video?.id === entry.item?.video?.id
        && (previous.item?.name ?? '').toLowerCase() === (entry.item?.name ?? '').toLowerCase()
      if (same) previous.repeats.push(entry)
      else collapsed.push({ ...entry, repeats: [entry] })
    }
    return collapsed
  },

  /**
   * @param {YTKNHistory} history
   */
  async save(history) {
    history.updatedAt = Date.now()
    await Storage.set({
      [Config.HISTORY_STORAGE_KEY]: JSON.stringify(history),
    })
  },

  /**
   * @param {...YTKNHistoryItem} entries
   */
  async remove(...entries) {
    const history = await History.load()
    const matches = (a, b) => a.when === b.when && a.item?.id === b.item?.id
    history.items = history.items.filter(other => !entries.some(entry => matches(entry, other)))
    await History.save(history)
  },

  async clear() {
    await History.save({ items: [] })
  },
}
