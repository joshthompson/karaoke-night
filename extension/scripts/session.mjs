import { History } from './history.mjs'
import { Queue } from './queue.mjs'
import { Requests } from './requests.mjs'
import { State } from './state.mjs'
import { Stats } from './stats.mjs'

/**
 * A karaoke session: a night of songs. The queue, the singers on the roster
 * and their "sung" counts carry over from one to the next unless the host
 * starts a new one. Karaoke Controls offers to, when it's opened after a
 * break (see askAboutSession in kiosk.mjs).
 *
 * Starting one clears the queue and the roster, and counts songs sung (for
 * Mix up singers, and Stats' "This session") from then on
 * (state.sessionStart). The history isn't touched: it still has every song,
 * for "Sing again" and Stats' "All time".
 *
 * Carrying on with the last one marks when it started, if it wasn't marked
 * already, so "This session" goes on counting its songs however long the
 * break (otherwise Stats takes a long break to end one, see SESSION_GAP).
 */

/** After this long with no song played, Karaoke Controls asks whether to start a new session */
export const NEW_SESSION_AFTER = 2 * 60 * 60 * 1000

export const Session = {
  /**
   * Is it time to ask whether to start a new session: a song's been sung
   * before, but none for a while, and the host hasn't been asked since
   * @param {number=} now
   * @returns {Promise<number | null>} When the last song was played, or null if there's no need to ask
   */
  async lastSongIfQuiet(now = Date.now()) {
    const [state, history] = await Promise.all([State.load(), History.load()])
    const lastSong = Stats.goes(history).at(-1)?.when
    if (!lastSong) return null
    const lastAsked = Math.max(lastSong, state.sessionStart ?? 0, state.sessionKeptAt ?? 0)
    return now - lastAsked > NEW_SESSION_AFTER ? lastSong : null
  },

  /** Carries on with the last session */
  async keep() {
    const [state, history] = await Promise.all([State.load(), History.load()])
    // (Where it started, as Stats would tell it, if it wasn't marked)
    const sessionStart = state.sessionStart || Stats.sessions(Stats.goes(history)).at(-1)?.[0]?.when || Date.now()
    await State.update({ sessionStart, sessionKeptAt: Date.now() })
  },

  /** Starts a new session: no queue, no singers, nothing sung yet, and a new song requests playlist */
  async startNew() {
    await Queue.clear()
    const state = await State.load()
    await State.update({ sessionStart: Date.now(), singers: [], sungResets: {}, ...Requests.ended(state) })
  },
}
