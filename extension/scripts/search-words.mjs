/**
 * The words a search adds to what's typed to find a kind of video (a karaoke
 * version, a lyric video, an instrumental), in the language the song's
 * probably in. That's told by what's typed, not by the extension's language:
 * a German may well look for an English song.
 * - Typed in a script of its own (Hangul, kana, Thai…): a song in that
 *   language, so its word (see SCRIPTS). For karaoke, "karaoke" too:
 *   uploaders there use both (Караоке and Karaoke, see ALSO_ENGLISH).
 * - Typed in Latin letters, with the extension in English, or in a language
 *   with a script of its own (OWN_SCRIPT: Japanese, Russian…): an English
 *   song (or one titled in English), so the English word.
 * - Typed in Latin letters, with the extension in another language written
 *   in them (German, Spanish…, or Hindi, whose songs are mostly typed in
 *   Latin letters): could be either, so both words, unless that language
 *   uses the English one anyway.
 *
 * Both words go in the one search, never two searches: YouTube stops
 * anything that searches too much (see YouTubeCheckError in search.mjs), and
 * this must never get anyone stopped.
 *
 * Typed in Latin letters, karaoke is "karaoke" in every language: uploaders
 * use it nearly everywhere. Nor is a word in another script ever added to
 * Latin letters (कराओके to "tum hi ho").
 *
 * Nothing here needs the browser (the extension's language is passed in), so
 * it can be tried out on its own.
 */

/**
 * The word for each kind of video in each language (by its base language:
 * "pt" for pt-BR and pt-PT), added to what's typed. Missing: the English one.
 * @type {Record<YTKNSearchKind, Record<string, string> | null>}
 */
const WORDS = {
  // (Only typed in their own scripts, see ALSO_KARAOKE)
  karaoke: {
    en: 'karaoke',
    ar: 'كاريوكي',
    hi: 'कराओके',
    ja: 'カラオケ',
    ko: '노래방',
    ru: 'караоке',
    th: 'คาราโอเกะ',
    zh: '卡拉OK',
  },
  lyrics: {
    en: 'lyrics',
    ar: 'كلمات',
    cy: 'geiriau',
    de: 'songtext',
    es: 'letra',
    fr: 'paroles',
    // (Hindi lyric videos are "Lyrical" videos)
    hi: 'lyrical',
    id: 'lirik',
    it: 'testo',
    ja: '歌詞',
    ko: '가사',
    nl: 'songtekst',
    pl: 'tekst',
    pt: 'letra',
    ru: 'текст песни',
    sv: 'text',
    th: 'เนื้อเพลง',
    tr: 'şarkı sözleri',
    vi: 'lời bài hát',
    zh: '歌詞',
  },
  instrumental: {
    en: 'instrumental',
    ar: 'موسيقى بدون صوت',
    cy: 'offerynnol',
    it: 'base musicale',
    ja: 'オフボーカル',
    ko: 'MR',
    nl: 'instrumentaal',
    pl: 'podkład',
    ru: 'минус',
    tr: 'altyapı',
    vi: 'beat',
    zh: '伴奏',
  },
  any: null,
}

/**
 * Words that, typed, already ask for a kind of video, so nothing's added.
 * Only ones that wouldn't be in a song's title: not "beat" (Beat It),
 * "MR" (Mr. Brightside) or "base".
 */
const KARAOKE_SAID = ['karaoke', 'karaoké', 'karaokê', 'カラオケ', '노래방', '卡拉ok', 'ktv', '伴唱', 'คาราโอเกะ', 'كاريوكي', 'караоке', 'कराओके']
const INSTRUMENTAL_SAID = ['instrumental', 'instrumentaal', 'strumentale', 'backing track', 'base musicale', 'off vocal', 'podkład', 'altyapı', 'offerynnol', 'オフボーカル', 'インスト', '伴奏', '반주', 'минусовка']
const LYRICS_SAID = ['lyric', 'songtext', 'songtekst', 'letra', 'paroles', 'testo', 'tekst', 'sözleri', 'lirik', 'geiriau', 'lời bài hát', '歌詞', '歌词', '가사', 'เนื้อเพลง', 'текст песни']

/** @type {Record<YTKNSearchKind, string[]>} */
const SAID = {
  karaoke: [...KARAOKE_SAID, ...INSTRUMENTAL_SAID],
  lyrics: LYRICS_SAID,
  instrumental: [...INSTRUMENTAL_SAID, ...KARAOKE_SAID],
  any: [],
}

/**
 * The language of what's typed, if its script says: the first that matches,
 * so Korean with some Chinese characters is Korean, and Japanese (with kana)
 * isn't taken for Chinese. Chinese characters alone are Chinese (a Japanese
 * title can be all kanji, but the words are much the same: 歌詞, 伴奏).
 * @type {[string, RegExp][]}
 */
