/**
 * Card theme packages: what a title card theme is made of, read and checked
 * the same way for the built-in ones (in extension/themes/) and the host's
 * own (uploaded as a .zip: see theme-store.mjs). The guide to making one is
 * the website's, site/themes.html.
 *
 * A theme is files, never code (an extension can't run code it didn't ship
 * with, and the card's on YouTube's page): theme.json, which says what's
 * what; card.html, the card, with parts for the song, the singers and so on
 * that the extension fills in (see card-themes.mjs); theme.css, its look,
 * kept to the card; and its pictures and fonts.
 *
 * Nothing here needs a browser, so it's tested in Node.
 */

/** The version of the format this reads */
export const FORMAT = 1
/** The most a theme's files can come to, unpacked (bytes) */
export const MOST_BYTES = 5 * 1024 * 1024
/** The most files a theme can have */
export const MOST_FILES = 200

/** What each kind of file a theme can have is, by its extension */
export const FILE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
  html: 'text/html', css: 'text/css', json: 'application/json', txt: 'text/plain', md: 'text/markdown',
}

/** Kept as text, not bytes */
export const TEXT_TYPES = new Set(['html', 'css', 'json', 'txt', 'md'])

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const KEY = /^[a-zA-Z][\w-]{0,40}$/
const FAMILY = /^[\w -]{1,40}$/

/**
 * Why a theme can't be used: notTheme (no theme.json), tooBig (too many
 * files, or too many bytes), broken (anything else: the message says what,
 * for whoever made it)
 */
