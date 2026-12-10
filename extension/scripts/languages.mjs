/**
 * The languages the popup's language menu offers, besides Automatic (the
 * browser's language, as Chrome picks it), each by its own name. Each is a folder of messages:
 * _locales/<code>/, or locales/<code>/ for a language Chrome doesn't support
 * for extensions (see i18n.mjs). tools/check-locales.mjs checks this list
 * matches the folders.
 */
export const LANGUAGE_NAMES = {
  ar: 'العربية',
  cy: 'Cymraeg',
  de: 'Deutsch',
  en_GB: 'English (British)',
  en_US: 'English (US)',
  es: 'Español',
  fr: 'Français',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  nl: 'Nederlands',
  pl: 'Polski',
  pt_BR: 'Português (Brasil)',
  pt_PT: 'Português (Portugal)',
  ru: 'Русский',
  sv: 'Svenska',
  th: 'ไทย',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  zh_TW: '繁體中文',
}

export const LANGUAGES = Object.keys(LANGUAGE_NAMES)

/** Languages Chrome doesn't support for extensions: their messages are in locales/, not _locales/ */
export const EXTRA_LANGUAGES = ['cy']

/** Where the chosen language is kept (chrome.storage.local): a code from LANGUAGES, or '' for Automatic */
export const LANGUAGE_STORAGE_KEY = 'ytkn-language'
