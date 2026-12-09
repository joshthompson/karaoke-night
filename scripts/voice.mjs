/**
 * The voice that announces each singer on the intro title card. The talking
 * happens in the background script (background.js, with chrome.tts), so it
 * works in a Player window nobody has clicked in yet. chrome.tts plays from
 * the computer's speakers whichever tab asks, so the Kiosk's Test button
 * sounds just like the real thing without the Kiosk itself making a sound.
 *
 * The announcements are in English, so only English voices are offered.
 * "Automatic" picks the best one available: one of Google's natural sounding
 * voices if Chrome has them, in the browser's own kind of English if possible.
 */

/**
 * @typedef {Object} YTKNVoice
 * @property {string} name
 * @property {string} lang e.g. "en-GB"
 * @property {boolean} remote Spoken by an online service (Google's voices), not the computer
 */

/** @type {Promise<YTKNVoice[]> | null} */
let voicesPromise = null

import { Config } from './config.mjs'

export const Voice = {
  /**
   * The English voices, best first (see best())
   * @returns {Promise<YTKNVoice[]>}
   */
  list() {
    voicesPromise ??= chrome.runtime.sendMessage({ type: 'ytkn-voices' })
      .then(voices => (voices ?? []).filter(voice => /^en\b/i.test(voice.lang)).sort(byQuality))
      .catch(() => [])
      .then(voices => {
        // Chrome can still be loading its voices: ask again next time
        if (!voices.length) voicesPromise = null
        return voices
      })
    return voicesPromise
  },

  /**
   * For the Kiosk's list of voices
   * @param {YTKNVoice} voice
   */
  label(voice) {
    // Some names say their language already, e.g. "Eddy (English (United Kingdom))"
    return voice.name.includes('(') ? voice.name : `${voice.name} (${voice.lang})`
  },

  /**
   * The voice "Automatic" uses
   * @param {YTKNVoice[]} voices From list()
   * @returns {YTKNVoice | undefined}
   */
  best(voices) {
    return voices[0]
  },

  /**
   * The voice to speak with: the one chosen in the Kiosk, if Chrome still
   * has it, or else the best one
   * @param {YTKNState} state
   * @returns {Promise<YTKNVoice | undefined>}
   */
  async chosen(state) {
    const voices = await Voice.list()
    return voices.find(voice => voice.name === state.voiceName) ?? Voice.best(voices)
  },

  /**
   * Says something on the Player, after anything already being said
   * @param {string} text
   * @param {YTKNState} state For the chosen voice and the volume
   * @returns {Promise<string>} How it ended: 'end' once it's been said
   */
  async say(text, state) {
    const voice = await Voice.chosen(state)
    return chrome.runtime.sendMessage({ type: 'ytkn-speak', text, voiceName: voice?.name, volume: state.volume ?? 1 })
      .catch(() => 'error')
  },

  /**
   * What's said before each song: a different line each time, and now and
   * then the song too, when its name is short enough to say
   * @param {string=} nameString The singers, e.g. "Sam + Priya"
   * @param {string=} videoTitle e.g. "Queen - Bohemian Rhapsody (Karaoke Version)"
   */
  announcement(nameString, videoTitle) {
    const names = formatNameList(nameString)
    const song = sayableSong(videoTitle)
    const withSong = song && (!names || Math.random() < SONG_CHANCE)
    const lines = names
      ? (withSong ? NAMED_SONG_LINES : NAMED_LINES)
      : (withSong ? UNNAMED_SONG_LINES : UNNAMED_LINES)
    return pickFresh(lines).replace('{name}', names).replace('{song}', song)
  },

  /**
   * What's said when a song's finished and nothing's queued next
   * @param {string=} nameString Who just sang, e.g. "Sam + Priya"
   */
  queueEmpty(nameString) {
    const names = formatNameList(nameString)
    const lines = names && Math.random() < 0.5 ? CHEER_LINES : EMPTY_QUEUE_LINES
    return pickFresh(lines).replace('{name}', names)
  },

  /** Stops anything being said, e.g. when the song's skipped during its intro */
  stop() {
    chrome.runtime.sendMessage({ type: 'ytkn-stop-speaking' }).catch(() => {})
  },
}

/** How often a singer's announcement names the song too, when it can */
const SONG_CHANCE = 0.4

const NAMED_LINES = [
  'Next up, we have {name}!',
  'Please welcome to the stage, {name}!',
  'Give it up for {name}!',
  'Make some noise for {name}!',
  'Put your hands together for {name}!',
  'Grab the mic, {name}. It\'s your turn!',
  'The stage is yours, {name}!',
  'Coming up to the mic, it\'s {name}!',
  'Everybody, cheer for {name}!',
  'Let\'s hear it for {name}!',
  'Ladies and gentlemen, {name}!',
  'Lights up for {name}!',
  'Get loud for {name}!',
  'And now, the moment you\'ve all been waiting for. {name}!',
  'Showtime, {name}!',
  'Our next superstar, {name}!',
  'Step right up, {name}!',
  'Warm up those vocal cords, {name}. You\'re on!',
]