export class ThemeError extends Error {
  /**
   * @param {'notTheme' | 'tooBig' | 'broken'} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/**
 * @typedef {Object} YTKNThemeFont
 * @property {string} family As the theme's CSS names it
 * @property {string} file
 * @property {string=} weight
 * @property {string=} style
 */

/**
 * @typedef {Object} YTKNThemeSeason From and to, as MM-DD, both included (from 12-01 to 12-26: 1 to 26 December)
 * @property {string} from
 * @property {string} to
 */

/**
 * @typedef {Object} YTKNThemeManifest theme.json
 * @property {number} format FORMAT
 * @property {string} id
 * @property {string} name In English
 * @property {Record<string, string>=} names In other languages, by language (de, pt_BR, ...)
 * @property {string} card The card's HTML file
 * @property {string=} style Its CSS file
 * @property {YTKNThemeFont[]} fonts
 * @property {YTKNThemeSeason=} season Only then, and then the default (see CardThemes)
 * @property {Record<string, Record<string, string>>} strings Its own words, by key then language (en at least), for <ytkn-text>
 * @property {{ layers: any[] }=} cover Its playlists' cover (see playlist-cover.mjs)
 */

/**
 * A path within the theme, tidied: relative, no way out of it
 * @param {string} path
 * @returns {string | null} null if it isn't one
 */
export function themePath(path) {
  if (typeof path !== 'string') return null
  const tidy = path.trim().replace(/^\.\//, '')
  if (!tidy || tidy.length > 200 || tidy.startsWith('/') || /^[a-z][\w+.-]*:/i.test(tidy) || tidy.includes('\\')) return null
  if (tidy.split('/').some(part => part === '..' || part === '.' || part === '')) return null
  return tidy
}

/** @param {string} path */
export const extensionOf = path => path.split('.').pop()?.toLowerCase() ?? ''

/**
 * Checks theme.json, and fills in what it can leave out
 * @param {any} json
 * @param {(path: string) => boolean} has Is this file in the theme
 * @returns {YTKNThemeManifest}
 * @throws {ThemeError}
 */
export function checkManifest(json, has) {
  const broken = message => new ThemeError('broken', `theme.json: ${message}`)
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw broken('not an object')
  if (json.format !== FORMAT) throw broken(`format should be ${FORMAT}`)
  if (typeof json.id !== 'string' || !ID.test(json.id)) throw broken('id should be lowercase letters, numbers and dashes (up to 40)')
  if (typeof json.name !== 'string' || !json.name.trim() || json.name.length > 40) throw broken('name should be up to 40 characters')
  const names = {}
  for (const [language, name] of Object.entries(json.names ?? {})) {
    if (typeof name === 'string' && name.trim() && name.length <= 40 && /^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) names[language] = name.trim()
  }

  const file = (value, fallback, what) => {
    const path = themePath(value ?? fallback)
    if (!path || !has(path)) throw broken(`${what} (${value ?? fallback}) isn't in the theme`)
    return path
  }
  const card = file(json.card, 'card.html', 'card')
  if (extensionOf(card) !== 'html') throw broken('card should be an .html file')
  let style
  if (json.style !== undefined || has('theme.css')) {
    style = file(json.style, 'theme.css', 'style')
    if (extensionOf(style) !== 'css') throw broken('style should be a .css file')
  }

  if (json.fonts !== undefined && !Array.isArray(json.fonts)) throw broken('fonts should be a list')
  const fonts = (json.fonts ?? []).map((font, i) => {
    if (!font || typeof font.family !== 'string' || !FAMILY.test(font.family)) throw broken(`fonts[${i}].family should be a name`)
    const path = file(font.file, undefined, `fonts[${i}].file`)
    if (!['woff2', 'woff', 'ttf', 'otf'].includes(extensionOf(path))) throw broken(`fonts[${i}].file should be a font`)
    return {
      family: font.family,
      file: path,
      ...(typeof font.weight === 'string' && /^[\w ]{1,20}$/.test(font.weight) && { weight: font.weight }),
      ...(typeof font.style === 'string' && /^(normal|italic)$/.test(font.style) && { style: font.style }),
    }
  })

  let season
  if (json.season !== undefined) {
    if (!DAY.test(json.season?.from ?? '') || !DAY.test(json.season?.to ?? '')) throw broken('season should be { "from": "MM-DD", "to": "MM-DD" }')
    season = { from: json.season.from, to: json.season.to }
  }

  const strings = {}
  for (const [key, languages] of Object.entries(json.strings ?? {})) {
    if (!KEY.test(key) || typeof languages?.en !== 'string') throw broken(`strings.${key} should have its words in en at least`)
    strings[key] = Object.fromEntries(Object.entries(languages).filter(([, text]) => typeof text === 'string').map(([language, text]) => [language, text.slice(0, 200)]))
  }

  let cover
  if (json.cover !== undefined) {
    if (!Array.isArray(json.cover?.layers)) throw broken('cover should be { "layers": [...] }')
    for (const [i, layer] of json.cover.layers.entries()) {
      if (layer?.image !== undefined) file(layer.image, undefined, `cover.layers[${i}].image`)
    }
    cover = { layers: json.cover.layers }
  }

  return { format: FORMAT, id: json.id, name: json.name.trim(), ...(Object.keys(names).length && { names }), card, ...(style && { style }), fonts, ...(season && { season }), strings, ...(cover && { cover }) }
}

/**
 * Its name, in a language (as in _locales: de, pt_BR...)
 * @param {{ name: string, names?: Record<string, string> }} manifest
 * @param {string} language
 */
export function themeName(manifest, language) {
  return manifest.names?.[language] ?? manifest.names?.[language.split('_')[0]] ?? manifest.name
}

/**
 * Is it this time of year
 * @param {YTKNThemeSeason | undefined} season
 * @param {Date} date
 */
export function inSeason(season, date) {
  if (!season) return true
  const day = (date.getMonth() + 1) * 100 + date.getDate()
  const [from, to] = [season.from, season.to].map(text => Number(text.replace('-', '')))
  return from <= to ? day >= from && day <= to : day >= from || day <= to
}

/* Its CSS */

/** At-rules a theme can't have: they'd reach outside the card, or load things */
const DROPPED = /^@(import|namespace|charset|font-face|property|page|counter-style|font-feature-values|layer\s*[^{]*;)/i

/**
 * Splits CSS into its top-level statements (rules, and at-rules with or
 * without a block)
 * @param {string} css Without comments
 * @returns {string[]}
 */
function statements(css) {
  const found = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < css.length; i++) {
    const char = css[i]
    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '{') depth++
    else if (char === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0) {
        found.push(css.slice(start, i + 1))
        start = i + 1
      }
    } else if (char === ';' && depth === 0) {
      found.push(css.slice(start, i + 1))
      start = i + 1
    }
  }
  if (css.slice(start).trim()) found.push(css.slice(start))
  return found.map(statement => statement.trim()).filter(Boolean)
}

/**
 * Takes out backslashes outside strings: escapes that could spell out a
 * function (u\72l(...)) the checks below wouldn't see
 * @param {string} css
 */
