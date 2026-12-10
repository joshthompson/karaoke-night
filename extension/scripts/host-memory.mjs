import { Singers } from './singers.mjs'
import { Stats } from './stats.mjs'

/**
 * What the host remembers about tonight: now and then, the voice's
 * announcement before a song says something that's happened (see
 * Voice.announcement), rather than just who's up. "Sam's back, for song
 * number 3 tonight!", "Priya sang this one earlier. Over to you, Leo!"
 *
 * At most one thing each time, and not every time, so the plain lines stay
 * in the mix. Each kind of thing has a numbered list of lines in
 * messages.json (voiceFirstEver1, voiceFirstEver2…), said like the others.
 * Teasing, never mean, and never about how well anyone sings.
 */

/**
 * The kinds of thing to say, most worth saying first, each with how likely
 * it is to be said when it's true. The first that's true and comes up wins.
 * - milestone: the night's 10th, 25th, 50th… song
 * - firstEver: a singer's first song with us, ever, after others have sung tonight
 * - sungTonight: someone else sang this song earlier tonight ($OTHER$ is who)
 * - keyUp, keyDown, faster, slower: sung in another key, or at another speed
 * - sungBefore: they've sung this song on an earlier night ($COUNT$ is which time this is)
 * - firstTonight: their first song tonight, after others have sung (they've been before)
 * - backAgain: their second song tonight
 * - songCount: their third song tonight, or more ($COUNT$ is which)
 * - duet: two singers
 *
 * Several singers at once get only the facts about the song (milestone,
 * sungTonight, key and speed) and duet, not what each of them has done. Their
 * lines don't say "is" or "has" after $NAME$, so they work for two names too.
 */
const FACTS = [
  { key: 'voiceMilestone', chance: 1 },
  { key: 'voiceFirstEver', chance: 0.8 },
  { key: 'voiceSungTonight', chance: 0.6 },
  { key: 'voiceKeyUp', chance: 0.5 },
  { key: 'voiceKeyDown', chance: 0.5 },
  { key: 'voiceFaster', chance: 0.5 },
  { key: 'voiceSlower', chance: 0.5 },
  { key: 'voiceSungBefore', chance: 0.5 },
  { key: 'voiceFirstTonight', chance: 0.4 },
  { key: 'voiceBackAgain', chance: 0.35 },
  { key: 'voiceSongCount', chance: 0.35 },
  { key: 'voiceDuet', chance: 0.3 },
]

/** The night's songs worth a cheer of their own: these, and then every 50th */
const MILESTONES = [10, 25, 50]

export const HostMemory = {
  /**
   * Something to say about tonight before this song, or null for a plain
   * announcement
   * @param {YTKNQueueItem} item The song about to start
   * @param {YTKNHistoryItem[]} goes Every song sung, oldest first (see Stats.goes). This one, if it's there yet, is left out.
   * @param {{ sessionStart?: number, now?: number, last?: string | null, random?: () => number }=} options
   *   sessionStart: when tonight started, if the host said (see session.mjs), or else the last long break;
   *   last: the last fact said, so it isn't said twice in a row
   * @returns {YTKNFact | null}
   */
  fact(item, goes, { sessionStart = 0, now = Date.now(), last = null, random = Math.random } = {}) {
    const names = Singers.split(item.name)
    // Lines are about someone: not for the whole room, or nobody in particular
    if (!names.length || names.some(name => Singers.isEveryone(name))) return null

    const before = goes.filter(entry => entry.item.id !== item.id && entry.when <= now)
    const tonight = Stats.current(before, now, sessionStart)
    const earlier = before.filter(entry => !tonight.includes(entry))
    const facts = HostMemory.facts(item, names, tonight, earlier)
    for (const { key, chance } of FACTS) {
      if (key === last || !facts.has(key)) continue
      if (random() < chance) return facts.get(key)
    }
    return null
  },

  /**
   * Everything that's true about this song tonight
   * @param {YTKNQueueItem} item
   * @param {string[]} names Its singers
   * @param {YTKNHistoryItem[]} tonight The songs before it tonight, oldest first
   * @param {YTKNHistoryItem[]} earlier The songs on nights before
   * @returns {Map<string, YTKNFact>} By key
   */
  facts(item, names, tonight, earlier) {
    /** @type {Map<string, YTKNFact>} */
    const facts = new Map()
    const add = (key, extra = {}) => facts.set(key, { key, ...extra })
    const sings = (entry, name) => Singers.split(entry.item.name).some(singer => singer.toLowerCase() === name.toLowerCase())
    const byThem = entry => names.some(name => sings(entry, name))

    const number = tonight.length + 1
    if (MILESTONES.includes(number) || (number > 50 && number % 50 === 0)) add('voiceMilestone', { count: number })

    // Someone else sang it tonight: who sang it last
    const sameSong = tonight.filter(entry => entry.item.video?.id === item.video?.id && !byThem(entry))
    if (sameSong.length) add('voiceSungTonight', { other: sameSong.at(-1).item.name })

    const pitch = item.pitch ?? 0
    if (pitch > 0) add('voiceKeyUp')
    if (pitch < 0) add('voiceKeyDown')
    const speed = Number(item.speed) || 1
    if (speed > 1) add('voiceFaster')
    if (speed < 1) add('voiceSlower')

    if (names.length > 1) {
      if (names.length === 2) add('voiceDuet')
      return facts
    }

    // Just the one singer: what they've done
    const [name] = names
    const theirsTonight = tonight.filter(entry => sings(entry, name)).length
    const theirsBefore = earlier.filter(entry => sings(entry, name))
    const othersTonight = tonight.length > theirsTonight
    if (!theirsTonight && othersTonight) add(theirsBefore.length ? 'voiceFirstTonight' : 'voiceFirstEver')
    if (theirsTonight === 1) add('voiceBackAgain')
    if (theirsTonight >= 2) add('voiceSongCount', { count: theirsTonight + 1 })
    const sungBefore = theirsBefore.filter(entry => entry.item.video?.id === item.video?.id).length
    if (sungBefore) add('voiceSungBefore', { count: sungBefore + 1 })
    return facts
  },
}
