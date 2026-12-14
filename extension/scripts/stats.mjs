import { Singers } from './singers.mjs'

/** A break this long between songs ends a session */
export const SESSION_GAP = 4 * 60 * 60 * 1000

/**
 * @typedef {Object} YTKNSingerStat
 * @property {string} name As first seen
 * @property {number} songs Songs they sang in (duets count for everyone in them)
 * @property {number} seconds Time on stage
 */

/**
 * @typedef {Object} YTKNSongStat
 * @property {YTKNVideo} video
 * @property {number} count
 * @property {string[]} singers
 */

/**
 * @typedef {Object} YTKNStats
 * @property {YTKNHistoryItem[]} goes Each song sung, oldest first
 * @property {number} songs
 * @property {number} seconds Time sung, for songs whose length is known
 * @property {YTKNSingerStat[]} singers Most songs first
 * @property {YTKNSongStat[]} topSongs Most sung first
 * @property {number} duets Songs with more than one singer named
 * @property {number} group Songs for everyone
 * @property {number} keyChanges Songs sung in another key
 * @property {YTKNHistoryItem | null} highest Sung furthest up in key
 * @property {YTKNHistoryItem | null} lowest Sung furthest down in key
 * @property {YTKNHistoryItem | null} fastest
 * @property {YTKNHistoryItem | null} longest
 * @property {YTKNHistoryItem | null} shortest Of those whose length is known
 * @property {YTKNHistoryItem[]} viewed Songs whose views on YouTube are known (see YTKNVideo.views), fewest first
 * @property {number[]} byHour Songs started in each hour of the day (0 is midnight)
 * @property {number} first When the first song started
 * @property {number} last When the last song started
 */

/**
 * Numbers about the songs sung, worked out from the history.
 * History records each time a song starts, so each queue item counts once.
 */
export const Stats = {
  /**
   * @param {YTKNHistory} history
   * @returns {YTKNHistoryItem[]} Each song sung once, oldest first
   */
  goes(history) {
    const seen = new Set()
    return [...history.items]
      .filter(entry => entry.item?.video && Number.isFinite(entry.when))
      .sort((a, b) => a.when - b.when)
      .filter(entry => !seen.has(entry.item.id) && seen.add(entry.item.id))
  },

  /**
   * @param {YTKNHistoryItem[]} goes Oldest first
   * @param {number=} sessionStart When the session going on now started, if the host said (see session.mjs): a new one starts there too
   * @returns {YTKNHistoryItem[][]} Runs of songs without a long break, oldest first
   */
  sessions(goes, sessionStart = 0) {
    /** @type {YTKNHistoryItem[][]} */
    const sessions = []
    goes.forEach((entry, i) => {
      const started = !!sessionStart && i > 0 && goes[i - 1].when < sessionStart && entry.when >= sessionStart
      if (i === 0 || started || entry.when - goes[i - 1].when > SESSION_GAP) sessions.push([])
      sessions.at(-1).push(entry)
    })
    return sessions
  },

  /**
   * @param {YTKNHistoryItem[]} goes Oldest first
   * @param {number=} now
   * @param {number=} sessionStart When the session started, if the host said (see session.mjs), or 0
   * @returns {YTKNHistoryItem[]} The songs of the session going on now: since it started, or else since the last long break (none if that's now)
   */
  current(goes, now = Date.now(), sessionStart = 0) {
    if (sessionStart) return goes.filter(entry => entry.when >= sessionStart)
    const last = Stats.sessions(goes).at(-1) ?? []
    return last.length && now - last.at(-1).when <= SESSION_GAP ? last : []
  },

  /**
   * @param {YTKNHistoryItem} entry
   * @returns {number} Seconds on stage, allowing for the speed (0 if not known)
   */
  seconds(entry) {
    const duration = entry.item.video.duration
    return Number.isFinite(duration) && duration > 0 ? duration / (entry.item.speed || 1) : 0
  },

  /**
   * @param {YTKNHistoryItem[]} goes Oldest first
   * @returns {YTKNStats}
   */
  summarise(goes) {
    /** @type {Map<string, YTKNSingerStat>} */
    const singers = new Map()
    /** @type {Map<string, YTKNSongStat>} */
    const songs = new Map()
    const byHour = Array(24).fill(0)
    let seconds = 0
    let duets = 0
    let group = 0
    let keyChanges = 0
    let highest = null
    let lowest = null
    let fastest = null
    let longest = null
    let shortest = null

    for (const entry of goes) {
      const { item } = entry
      const length = Stats.seconds(entry)
      seconds += length
      byHour[new Date(entry.when).getHours()] += 1

      const names = Singers.split(item.name)
      if (names.length > 1) duets += 1
      if (names.some(name => Singers.isEveryone(name))) group += 1
      // (A song nobody was picked for counts for nobody: Somebody isn't on the roster)
      for (const name of names) {
        const key = name.toLowerCase()
        const singer = singers.get(key) ?? { name, songs: 0, seconds: 0 }
        singer.songs += 1
        singer.seconds += length
        singers.set(key, singer)
      }

      const song = songs.get(item.video.id) ?? { video: item.video, count: 0, singers: [] }
      song.count += 1
      if (item.name && !song.singers.includes(item.name)) song.singers.push(item.name)
      songs.set(item.video.id, song)

      const pitch = item.pitch ?? 0
      if (pitch) keyChanges += 1
      if (pitch > 0 && pitch > (highest?.item.pitch ?? 0)) highest = entry
      if (pitch < 0 && pitch < (lowest?.item.pitch ?? 0)) lowest = entry
      if ((item.speed ?? 1) > 1 && item.speed > (fastest?.item.speed ?? 1)) fastest = entry
      if (length && length > (longest ? Stats.seconds(longest) : 0)) longest = entry
      if (length && length < (shortest ? Stats.seconds(shortest) : Infinity)) shortest = entry
    }

    return {
      goes,
      songs: goes.length,
      seconds,
      singers: [...singers.values()].sort((a, b) => b.songs - a.songs || b.seconds - a.seconds),
      topSongs: [...songs.values()].sort((a, b) => b.count - a.count),
      duets,
      group,
      keyChanges,
      highest,
      lowest,
      fastest,
      longest,
      shortest,
      viewed: goes.filter(entry => Number.isFinite(entry.item.video.views)).sort((a, b) => a.item.video.views - b.item.video.views),
      byHour,
      first: goes[0]?.when ?? 0,
      last: goes.at(-1)?.when ?? 0,
    }
  },

  /**
   * Songs started in each slice of a session
   * @param {YTKNHistoryItem[]} goes Oldest first
   * @param {number} end When the chart ends (now, if the session's still going)
   * @returns {{ start: number, size: number, counts: number[] }}
   */
  timeline(goes, end) {
    if (!goes.length) return { start: 0, size: 0, counts: [] }
    const span = Math.max(end - goes[0].when, 1)
    // About a dozen bars, in slices of a nice size
    const size = [5, 10, 15, 20, 30, 60, 120].map(minutes => minutes * 60000)
      .find(size => span / size <= 16) ?? 240 * 60000
    const start = Math.floor(goes[0].when / size) * size
    const counts = Array(Math.floor((end - start) / size) + 1).fill(0)
    goes.forEach(entry => counts[Math.floor((entry.when - start) / size)] += 1)
    return { start, size, counts }
  },
}