function unescaped(css) {
  let out = ''
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const char = css[i]
    if (quote) {
      out += char
      if (char === '\\' && i + 1 < css.length) out += css[++i]
      else if (char === quote) quote = ''
    } else if (char === '\\') {
      continue
    } else {
      if (char === '"' || char === "'") quote = char
      out += char
    }
  }
  return out
}

/**
 * Pictures it can show: its own files (as the resolver gives them), and
 * pictures written out in full as data: URLs. Anything else is none.
 * @param {string} css
 * @param {(path: string) => string | null} resolve A theme path's URL, or null
 */
export function cssUrls(css, resolve) {
  return unescaped(css)
    .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/gi, (_, double, single, bare) => {
      const target = (double ?? single ?? bare ?? '').trim()
      if (/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(target)) return `url("${target}")`
      const path = themePath(target)
      const url = path && resolve(path)
      return url ? `url("${url}")` : 'none'
    })
    // (Other ways to load things, which theme CSS has no need of)
    .replace(/(?<![\w-])(-webkit-)?(image-set|src|image|element|cross-fade)\s*\(/gi, 'ytkn-blocked(')
    .replace(/@import/gi, '@ytkn-blocked')
}

/**
 * A theme's CSS, made safe to put on the page: only for its card, and only
 * its own pictures. Its rules go inside the card's (CSS nesting: & is the
 * card), its @keyframes are renamed as its own (and its animations with
 * them), and @font-face, @import and the like are left out (fonts are in
 * theme.json).
 * @param {string} css
 * @param {{ scope: string, prefix: string, resolve: (path: string) => string | null }} options
 *   scope: the card's selector; prefix: for its keyframes' names
 * @returns {string}
 */
export function themeCss(css, { scope, prefix, resolve }) {
  const all = statements(cssUrls(css.replace(/\/\*[\s\S]*?\*\//g, ''), resolve))
  const keyframes = []
  const names = new Set()
  const rules = []
  for (const statement of all) {
    const frames = statement.match(/^@(-webkit-)?keyframes\s+([\w-]+)\s*\{/i)
    if (frames) {
      names.add(frames[2])
      keyframes.push(statement.replace(frames[0], `@keyframes ${prefix}${frames[2]} {`))
    } else if (!DROPPED.test(statement)) {
      rules.push(statement)
    }
  }
  const renamed = text => names.size
    ? text.replace(/(animation(?:-name)?\s*:)([^;{}]*)/gi, (_, property, value) =>
      property + value.replace(/[\w-]+/g, word => names.has(word) ? prefix + word : word))
    : text
  return `${scope} {\n${renamed(rules.join('\n'))}\n}\n${keyframes.join('\n')}\n`
}

/**
 * A style="" attribute, made safe the same way (see themeCss)
 * @param {string} style
 * @param {(path: string) => string | null} resolve
 */
export function themeStyle(style, resolve) {
  return cssUrls(style, resolve).replace(/[{}<>]/g, '')
}

/* The song's words, karaoke style */

/**
 * How wide some words are, roughly, in ems: wide characters (Chinese,
 * Japanese, Korean) a whole one each, the rest about 0.6
 * @param {string} text
 */
export const ems = text => [...text].reduce((width, character) => width + (character.codePointAt(0) >= 0x2e80 ? 1 : 0.6), 0)

/**
 * The song's title as a karaoke screen's lines: one, or two if it's too long
 * for one. Each is sung in turn, so they're laid out here, not left to wrap.
 * Two that fit are broken at the space nearest the middle (or in the middle,
 * with no spaces); for longer ones the first line's as full as it'll go, and
 * the second ends in … where it runs out of room (in the CSS).
 * @param {string} title
 * @param {number} width A line's width, in ems
 * @returns {string[]}
 */
export function songLines(title, width) {
  const words = title.trim().replace(/\s+/g, ' ')
  const all = ems(words)
  if (all <= width) return [words]
  // Where it can break: at a space, or with none, anywhere
  const breaks = words.includes(' ')
    ? [...words.matchAll(/ /g)].map(match => match.index)
    : [...Array(words.length).keys()].slice(1)
  const at = all <= width * 2
    // The nearest the middle
    ? breaks.reduce((best, index) =>
      Math.abs(ems(words.slice(0, index)) - all / 2) < Math.abs(ems(words.slice(0, best)) - all / 2) ? index : best)
    // The last that fits (or the first, if none does)
    : breaks.filter(index => ems(words.slice(0, index)) <= width).at(-1) ?? breaks[0]
  return [words.slice(0, at).trim(), words.slice(at).trim()]
}
