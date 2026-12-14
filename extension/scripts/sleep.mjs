import { History } from './history.mjs'
import { PlayerLink } from './player-link.mjs'
import { State } from './state.mjs'
import { Stats } from './stats.mjs'

/**
 * A session with no song for a long while goes to sleep (state.asleep).
 * While it's asleep, the Kiosk and the Player stop running (see updateLoop
 * in youtube.mjs), so the Player stops publishing its status, which every
 * YouTube tab hears, and the Kiosk stops checking YouTube for song requests.
 * That's all as if no session were on, but the queue, the singers and the
 * Player's window stay as they are.
 *
 * It wakes as soon as someone uses the Kiosk or the Player, or adds a song
 * to the queue (see youtube.mjs), and when either is opened. Turning a
 * session on or off wakes it too (see State.update).
 */

/** How long with no song before a session goes to sleep */
export const SLEEP_AFTER = 2 * 60 * 60 * 1000

/** How often the Kiosk and Player see whether it's time (they run every 100 ms) */
const CHECK_EVERY = 60 * 1000

/** When this tab last saw the Player busy: a song playing, its title card or an advert */
let busyAt = Date.now()
let checkedAt = 0
/** @type {Promise<void> | null} Sleeping or waking, under way: nothing else starts till it's done */
let changing = null

export const Sleep = {
  /**
   * Is it time to sleep
   * @param {YTKNState} state
   * @param {number} lastSong When the last song started, or 0
   * @param {number} busyAt When the Player was last seen busy
   * @param {number=} now
   */
  due(state, lastSong, busyAt, now = Date.now()) {
    if (!state.on || state.asleep) return false
    const lastActive = Math.max(lastSong, busyAt, state.sessionStart ?? 0, state.sessionKeptAt ?? 0, state.awakeSince ?? 0)
    return now - lastActive > SLEEP_AFTER
  },

  /**
   * From the Kiosk's and Player's runs: notes whether the Player's busy, and
   * now and then whether it's time to sleep
   * @param {YTKNState} state
   */
  async check(state) {
    const now = Date.now()
    const status = PlayerLink.live()
    if (status && (status.titleCard || status.ad || (status.itemId && !status.paused))) busyAt = now
    if (!state.on || state.asleep || now - checkedAt < CHECK_EVERY) return
    checkedAt = now
    await once(async () => {
      const lastSong = Stats.goes(await History.load()).at(-1)?.when ?? 0
      if (!Sleep.due(await State.load(), lastSong, busyAt, now)) return
      console.log('YTKN Sleep: no song for a while, so the session sleeps')
      await State.update({ asleep: true })
    })
  },

  /** Wakes the session, if it's asleep (however many times it's asked at once) */
  wake() {
    return once(async () => {
      const state = await State.load()
      if (!state.on || !state.asleep) return
      console.log('YTKN Sleep: waking up')
      await State.update({ asleep: false, awakeSince: Date.now() })
    })
  },

  /** This tab has just opened as the Kiosk or the Player: that counts as the session being used */
  opened() {
    busyAt = Date.now()
    return once(async () => {
      if ((await State.load()).on) await State.update({ asleep: false, awakeSince: Date.now() })
    })
  },
}

/**
 * Runs the task, unless one's running already
 * @param {() => Promise<void>} task
 */
function once(task) {
  changing ??= task().finally(() => { changing = null })
  return changing
}
