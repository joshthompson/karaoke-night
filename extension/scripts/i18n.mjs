/**
 * The extension's text, in the reader's language. Chrome's standard
 * extension localisation: each language's text is in
 * _locales/<language>/messages.json, and Chrome picks the language (Chrome's
 * own, if the extension has it, or else English, the default_locale).
 *
 * The popup's language menu can pick another (see languages.mjs). Chrome's
 * chrome.i18n can't be told to use a different language, so then the
 * messages are read from that language's messages.json here, the way Chrome
 * would: missing messages come from the language without its region (en for
 * en_US), then English, and placeholders are filled in the same way. That's
 * also how languages Chrome doesn't support for extensions work: their
 * messages are in locales/ rather than _locales/ (which Chrome would
 * ignore), so only the menu can pick them.
 *
 * On top of getting messages:
 * - Plurals. A message that depends on a number has one key for each of the
 *   language's plural forms (see Intl.PluralRules), e.g. songCount_one and
 *   songCount_other in English, or _one, _few, _many and _other in Polish.
 * - The language itself, for formatting numbers, dates and lists, and for
 *   the voice: the "locale" message, which each language sets to its code.
 * - Pages (the popup and the setup guide), whose text is filled in from
 *   data-i18n attributes (see translatePage).
 * - Direction: Arabic is written right to left. Our pages take it from the
 *   language, and so must each of our elements on YouTube's page, whose own
 *   direction follows YouTube's language, not ours (see localize).
 * - Changing language while the extension's open: see onLanguageChange.
 *
 * Messages are trusted HTML (some have <strong> and the like). Anything put
 * into one that comes from outside, like a singer's name or a song's title,
 * must be made safe first (Utils.safeText) if it ends up in HTML.
 */

import { EXTRA_LANGUAGES, LANGUAGE_STORAGE_KEY, LANGUAGES } from './languages.mjs'

/**
 * @typedef {Object} YTKNMessage A message, as in messages.json
 * @property {string} message
 * @property {Record<string, { content: string }>=} placeholders
 */

/** The language picked in the popup, or '' for Automatic (Chrome's choice) */
let chosen = ''

/** @type {Map<string, YTKNMessage> | null} The picked language's messages, by lower case key (null for Automatic) */
let bundle = null

/** The language of the messages in use, e.g. "en" or "pt-BR" */
export let lang = 'en'

/**
 * How numbers, dates and times are written: the language picked, or for
 * Automatic, the browser's own kind of the messages' language (e.g. British
 * English, with 24 hour times, for en-GB), or just the messages' language
 */
export let locale = 'en'

let pluralRules = new Intl.PluralRules('en')

/** Languages written right to left */
const RIGHT_TO_LEFT = ['ar', 'fa', 'he', 'ur']

/** The direction the messages' language is written in: "ltr" or "rtl" */
export let dir = 'ltr'

/** @type {Set<() => void>} */
const listeners = new Set()

await useLanguage(await storedLanguage())

// Picked in another tab (the popup): switch here too
try {
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local' || !(LANGUAGE_STORAGE_KEY in changes)) return
    await useLanguage(changes[LANGUAGE_STORAGE_KEY].newValue ?? '')
    listeners.forEach(listener => listener())
  })
} catch {
  // The extension's been reloaded under this page
}

/**
 * A message
 * @param {string} key Its name in messages.json
 * @param {...(string | number)} substitutions For its placeholders, in order
 * @returns {string}
 */
export function t(key, ...substitutions) {
  return message(key, substitutions.map(String)) || key
}

/**
 * A message that depends on a number, e.g. "1 song" or "3 songs". The number
 * is its first placeholder, written the language's way.
 * @param {string} key Its name in messages.json, without _one, _other etc.
 * @param {number} count
 * @param {...(string | number)} substitutions For its other placeholders
 * @returns {string}
 */
export function tn(key, count, ...substitutions) {
  const values = [formatNumber(count), ...substitutions].map(String)
  return message(`${key}_${pluralRules.select(count)}`, values)
    || message(`${key}_other`, values)
    || key
}

