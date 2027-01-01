import { Config } from './config.mjs'
import { PixelAnimals } from './pixel-animals.mjs'
import { State } from './state.mjs'
import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

/**
 * The roster of tonight's singers, kept in the state. It's what the "add to
 * queue" modal offers as quick picks, and the host manages it in the Kiosk.
 *
 * Queue items store the singer as a single string, with duets joined by
 * Config.SINGER_LIST_SPLIT ("Jamie + Remi").
 *
 * Each singer on the roster gets a pixel art animal as an avatar, picked so
 * it doesn't look like anyone else's.
 *
 * "Everyone" is always on the roster, first, and can't be renamed or removed.
 * Their avatar is a crowd of the other singers' animals. It's stored in
 * English, and shown in the reader's language (see label).
 *
 * A song with nobody picked to sing it has '' for its singer, shown as
 * "Somebody", with a mystery animal: not Everyone, as nobody's said the
 * whole room's singing it. If a guest asked for the song with song requests,
 * their YouTube name and picture are shown in place of those, as far as
 * they're known (see songLabel and requester).
 */
export const Singers = {
  EVERYONE: 'Everyone',

  /**
   * How a queue item's singers are shown: Everyone in the reader's language,
   * and "Somebody" when nobody was named
   * @param {string=} nameString
   * @returns {string}
   */
  label(nameString = '') {
    const names = Singers.split(nameString)
    if (!names.length) return t('somebody')
    return names.map(name => Singers.isEveryone(name) ? t('everyone') : name).join(Config.SINGER_LIST_SPLIT)
  },

  /**
   * The guest who asked for a song with song requests, while nobody's been
   * picked to sing it (see withRequesters in requests.mjs)
   * @param {YTKNQueueItem} item
   * @returns {YTKNRequester | null}
   */
  requester(item) {
    if (!item.request || Singers.split(item.name).length) return null
    return item.video.requester ?? null
  },

  /**
   * Who a song's shown as being sung by: its singers, or with nobody picked,
   * the guest who asked for it, or if their name isn't known, "Somebody"
   * @param {YTKNQueueItem} item
   * @returns {string}
   */
  songLabel(item) {
    return Singers.requester(item)?.name || Singers.label(item.name)
  },

  /**
   * @param {string=} name
   * @returns {boolean}
   */
  isEveryone(name = '') {
    const lower = name.trim().toLowerCase()
    // Typed in the reader's language counts too
    return lower === Singers.EVERYONE.toLowerCase() || lower === t('everyone').toLowerCase()
  },

  /**
   * @returns {Promise<string[]>} Everyone, then the roster
   */
  async list() {
    const singers = (await State.load()).singers ?? []
    return [Singers.EVERYONE, ...singers.filter(name => !Singers.isEveryone(name))]
  },

  /**
   * Singers on the roster who don't have an animal yet
   * @param {string[]} singers
   * @param {Record<string, number>} avatars
   * @returns {string[]}
   */
  missingAvatars(singers, avatars) {
    return singers.filter(name => !Singers.isEveryone(name) && avatars[name.toLowerCase()] === undefined)
  },

  /**
   * A picture of someone's animal, or for Everyone, a crowd of the roster's,
   * or for nobody (''), a mystery animal
   * @param {string} name
   * @param {Record<string, number>} avatars
   * @param {string[]=} singers The roster, for Everyone's crowd
   * @param {boolean=} headroom Someone's animal a row taller, so the outline
   *   along its top shows (see PixelAnimals.pixels)
   * @returns {string} An image URL
   */
  avatarURL(name, avatars, singers = [], headroom = false) {
    if (!name.trim()) return PixelAnimals.mysteryImageURL()
    if (!Singers.isEveryone(name)) return PixelAnimals.imageURL(Singers.avatarSeed(name, avatars), headroom)
    const seeds = singers.filter(singer => !Singers.isEveryone(singer)).slice(0, 3)
      .map(singer => Singers.avatarSeed(singer, avatars))
    // Make up the numbers with stand-ins
    const standIns = ['Alto', 'Bass', 'Tenor']
    while (seeds.length < 3) seeds.push(PixelAnimals.seedFromName(standIns[seeds.length]))
    return PixelAnimals.crowdImageURL(seeds)
  },

  /**
   * Splits a queue item's singer string into names
   * @param {string=} nameString
   * @returns {string[]}
   */
  split(nameString = '') {
    return nameString.split(Config.SINGER_LIST_SPLIT).map(name => name.trim()).filter(Boolean)
  },

  /**
   * @param {string} name
   * @returns {string}
   */
  normalise(name) {
    return Utils.titleCase(name.trim().replace(/\s+/g, ' '))
  },

  /**
   * Adds any names that aren't on the roster yet
   * @param {string} nameString One name, or several joined with Config.SINGER_LIST_SPLIT
   */
  async add(nameString) {
    const singers = await Singers.list()
    const known = new Set(singers.map(singer => singer.toLowerCase()))
    const added = Singers.split(nameString)
      .map(Singers.normalise)
      .filter(name => !known.has(name.toLowerCase()) && known.add(name.toLowerCase()))
    if (!added.length) return
    const avatars = await Singers.avatars()
    added.forEach(name => {
      avatars[name.toLowerCase()] ??= PixelAnimals.uniqueSeed(singers.map(singer => avatars[singer.toLowerCase()]).filter(Boolean))
    })
    await State.update({ singers: [...singers, ...added], avatars })
  },

  /**
   * Avatar seeds, by lower case name
   * @returns {Promise<Record<string, number>>}
   */
  async avatars() {
    return { ...(await State.load()).avatars }
  },

  /**
   * The seed of someone's pixel animal
   * @param {string} name
   * @param {Record<string, number>} avatars
   * @returns {number}
   */
  avatarSeed(name, avatars) {
    return avatars[name.toLowerCase()] ?? PixelAnimals.seedFromName(name)
  },

  /**
   * Gives anyone on the roster without an avatar one (rosters from before
   * avatars, and the defaults)
   */
  async ensureAvatars() {
    const [singers, avatars] = await Promise.all([Singers.list(), Singers.avatars()])
    const missing = Singers.missingAvatars(singers, avatars)
    if (!missing.length) return
    missing.forEach(name => {
      avatars[name.toLowerCase()] = PixelAnimals.uniqueSeed(Object.values(avatars))
    })
    await State.update({ avatars })
  },

  /**
   * Swaps someone's animal for a new one
   * @param {string} name
   */
  async newAvatar(name) {
    const [singers, avatars] = await Promise.all([Singers.list(), Singers.avatars()])
    const others = singers.filter(singer => singer.toLowerCase() !== name.toLowerCase())
    avatars[name.toLowerCase()] = PixelAnimals.uniqueSeed(others.map(singer => avatars[singer.toLowerCase()]).filter(Boolean))
    await State.update({ avatars })
  },

  /**
   * When each singer's "sung" count was last cleared, by lower case name
   * @returns {Promise<Record<string, number>>}
   */
  async sungResets() {
    return { ...(await State.load()).sungResets }
  },

  /**
   * Starts someone's "sung" count again from 0. Their songs stay in the history.
   * @param {string} name
   */
  async resetSung(name) {
    const sungResets = await Singers.sungResets()
    sungResets[name.toLowerCase()] = Date.now()
    await State.update({ sungResets })
  },

  /**
   * Takes a singer off the roster. Songs they've queued stay queued.
   * @param {string} name
   */
  async remove(name) {
    if (Singers.isEveryone(name)) return
    const singers = await Singers.list()
    await State.update({ singers: singers.filter(singer => singer.toLowerCase() !== name.toLowerCase()) })
  },

  /**
   * Renames a singer on the roster and on their queued songs
   * @param {string} oldName
   * @param {string} newName
   */
  async rename(oldName, newName) {
    newName = Singers.normalise(newName)
    if (!newName || newName === oldName || Singers.isEveryone(oldName)) return
    const lower = oldName.toLowerCase()

    const singers = await Singers.list()
    const renamed = []
    for (const singer of singers) {
      const name = singer.toLowerCase() === lower ? newName : singer
      // Renaming to someone already on the roster merges them
      if (!renamed.some(existing => existing.toLowerCase() === name.toLowerCase())) renamed.push(name)
    }
    // They keep their animal, unless they're merged into someone who has one
    const avatars = await Singers.avatars()
    if (avatars[lower] !== undefined) {
      avatars[newName.toLowerCase()] ??= avatars[lower]
      if (newName.toLowerCase() !== lower) delete avatars[lower]
    }
    // A cleared "sung" count stays cleared
    const sungResets = await Singers.sungResets()
    if (sungResets[lower] !== undefined && newName.toLowerCase() !== lower) {
      sungResets[newName.toLowerCase()] = Math.max(sungResets[newName.toLowerCase()] ?? 0, sungResets[lower])
      delete sungResets[lower]
    }
    await State.update({ singers: renamed, avatars, sungResets })

    // Imported here to avoid a circular import (the queue adds singers too)
    const { Queue } = await import('./queue.mjs')
    const queue = await Queue.load()
    let changed = false
    queue.items.forEach(item => {
      const names = Singers.split(item.name)
      if (!names.some(name => name.toLowerCase() === lower)) return
      item.name = names.map(name => name.toLowerCase() === lower ? newName : name).join(Config.SINGER_LIST_SPLIT)
      changed = true
    })
    if (changed) await Queue.save(queue)
  },

  /**
   * How many songs each singer has queued and has sung, keyed by lower case name
   * @param {YTKNQueue} queue
   * @param {YTKNHistory} history
   * @param {Record<string, number>=} sungResets Only count songs sung after these times
   * @param {number=} sessionStart Only count songs sung since this session started (see session.mjs)
   * @returns {Map<string, { queued: number, sung: number }>}
   */
  stats(queue, history, sungResets = {}, sessionStart = 0) {
    /** @type {Map<string, { queued: number, sung: number }>} */
    const stats = new Map()
    const count = (nameString, key, when = Infinity) => Singers.split(nameString).forEach(name => {
      if (key === 'sung' && (when <= (sungResets[name.toLowerCase()] ?? 0) || when < sessionStart)) return
      const entry = stats.get(name.toLowerCase()) ?? { queued: 0, sung: 0 }
      entry[key] += 1
      stats.set(name.toLowerCase(), entry)
    })
    queue.items.forEach(item => count(item.name, 'queued'))
    // History records a song each time it starts, so count each queue item once
    const seen = new Set()
    history.items.forEach(entry => {
      if (!entry.item || seen.has(entry.item.id)) return
      seen.add(entry.item.id)
      count(entry.item.name, 'sung', entry.when)
    })
    return stats
  },
}

