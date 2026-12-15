/**
 * The voice that announces each singer on the intro title card. The talking
 * happens in the background script (background.js, with chrome.tts), so it
 * works in a Player window nobody has clicked in yet. chrome.tts plays from
 * the computer's speakers whichever tab asks, so the Kiosk's Test button
 * sounds just like the real thing without the Kiosk itself making a sound.
 *
 * What's said is in the extension's language (see i18n.mjs): numbered lists
 * of lines in messages.json, e.g. voiceNamed1, voiceNamed2… Only voices for
 * that language are offered, unless the computer has none, when all of them
 * are. "Automatic" picks the best one available: one of Google's natural
 * sounding voices if Chrome has them, in the browser's own kind of the
 * language (e.g. British English) if possible.
 */

/**
 * @typedef {Object} YTKNVoice
 * @property {string} name
 * @property {string} lang e.g. "en-GB"
 * @property {boolean} remote Spoken by an online service (Google's voices), not the computer
 */

/** @type {Promise<YTKNVoice[]> | null} */
let voicesPromise = null

import { baseLanguage, formatList, formatNumber, lang, onLanguageChange, tList } from './i18n.mjs'
import { Singers } from './singers.mjs'

export const Voice = {
  /**
   * The voices for the extension's language, best first (see best())
   * @returns {Promise<YTKNVoice[]>}
   */
  list() {
    voicesPromise ??= chrome.runtime.sendMessage({ type: 'ytkn-voices' })
      .then(voices => {
        const all = voices ?? []
        const ours = all.filter(voice => baseLanguage(voice.lang) === baseLanguage(lang))
        return (ours.length ? ours : all).sort(byQuality)
      })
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
    return chrome.runtime.sendMessage({ type: 'ytkn-speak', text, voiceName: voice?.name, lang, volume: state.volume ?? 1 })
      .catch(() => 'error')
  },

  /**
   * What's said before each song: a different line each time, and now and
   * then the song too, when its name is short enough to say. Or something
   * the host remembers about tonight (see HostMemory.fact). A song guests
   * requested that nobody's been picked to sing yet has lines of its own.
   * @param {string=} nameString The singers, e.g. "Sam + Priya"
   * @param {string=} videoTitle e.g. "Queen - Bohemian Rhapsody (Karaoke Version)"
   * @param {YTKNFact | null=} fact
   * @param {{ request?: boolean, last?: boolean }=} options request: it came from song requests (see requests.mjs); last: it's the last song of the night (see Queue.isLastSong)
   */
  announcement(nameString, videoTitle, fact = null, { request = false, last = false } = {}) {
    const line = introLine(nameString, videoTitle, fact, request)
    return last ? `${line} ${pickFresh('voiceLastSong', formatNames(nameString), '')}` : line
  },

  /**
   * What's said when a song's finished and nothing's queued next
   * @param {string=} nameString Who just sang, e.g. "Sam + Priya"
   */
  queueEmpty(nameString) {
    const names = formatNames(nameString)
    const cheer = isEveryone(nameString) ? 'voiceEveryoneCheer' : 'voiceCheer'
    const lines = names && Math.random() < 0.5 ? cheer : 'voiceQueueEmpty'
    return pickFresh(lines, names, '')
  },

  /** Stops anything being said, e.g. when the song's skipped during its intro */
  stop() {
    chrome.runtime.sendMessage({ type: 'ytkn-stop-speaking' }).catch(() => {})
  },

  /**
   * Pauses what's being said, e.g. when the intro's paused. A voice that
   * can't pause is stopped instead: what it was saying ends 'interrupted'.
   * @returns {Promise<'paused' | 'idle' | 'stopped'>}
   */
  pause() {
    return chrome.runtime.sendMessage({ type: 'ytkn-pause-speaking' }).catch(() => 'idle')
  },

  /** Carries on with what was paused */
  resume() {
    chrome.runtime.sendMessage({ type: 'ytkn-resume-speaking' }).catch(() => {})
  },
}

/** How often a singer's announcement names the song too, when it can */
const SONG_CHANCE = 0.4

/** The last line said from each list, so the same one isn't said twice in a row */
const lastSaid = new Map()

// A new language picked in the popup: its own voices and lines
onLanguageChange(() => {
  voicesPromise = null
  lastSaid.clear()
})

/**
 * The line before a song, as Voice.announcement says
 * @param {string=} nameString
 * @param {string=} videoTitle
 * @param {YTKNFact | null} fact
 * @param {boolean} request
 */
function introLine(nameString, videoTitle, fact, request) {
  const names = formatNames(nameString)
  if (fact && names) {
    const line = pickFresh(fact.key, names, fact.other ? formatNames(fact.other) : formatNumber(fact.count ?? 0))
    if (line) return line
  }
  const song = sayableSong(videoTitle)
  // The whole room's singing: lines of its own
  if (isEveryone(nameString)) {
    return pickFresh(song && Math.random() < SONG_CHANCE ? 'voiceEveryoneSong' : 'voiceEveryone', names, song)
  }
  const withSong = song && (!names || Math.random() < SONG_CHANCE)
  // A guest's request, waiting for a singer
  if (!names && request) return pickFresh(withSong ? 'voiceRequestSong' : 'voiceRequest', names, song)
  const lines = names
    ? (withSong ? 'voiceNamedSong' : 'voiceNamed')
    : (withSong ? 'voiceUnnamedSong' : 'voiceUnnamed')
  return pickFresh(lines, names, song)
}

/**
 * A line from one of the lists, with the names and song filled in
 * @param {string} key The list's messages, e.g. voiceNamed for voiceNamed1, voiceNamed2…
 * @param {string} names For $NAME$
 * @param {string} song For $SONG$
 */
function pickFresh(key, names, song) {
  const lines = tList(key, names, song)
  const choices = lines.map((_, i) => i).filter(i => i !== lastSaid.get(key))
  const index = choices[Math.floor(Math.random() * choices.length)] ?? 0
  lastSaid.set(key, index)
  return lines[index] ?? ''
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
 * first. Within those, the browser's own kinds of the language first (e.g.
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
 * Where the voice's kind of the language comes in the browser's preferred
 * languages, then the extension's own (e.g. pt-BR), then American English,
 * as Chrome does.
 * @param {YTKNVoice} voice
 */
function languageRank(voice) {
  const preferred = [...navigator.languages, lang, 'en-US'].map(language => language.toLowerCase())
  const index = preferred.indexOf(voice.lang.toLowerCase().replace('_', '-'))
  return index === -1 ? preferred.length : index
}

/**
 * Is it the whole room singing (Everyone, and nobody else)
 * @param {string=} nameString
 */
function isEveryone(nameString = '') {
  const names = Singers.split(nameString)
  return names.length > 0 && names.every(name => Singers.isEveryone(name))
}

/**
 * "Sam", "Sam and Priya" or "Sam, Priya and Leo", in the extension's language,
 * or '' if nobody was named
 * @param {string=} nameString
 * @returns {string}
 */
function formatNames(nameString = '') {
  if (!Singers.split(nameString).length) return ''
  return formatList(Singers.split(Singers.label(nameString)))
}
