/**
 * The extension's text, in the browser's language. Chrome's standard
 * extension localisation: each language's text is in
 * _locales/<language>/messages.json, and Chrome picks the language (Chrome's
 * own, if the extension has it, or else English, the default_locale).
 *
 * On top of chrome.i18n.getMessage:
 * - Plurals. A message that depends on a number has one key for each of the
 *   language's plural forms (see Intl.PluralRules), e.g. songCount_one and
 *   songCount_other in English, or _one, _few, _many and _other in Polish.
 * - The language itself, for formatting numbers, dates and lists, and for
 *   the voice: the "locale" message, which each language sets to its code.
 * - Pages (the popup and the setup guide), whose text is filled in from
 *   data-i18n attributes (see translatePage).
 *
 * Messages are trusted HTML (some have <strong> and the like). Anything put
 * into one that comes from outside, like a singer's name or a song's title,
 * must be made safe first (Utils.safeText) if it ends up in HTML.
 */

/** The language of the messages in use, e.g. "en" or "pt-BR" */
export const lang = (chrome.i18n.getMessage('locale') || 'en').replace('_', '-')

/**
 * How numbers, dates and times are written: the browser's own kind of the
 * messages' language (e.g. British English, with 24 hour times, for en-GB),
 * or just the messages' language
 */
export const locale = navigator.languages.find(language => baseLanguage(language) === baseLanguage(lang)) ?? lang

const pluralRules = new Intl.PluralRules(locale)

/**
 * A message
 * @param {string} key Its name in messages.json
 * @param {...(string | number)} substitutions For its placeholders, in order
 * @returns {string}
 */
export function t(key, ...substitutions) {
  return chrome.i18n.getMessage(key, substitutions.map(String)) || key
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
  return chrome.i18n.getMessage(`${key}_${pluralRules.select(count)}`, values)
    || chrome.i18n.getMessage(`${key}_other`, values)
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
    const message = chrome.i18n.getMessage(`${key}${i}`, substitutions.map(String))
    if (!message) return messages
    messages.push(message)
  }
}

/**
 * @param {number} number
 * @param {Intl.NumberFormatOptions=} options
 */
export function formatNumber(number, options) {
  return new Intl.NumberFormat(locale, options).format(number)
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
  if (root === document) document.documentElement.lang = lang
  root.querySelectorAll('[data-i18n]').forEach(element => element.textContent = t(element.dataset.i18n))
  root.querySelectorAll('[data-i18n-html]').forEach(element => element.innerHTML = t(element.dataset.i18nHtml))
  for (const attribute of ['title', 'placeholder', 'alt', 'aria-label']) {
    const data = `data-i18n-${attribute}`
    root.querySelectorAll(`[${data}]`).forEach(element => element.setAttribute(attribute, t(element.getAttribute(data))))
  }
}