/**
 * Every message in a numbered list, e.g. voiceNamed1, voiceNamed2… up to the
 * first that's missing. A language can have as many as it likes.
 * @param {string} key
 * @param {...(string | number)} substitutions For their placeholders, in order
 * @returns {string[]}
 */
export function tList(key, ...substitutions) {
  const messages = []
  for (let i = 1; ; i++) {
    const text = message(`${key}${i}`, substitutions.map(String))
    if (!text) return messages
    messages.push(text)
  }
}

/** @returns {string} The language picked in the popup (see languages.mjs), or '' for Automatic */
export function chosenLanguage() {
  return chosen
}

/**
 * Picks a language for the whole extension: every open page switches to it
 * (see onLanguageChange)
 * @param {string} code From LANGUAGES, or '' for Automatic
 */
export async function setLanguage(code) {
  await chrome.storage.local.set({ [LANGUAGE_STORAGE_KEY]: LANGUAGES.includes(code) ? code : '' })
}

/**
 * Calls back once a language picked in the popup is in use, for anything
 * that's already showing text to show it again
 * @param {() => void} callback
 */
export function onLanguageChange(callback) {
  listeners.add(callback)
}

/**
 * Stops calling back (see onLanguageChange)
 * @param {() => void} callback
 */
export function offLanguageChange(callback) {
  listeners.delete(callback)
}

/**
 * Gives one of our elements on YouTube's page our language and its
 * direction, now and whenever it changes. YouTube's page has its own, from
 * YouTube's language, which isn't necessarily ours. Use it on each of our
 * elements that's directly in YouTube's: the Kiosk, a dialog, a tooltip…
 * @template {HTMLElement} T
 * @param {T} element
 * @returns {T}
 */
export function localize(element) {
  element.lang = lang
  element.dir = dir
  element.setAttribute('ytkn-localized', '')
  return element
}

/**
 * @param {number} number
 * @param {Intl.NumberFormatOptions=} options
 */
export function formatNumber(number, options) {
  return new Intl.NumberFormat(locale, options).format(number)
}

/**
 * A date the language's way, e.g. "9 Dec 2026"
 * @param {Date} date
 */
export function formatDate(date) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
}

/**
 * "Sam", "Sam and Priya" or "Sam, Priya and Leo", the language's way
 * @param {string[]} items
 */
export function formatList(items) {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(items)
}

/**
 * A length of time in minutes and hours, e.g. "42 min" or "1 hr 12 min"
 * @param {number} seconds
 * @param {'short' | 'narrow'=} style narrow for tight spaces, e.g. "1h 12m"
 */