const SCRIPTS = [
  ['ko', /\p{Script=Hangul}/u],
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['zh', /\p{Script=Han}/u],
  ['th', /\p{Script=Thai}/u],
  ['ar', /\p{Script=Arabic}/u],
  ['ru', /\p{Script=Cyrillic}/u],
  ['hi', /\p{Script=Devanagari}/u],
]

/**
 * Kinds of video that, typed in a script of its own, are searched for with
 * both that language's word and the English one: uploaders use both
 */
const ALSO_ENGLISH = new Set(['karaoke'])

/**
 * Languages with a script of their own, that their songs are typed in: in
 * Latin letters, a search is for an English song. (Not Hindi, whose songs
 * are mostly typed in Latin letters: "tum hi ho".)
 */
const OWN_SCRIPT = new Set(['ar', 'ja', 'ko', 'ru', 'th', 'zh'])

/**
 * @param {string} language e.g. "pt-BR"
 * @returns {string} e.g. "pt"
 */
function base(language) {
  return language.toLowerCase().split(/[-_]/)[0]
}

/**
 * Is it all in Latin letters (and spaces)?
 * @param {string} word
 */
function isLatin(word) {
  return /^[\p{Script=Latin}\s]+$/u.test(word)
}

/**
 * Does the text have the word in it? A word in Latin letters has to start
 * a word ("lyric" is in "Lyrics", but "text" isn't in "context"); others
 * (even partly in Latin letters, like 卡拉OK) can be anywhere, since their
 * scripts don't put spaces between words.
 * @param {string} text
 * @param {string} word
 */
function hasWord(text, word) {
  const lower = text.toLowerCase()
  if (!isLatin(word)) return lower.includes(word.toLowerCase())
  const at = new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u')
  return at.test(lower)
}

/**
 * Does the text already ask for that kind of video?
 * @param {string} text
 * @param {YTKNSearchKind} kind
 */
export function saysKind(text, kind) {
  return SAID[kind].some(word => hasWord(text, word))
}

/**
 * The language that what's typed is in, if its script says
 * @param {string} text
 * @returns {string | null} e.g. "ko", or null for Latin letters (or none)
 */
export function scriptLanguage(text) {
  return SCRIPTS.find(([, script]) => script.test(text))?.[0] ?? null
}

/**
 * What to search YouTube for, for what's typed and the kind of video asked
 * for: what's typed with a word for that kind added, in the language the
 * song's probably in, or words in both if it could be either
 * @param {string} query What's typed
 * @param {YTKNSearchKind} kind
 * @param {string} language The extension's, e.g. "de" or "pt-BR"
 * @returns {string}
 */
export function searchQuery(query, kind, language) {
  const words = WORDS[kind]
  if (!words || saysKind(query, kind)) return query
  const typed = scriptLanguage(query)
  /** @type {string[]} */
  let added
  if (typed) added = [words[typed] ?? words.en, ...(ALSO_ENGLISH.has(kind) ? [words.en] : [])]
  else {
    const ours = base(language)
    const local = words[ours]
    added = !local || !isLatin(local) || OWN_SCRIPT.has(ours) ? [words.en] : [words.en, local]
  }
  return [query, ...new Set(added)].join(' ')
}

/**
 * What Home's "Popular karaoke" searches for, in each of the extension's
 * languages (by its code as i18n has it, e.g. "pt-BR", or its base language):
 * karaoke hits in that language, as people there would search for them
 * @type {Record<string, string>}
 */
const POPULAR = {
  en: 'karaoke hits',
  ar: 'كاريوكي أغاني عربية',
  cy: 'karaoke cymraeg',
  de: 'karaoke deutsche hits',
  es: 'karaoke éxitos en español',
  fr: 'karaoké chansons françaises',
  hi: 'karaoke hindi songs',
  id: 'karaoke lagu indonesia',
  it: 'karaoke canzoni italiane',
  ja: 'カラオケ 人気曲',
  ko: '노래방 인기곡',
  nl: 'karaoke nederlandstalig',
  pl: 'karaoke polskie przeboje',
  'pt-BR': 'karaokê músicas brasileiras',
  'pt-PT': 'karaoke músicas portuguesas',
  ru: 'караоке хиты',
  sv: 'karaoke svenska låtar',
  th: 'คาราโอเกะ เพลงฮิต',
  tr: 'karaoke türkçe şarkılar',
  vi: 'karaoke nhạc trẻ',
  zh: '卡拉OK 熱門歌曲',
}

/**
 * What Home's "Popular karaoke" searches for, in the extension's language
 * @param {string} language e.g. "de" or "pt-BR"
 * @returns {string}
 */
export function popularQuery(language) {
  return POPULAR[language] ?? POPULAR[base(language)] ?? POPULAR.en
}