const NAMED_SONG_LINES = [
  'Next up, {name}, with {song}!',
  'Here\'s {name}, singing {song}!',
  'Give it up for {name}, performing {song}!',
  'Get ready for {song}, sung by {name}!',
  'It\'s {name}, with {song}!',
  'Coming up, {song}, sung by {name}!',
  'Make some noise for {name}, with {song}!',
  '{name}, the stage is yours for {song}!',
  'Everybody welcome {name}, singing {song}!',
  'Here comes {song}, with {name} on the mic!',
]

// When nobody's name was given
const UNNAMED_LINES = [
  'Who\'s up next? Grab the mic!',
  'Next up, a mystery singer!',
  'Somebody grab the mic. It\'s showtime!',
  'The mic is open. Who\'s brave enough?',
  'Stage is empty! Who wants it?',
  'Next singer, come on up!',
]

const UNNAMED_SONG_LINES = [
  'Next up, {song}! Who\'s singing?',
  'Get ready for {song}! Grab the mic!',
  'It\'s time for {song}!',
  'Here comes {song}! Who\'s on the mic?',
  'Coming up, {song}! Step right up!',
  'Who\'s taking on {song}?',
]

// When a song's finished and nothing's queued next
const EMPTY_QUEUE_LINES = [
  'That\'s the end of the queue. Who\'s next?',
  'The stage is empty! Add a song to keep the party going.',
  'Who\'s brave enough to go next? Pick a song!',
  'Don\'t be shy. The mic is waiting!',
  'The queue is empty. Time to pick your song!',
  'Who wants the mic next? Add a song!',
  'Nothing is queued. Perfect time for a song you always wanted to sing!',
  'Nothing is queued. Is it finally time to pick that weird song nobody else likes?',
]

// The same, but cheering whoever just sang first
const CHEER_LINES = [
  'Give it up for {name}! Now, who\'s next?',
  'What a performance, {name}! Who\'s up next?',
  'Big round of applause for {name}! The queue is empty, so pick a song!',
  'Nailed it, {name}! Who can follow that?',
  'Fantastic job, {name}! Who wants to follow that?',
]

/** The last line said from each list, so the same one isn't said twice in a row */
const lastSaid = new Map()

/** @param {string[]} lines */
function pickFresh(lines) {
  const choices = lines.filter(line => line !== lastSaid.get(lines))
  const line = choices[Math.floor(Math.random() * choices.length)] ?? lines[0]
  lastSaid.set(lines, line)
  return line
}

// The parts of a video's title that aren't the song or the artist
const TITLE_NOISE = /karaoke|karafun|instrumental|lyric|backing|sing.?along|version|official|video|audio|remaster|\bhd\b|\b4k\b|vocals?|\bcover\b|\bkey\b/i

/**
 * The song from a video's title, short enough to say, or '' if it isn't. A
 * karaoke video's title has its artist too, and which comes first varies,
 * so both are said: "Queen - Bohemian Rhapsody (Karaoke Version)" is
 * "Queen, Bohemian Rhapsody".
 * @param {string=} title
 * @returns {string}
 */
function sayableSong(title = '') {
  const song = title
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】|\{[^}]*\}|#\S+|\p{Extended_Pictographic}/gu, ' ')
    .split(/\s[-–—~•:]\s|[|]/)
    .map(part => part.replace(/\s(feat|ft)\b.*$/i, '').replace(/\s+/g, ' ').trim())
    .filter(part => part && !TITLE_NOISE.test(part))
    .join(', ')
  return song.split(' ').length <= 5 && song.length <= 32 ? song : ''
}

/**
 * Best first: Google's voices (they sound the most natural), then other
 * online voices, then the computer's own, its enhanced or premium versions
 * first. Within those, the browser's own kinds of English first (e.g.
 * British English for en-GB), then by name.
 * @param {YTKNVoice} a
 * @param {YTKNVoice} b
 */
function byQuality(a, b) {
  return quality(b) - quality(a) || languageRank(a) - languageRank(b) || a.name.localeCompare(b.name)
}

/** @param {YTKNVoice} voice */
function quality(voice) {
  if (/^google\b/i.test(voice.name)) return 3
  if (voice.remote) return 2
  return /\b(enhanced|premium)\b/i.test(voice.name) ? 1 : 0
}

/**
 * Where the voice's English comes in the browser's preferred languages. With
 * no English there, American English first, as Chrome does.
 * @param {YTKNVoice} voice
 */
function languageRank(voice) {
  const preferred = [...navigator.languages, 'en-US'].map(language => language.toLowerCase())
  const index = preferred.indexOf(voice.lang.toLowerCase().replace('_', '-'))
  return index === -1 ? preferred.length : index
}

/**
 * "Sam", "Sam and Priya" or "Sam, Priya and Leo"
 * @param {string=} nameString
 * @returns {string}
 */
function formatNameList(nameString = '') {
  const names = nameString.split(Config.SINGER_LIST_SPLIT).filter(Boolean)
  if (names.length <= 2) return names.join(' and ')
  return names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
}
