/**
 * When everything in the video happens, shared by the soundtrack
 * (music.mjs) and the pictures (video.mjs), so cuts land on the beat and the
 * karaoke lyrics light up with the tune.
 *
 * Times are in bars (4 beats each). At 120 beats a minute a beat is half a
 * second and a bar is 2 seconds.
 */

export const BPM = 120
export const BEAT = 60 / BPM
export const BAR = BEAT * 4

/** The scenes, in bars: [first bar, bar after the last] */
export const SCENES = {
  intro: [0, 4],
  twoScreens: [4, 10],
  search: [10, 16],
  titleCard: [16, 18],
  karaoke: [18, 26],
  features: [26, 32],
  outro: [32, 36],
}

/** How long the video is, in seconds */
/**
 * The video's chapters on YouTube, and the scene each starts with; named in
 * words/<language>.json (youtube.chapters). YouTube needs each to be 10
 * seconds at least, and the first to start at 0:00.
 */
export const CHAPTERS = { start: 'intro', search: 'search', sing: 'titleCard', features: 'features' }

export const LENGTH = SCENES.outro[1] * BAR

/** Seconds, from bars (and beats into the bar) */
export const at = (bar, beat = 0) => bar * BAR + beat * BEAT

/**
 * Each bar's chord, as MIDI notes: the bass note and the chord. C, G, A
 * minor, F, round and round (so the chorus starts on A minor), apart from
 * the build before the chorus and the ending.
 */
const AM = { root: 45, chord: [57, 60, 64] }
const F = { root: 41, chord: [57, 60, 65] }
const C = { root: 48, chord: [55, 60, 64] }
const G = { root: 43, chord: [55, 59, 62] }
const ROUND = [AM, F, C, G]
export function chordAt(bar) {
  if (bar === 16) return C // The fanfare's chord
  if (bar === 17) return G
  if (bar === 32) return C
  if (bar === 33) return G
  if (bar >= 34) return C
  return ROUND[(bar + 2) % 4]
}

/**
 * Semitones the song is moved up by, for the key change in the features
 * scene (as the cursor presses Key +): the same moments as video.mjs
 */
export const KEY_CHANGES = [{ at: at(26, 2), by: 1 }, { at: at(27, 2), by: 2 }, { at: at(28), by: 0 }]
export function keyAt(seconds) {
  let by = 0
  for (const change of KEY_CHANGES) if (seconds >= change.at - 0.001) by = change.by
  return by
}

/**
 * The karaoke song: four lines of two bars each, from the start of the
 * karaoke scene. Each syllable: [words, start, length, note], start and
 * length in eighths of the line (16 to a line), note as MIDI. The words
 * here are English; other languages sing the same tune to their own
 * (song.lyrics in words/<language>.json: the words for each note).
 */
export const SONG = [
  [['Un', 0, 1, 69], ['der ', 1, 1, 72], ['the ', 2, 1, 76], ['dis', 3, 2, 79], ['co ', 5, 1, 76], ['moon', 6, 3, 81], ['light', 9, 4, 76]],
  [['we ', 0, 1, 67], ['sing ', 1, 1, 72], ['un', 2, 1, 76], ['til ', 3, 2, 79], ['the ', 5, 1, 76], ['mor', 6, 3, 79], ['ning', 9, 4, 74]],
  [['Pass ', 0, 1, 72], ['the ', 1, 1, 76], ['mi', 2, 1, 79], ['cro', 3, 2, 81], ['phone ', 5, 1, 79], ['a', 6, 3, 84], ['round', 9, 4, 81]],
  [["It's ", 2, 1, 67], ['ka', 3, 1, 72], ['ra', 4, 1, 74], ['o', 5, 1, 76], ['ke ', 6, 2, 77], ['night!', 8, 8, 79]],
]
/** A line of the song lasts 2 bars */
export const LINE = 2 * BAR
const EIGHTH = BEAT / 2

/**
 * The song's syllables with their times, in seconds
 * @param {number} start When the first line starts
 * @param {number[]=} lines Which lines (all of them if not given)
 * @param {string[][]=} lyrics The words for each note, line by line (English if not given)
 * @returns {{ line: number, text: string, start: number, end: number, note: number }[]}
 */
export function syllables(start, lines = SONG.map((_, i) => i), lyrics) {
  return lines.flatMap((line, i) => SONG[line].map(([english, from, length, note], n) => ({
    line, text: lyrics?.[line]?.[n] ?? english, note,
    start: start + i * LINE + from * EIGHTH,
    end: start + i * LINE + (from + length) * EIGHTH,
  })))
}

/**
 * Where the song's sung in the video, in a language's words
 * @param {string[][]=} lyrics The words for each note, line by line (English if not given)
 */
export const sung = lyrics => ({
  /** The song in the karaoke scene */
  CHORUS: syllables(at(SCENES.karaoke[0]), undefined, lyrics),
  /** Its first two lines, played as a hook on the TV in the two screens scene */
  HOOK: syllables(at(6), [0, 1], lyrics),
  /** And its last, as the outro's send-off */
  SEND_OFF: syllables(at(32), [3], lyrics),
})
export const { CHORUS, HOOK, SEND_OFF } = sung()

/**
 * The search scene's steps (see video.mjs), which the soundtrack clicks and
 * types along to
 */
export const SEARCH = {
  /** The cursor clicks in the search box */
  clickSearch: at(10, 2),
  /** Each letter typed, a sixteenth apart */
  typeFrom: at(10, 3),
  typeEvery: BEAT / 4,
  /** Enter, and the results come in */
  results: at(11, 1),
  /** + on the song, and the window to add it opens */
  clickAdd: at(12),
  /** Picking the singers, one then the other */
  clickSingers: [at(12, 2), at(13)],
  /** Add to queue */
  clickQueue: at(13, 2),
}

/** Every click, for the soundtrack */
export const CLICKS = [
  SEARCH.clickSearch, SEARCH.clickAdd, ...SEARCH.clickSingers, SEARCH.clickQueue,
  ...KEY_CHANGES.slice(0, 2).map(change => change.at),
]