export function formatDuration(seconds, style = 'short') {
  const minutes = Math.round(seconds / 60)
  const unit = (value, name) => formatNumber(value, { style: 'unit', unit: name, unitDisplay: style })
  if (minutes < 60) return unit(minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${unit(hours, 'hour')} ${unit(minutes % 60, 'minute')}` : unit(hours, 'hour')
}

/**
 * How long ago something was, e.g. "3 hours ago", "yesterday" or "2 weeks ago"
 * @param {number} milliseconds How long ago
 */
export function formatAgo(milliseconds) {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const minutes = Math.round(milliseconds / 60000)
  const hours = Math.round(minutes / 60)
  const days = Math.round(hours / 24)
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (hours < 24) return relative.format(-hours, 'hour')
  if (days < 7) return relative.format(-days, 'day')
  if (days < 30) return relative.format(-Math.round(days / 7), 'week')
  if (days < 365) return relative.format(-Math.round(days / 30), 'month')
  return relative.format(-Math.round(days / 365), 'year')
}

/**
 * @param {string} language e.g. "en-GB" or "pt_BR"
 * @returns {string} e.g. "en" or "pt"
 */
export function baseLanguage(language = '') {
  return language.toLowerCase().split(/[-_]/)[0]
}

/**
 * Fills in a page's text from its data-i18n attributes:
 * - data-i18n="key": the element's text
 * - data-i18n-html="key": the element's HTML, for messages with markup
 * - data-i18n-title, -placeholder, -alt, -aria-label="key": that attribute
 * @param {ParentNode=} root
 */
export function translatePage(root = document) {
  if (root === document) Object.assign(document.documentElement, { lang, dir })
  root.querySelectorAll('[data-i18n]').forEach(element => element.textContent = t(element.dataset.i18n))
  root.querySelectorAll('[data-i18n-html]').forEach(element => element.innerHTML = t(element.dataset.i18nHtml))
  for (const attribute of ['title', 'placeholder', 'alt', 'aria-label']) {
    const data = `data-i18n-${attribute}`
    root.querySelectorAll(`[${data}]`).forEach(element => element.setAttribute(attribute, t(element.getAttribute(data))))
  }
}

/* Loading a language */

/** @returns {Promise<string>} The language picked in the popup, or '' */
async function storedLanguage() {
  try {
    const code = (await chrome.storage.local.get(LANGUAGE_STORAGE_KEY))[LANGUAGE_STORAGE_KEY]
    return LANGUAGES.includes(code) ? code : ''
  } catch {
    return ''
  }
}

/**
 * Switches to a language, or to Automatic
 * @param {string} code From LANGUAGES, or ''
 */
async function useLanguage(code) {
  chosen = LANGUAGES.includes(code) ? code : ''
  bundle = chosen ? await loadMessages(chosen) : null
  // Couldn't read its messages: Chrome's choice it is
  if (bundle && !bundle.size) {
    chosen = ''
    bundle = null
  }
  lang = (message('locale', []) || 'en').replace('_', '-')
  locale = chosen.includes('_')
    ? lang
    : navigator.languages.find(language => baseLanguage(language) === baseLanguage(lang)) ?? lang
  pluralRules = new Intl.PluralRules(locale)
  dir = RIGHT_TO_LEFT.includes(baseLanguage(lang)) ? 'rtl' : 'ltr'
  // Not in the background's service worker, which has no page
  if (typeof document !== 'undefined') document.querySelectorAll('[ytkn-localized]').forEach(element => localize(/** @type {HTMLElement} */ (element)))
}

/**
 * A language's messages, with what it's missing filled in as Chrome does:
 * from the language without its region (en for en_US), then English
 * @param {string} code
 * @returns {Promise<Map<string, YTKNMessage>>}
 */
async function loadMessages(code) {
  const chain = [...new Set([code, code.split('_')[0], 'en'])]
  const messages = new Map()
  // English first, so each more specific language replaces what it has
  for (const language of chain.reverse()) {
    const folder = EXTRA_LANGUAGES.includes(language) ? 'locales' : '_locales'
    try {
      const response = await fetch(chrome.runtime.getURL(`${folder}/${language}/messages.json`))
      if (!response.ok) continue
      for (const [key, entry] of Object.entries(await response.json())) messages.set(key.toLowerCase(), entry)
    } catch {
      // That language has no folder (e.g. pt for pt_BR)
    }
  }
  return messages
}

/**
 * A message with its placeholders filled in: from the picked language, or
 * Chrome's choice for Automatic
 * @param {string} key
 * @param {string[]} substitutions
 * @returns {string} '' if there's no such message
 */
function message(key, substitutions) {
  if (!bundle) return chrome.i18n.getMessage(key, substitutions)
  const entry = bundle.get(key.toLowerCase())
  return entry ? fill(entry, substitutions) : ''
}

/**
 * What chrome.i18n.getMessage does: $NAME$ becomes its placeholder's content
 * (e.g. "$1"), then $1… become the substitutions, and $$ becomes $
 * @param {YTKNMessage} entry
 * @param {string[]} substitutions
 */
function fill(entry, substitutions) {
  const contents = new Map(Object.entries(entry.placeholders ?? {}).map(([name, value]) => [name.toLowerCase(), value.content ?? '']))
  return entry.message
    .replace(/\$(\w+)\$/g, (match, name) => contents.get(name.toLowerCase()) ?? match)
    .replace(/\$(\$|[1-9])/g, (_, which) => which === '$' ? '$' : substitutions[Number(which) - 1] ?? '')
}
