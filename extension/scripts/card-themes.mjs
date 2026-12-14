import { PixelAnimals } from './pixel-animals.mjs'
import { Singers } from './singers.mjs'
import { lang, t } from './i18n.mjs'
import { CUSTOM, ThemeStore } from './theme-store.mjs'
import { checkManifest, ems, inSeason, songLines, themeCss, themeName, themePath, themeStyle } from './theme-package.mjs'

/**
 * The looks the intro title card comes in, picked in the settings under
 * Karaoke Host Mode (state.cardTheme):
 *
 * - Automatic (the default): the season's theme while it's that time of year
 *   (Christmas, Halloween), or else the classic card
 * - the classic card, Karaoke Night (its HTML is in title-card.mjs, its look
 *   in youtube.css)
 * - the themes that come with the extension, in extension/themes/
 * - the host's own, added as .zip files (see theme-store.mjs)
 *
 * Every theme but the classic card is a package of files, never code (see
 * theme-package.mjs, and the guide, site/themes.html): its card.html is
 * filled in here (see render), and its CSS put on the page, kept to its card.
 * A theme with a season can only be picked in its season.
 */

/** state.cardTheme for Automatic */
export const AUTOMATIC = 'auto'
/** The classic card's ID */
export const CLASSIC = 'karaoke-night'
/** The themes in extension/themes/, in the order they're listed */
const BUILT_IN = ['christmas', 'halloween', 'blue-screen', 'stage', 'festival']

/** Messages a card can show with <ytkn-text key="...">, besides its own words */
const MESSAGES = ['titleCardPresenting', 'titleCardPerformedBy', 'lastSongOfNight', 'titleCardSingerLabel', 'titleCardSongLabel', 'titleCardVolume']

/** Tags a card can have, and the attributes they can have (see clean) */
const TAGS = new Set(['div', 'span', 'p', 'small', 'strong', 'em', 'b', 'i', 'br', 'img', 'header', 'footer', 'section',
  'ytkn-song', 'ytkn-song-lines', 'ytkn-singers', 'ytkn-text', 'ytkn-letters', 'ytkn-animals', 'ytkn-repeat', 'ytkn-if'])
const ATTRIBUTES = new Set(['class', 'style', 'aria-hidden', 'aria-label', 'alt', 'role',
  'key', 'width', 'at', 'for', 'most', 'kind', 'count', 'last', 'not-last'])

/** Singers' animals for Everyone, with nobody on the roster yet (as on the stage) */
const STAND_INS = ['Alto', 'Bass', 'Tenor']

/**
 * @typedef {Object} YTKNThemeInfo
 * @property {string} id What's kept in the state: CLASSIC, a built-in one's folder, or CUSTOM and its id
 * @property {import('./theme-package.mjs').YTKNThemeManifest=} manifest (not for the classic card)
 * @property {boolean=} custom The host's own
 */

/**
 * A theme, loaded and ready to show
 * @typedef {Object} YTKNLoadedTheme
 * @property {YTKNThemeInfo} info
 * @property {string} template Its card.html, cleaned (see clean)
 * @property {(path: string) => string | null} url A file's URL
 * @property {(path: string) => Promise<Blob>} blob A file
 */

/** @type {YTKNThemeInfo[]} Every theme there is, in every season */
let all = [{ id: CLASSIC }]
/** @type {Promise<void> | null} */
let started = null
/** @type {Map<string, Promise<YTKNLoadedTheme>>} */
const loads = new Map()
/** @type {Map<string, YTKNLoadedTheme>} */
const loaded = new Map()
/** @type {Set<() => void>} */
const listeners = new Set()

export const CardThemes = {
  AUTOMATIC,
  CLASSIC,

  /**
   * Finds every theme: the built-in ones, and the host's own (again whenever
   * one's added or removed). Once is enough.
   * @returns {Promise<void>}
   */
  start() {
    if (!started) {
      started = find()
      ThemeStore.onChange(() => CardThemes.refresh())
    }
    return started
  },

  /**
   * Finds them again, now (a theme's been added or removed)
   * @returns {Promise<void>}
   */
  refresh() {
    started = find().then(() => listeners.forEach(listener => listener()))
    return started
  },

  /**
   * The themes that can be picked now: the built-in ones with a season only
   * in it (the host's own always, so a Halloween one can be tried out in
   * December)
   * @param {Date=} date
   * @returns {YTKNThemeInfo[]}
   */
  list(date = new Date()) {
    return all.filter(theme => theme.custom || inSeason(theme.manifest?.season, date))
  },

  /**
   * The theme to show for a choice: Automatic's is the season's (the built-in
   * ones first), or the classic card. One that's gone (or a built-in one out
   * of season) is Automatic's.
   * @param {string=} id state.cardTheme
   * @param {Date=} date
   * @returns {YTKNThemeInfo}
   */
  resolve(id, date = new Date()) {
    return CardThemes.list(date).find(theme => theme.id === id && id !== AUTOMATIC)
      ?? CardThemes.seasonal(date)
      ?? all[0]
  },

  /**
   * Automatic's theme, at this time of year, if there is one
   * @param {Date=} date
   * @returns {YTKNThemeInfo | undefined}
   */
  seasonal(date = new Date()) {
    return all.find(theme => theme.manifest?.season && inSeason(theme.manifest.season, date))
  },

  /**
   * @param {YTKNThemeInfo} theme
   * @returns {string} In the language in use
   */
  name(theme) {
    return theme.manifest ? themeName(theme.manifest, lang.replace('-', '_')) : 'Karaoke Night'
  },

  /**
   * Gets the state's theme ready to show: its card, CSS and fonts
   * @param {YTKNState=} state
   * @returns {Promise<void>}
   */
  async prepare(state) {
    await CardThemes.start()
    const theme = CardThemes.resolve(state?.cardTheme)
    if (theme.manifest) await CardThemes.load(theme.id).catch(error => console.log('YTKN Card theme: couldn\'t load', theme.id, error))
  },

  /**
   * A theme, loaded (once): its card, its CSS on the page, its fonts
   * @param {string} id
   * @returns {Promise<YTKNLoadedTheme>}
   */
  load(id) {
    let loading = loads.get(id)
    if (!loading) {
      loading = loadTheme(id)
      loads.set(id, loading)
      loading.then(theme => loaded.set(id, theme), () => loads.delete(id))
    }
    return loading
  },

  /**
   * The card, in the state's theme, if it's ready (see prepare)
   * @param {YTKNQueueItem} item
   * @param {YTKNState=} state
   * @returns {string | null} HTML, or null for the classic card (or one not ready)
   */
  html(item, state) {
    const theme = loaded.get(CardThemes.resolve(state?.cardTheme).id)
    return theme ? render(theme, item, state) : null
  },

  /**
   * @param {() => void} listener Hears when themes are added or removed
   * @returns {() => void} Stops listening
   */
  onChange(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

/* Finding and loading them */

/** @param {string} id A built-in one's */
const builtInUrl = id => chrome.runtime.getURL(`themes/${id}/`)

async function find() {
  const builtIn = await Promise.all(BUILT_IN.map(async id => {
    try {
      const json = await (await fetch(builtInUrl(id) + 'theme.json')).json()
      return { id, manifest: checkManifest(json, () => true) }
    } catch (error) {
      console.log('YTKN Card theme: couldn\'t read', id, error)
      return null
    }
  }))
  const custom = (await ThemeStore.list()).map(theme => ({ id: theme.id, manifest: theme.manifest, custom: true }))
  all = [{ id: CLASSIC }, ...builtIn.filter(Boolean), ...custom]
  // (A theme added again, changed, is loaded again)
  for (const id of [...loads.keys()]) {
    if (id.startsWith(CUSTOM)) {
      loads.delete(id)
      loaded.delete(id)
    }
  }
}

/**
 * @param {string} id
 * @returns {Promise<YTKNLoadedTheme>}
 */
async function loadTheme(id) {
  await CardThemes.start()
  const info = all.find(theme => theme.id === id)
  if (!info?.manifest) throw new Error(`No theme ${id}`)
  const { manifest } = info

  /** @type {(path: string) => string | null} */
  let url
  /** @type {(path: string) => Promise<string>} */
  let text
  if (info.custom) {
    const stored = await ThemeStore.get(id)
    if (!stored) throw new Error(`No files for ${id}`)
    url = path => stored.files[path]?.startsWith('data:') ? stored.files[path] : null
    text = async path => stored.files[path] ?? ''
  } else {
    const base = builtInUrl(id)
    url = path => base + path
    text = async path => (await fetch(base + path)).text()
  }
  const file = path => {
    const tidy = themePath(path)
    return tidy ? url(tidy) : null
  }
  const blob = async path => {
    const at = file(path)
    if (!at) throw new Error(`No ${path}`)
    if (at.startsWith('data:')) return dataBlob(at)
    return (await fetch(at)).blob()
  }

  const [card, css] = await Promise.all([text(manifest.card), manifest.style ? text(manifest.style) : ''])
  await Promise.all(manifest.fonts.map(async font => {
    const face = new FontFace(font.family, await (await blob(font.file)).arrayBuffer(), {
      ...(font.weight && { weight: font.weight }),
      ...(font.style && { style: font.style }),
    })
    document.fonts.add(await face.load())
  }))

  const style = document.createElement('style')
  style.setAttribute('ytkn-card-theme', id)
  style.textContent = themeCss(css, {
    scope: `.ytkn-title-card.ytkn-theme-card[ytkn-theme="${CSS.escape(id)}"]`,
    prefix: `ytkn-t-${id.replace(/[^a-z0-9-]/gi, '-')}-`,
    resolve: file,
  })
  document.querySelector(`style[ytkn-card-theme="${CSS.escape(id)}"]`)?.remove()
  ;(document.head ?? document.documentElement).append(style)

  return { info, template: clean(card, file), url: file, blob }
}

/**
 * A data: URL's file
 * @param {string} url
 * @returns {Blob}
 */
function dataBlob(url) {
  const [head, data] = url.split(',')
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
  return new Blob([bytes], { type: head.slice(5).split(';')[0] })
}

/**
 * A theme's card.html, with only what a card can have: the tags and
 * attributes above, its own pictures, nothing that runs or loads anything
 * else
 * @param {string} html
 * @param {(path: string) => string | null} file
 * @returns {string}
 */
function clean(html, file) {
  const template = document.createElement('template')
  template.innerHTML = html
  const walk = (/** @type {ParentNode} */ parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) continue
      if (node.nodeType !== Node.ELEMENT_NODE || !TAGS.has(/** @type {Element} */ (node).localName)) {
        node.remove()
        continue
      }
      const element = /** @type {Element} */ (node)
      for (const { name, value } of [...element.attributes]) {
        if (name === 'src' && element.localName === 'img') {
          const at = file(value)
          if (at) element.setAttribute('src', at)
          else element.remove()
        } else if (name === 'style') {
          element.setAttribute('style', themeStyle(value, file))
        } else if (!ATTRIBUTES.has(name)) {
          element.removeAttribute(name)
        }
      }
      if (element.localName === 'img' && !element.hasAttribute('src')) element.remove()
      walk(element)
    }
  }
  walk(template.content)
  return template.innerHTML
}

/* Showing one */

/**
 * The singers' animals: theirs, or for Everyone, a few of the roster's (a
 * different few each song, the same for the same song, so the Kiosk's
 * preview matches the Player), or for nobody, a mystery one
 * @param {YTKNQueueItem} item
 * @param {YTKNState | undefined} state
 * @param {number} most
 * @returns {number[]} Their seeds
 */
function singersAnimals(item, state, most) {
  const avatars = state?.avatars ?? {}
  const names = Singers.split(item.name)
  if (!names.length) return [PixelAnimals.seedFromName('Somebody')]
  if (!names.some(name => Singers.isEveryone(name))) {
    return names.slice(0, most).map(name => Singers.avatarSeed(name, avatars))
  }
  const roster = (state?.singers ?? []).filter(name => !Singers.isEveryone(name))
  const crowd = roster.length ? roster : STAND_INS
  const start = PixelAnimals.seedFromName(item.id) % crowd.length
  return [...crowd.slice(start), ...crowd.slice(0, start)].slice(0, most)
    .map(name => Singers.avatarSeed(name, avatars))
}

/**
 * @param {Element} element
 * @param {string} name
 * @param {number} fallback
 * @param {number} most
 */
const number = (element, name, fallback, most) => {
  const value = Number(element.getAttribute(name))
  return Number.isFinite(value) && element.hasAttribute(name) ? Math.min(Math.max(value, 0), most) : fallback
}

/**
 * A theme's card for a song, its parts filled in:
 *
 * - <ytkn-if last> / <ytkn-if not-last>: only for the last song of the night, or not
 * - <ytkn-repeat count="24">: what's in it, again and again, each with --ytkn-i (0, 1, 2...)
 * - <ytkn-song>: the song's title
 * - <ytkn-song-lines width="15" at="0.6" for="2.6">: the title as karaoke
 *   lines (.ytkn-line), each sung in turn (.ytkn-sung colours in over it,
 *   from at seconds, taking for seconds in all, a .ytkn-ball bouncing along)
 * - <ytkn-singers>: who's singing
 * - <ytkn-text key="...">: words in the language in use: the theme's own
 *   strings, or one of MESSAGES, or intro (Presenting, or for the last
 *   song, Last song of the night)
 * - <ytkn-letters>: its words, or key's, a letter at a time (.ytkn-word >
 *   span, each with --ytkn-i), to animate in turn
 * - <ytkn-animals most="4" kind="standing|avatar">: the singers' animals
 *   (.ytkn-animal > img, each with --ytkn-i)
 *
 * The card has --ytkn-animals (how many), and ytkn-last on the last song.
 * @param {YTKNLoadedTheme} theme
 * @param {YTKNQueueItem} item
 * @param {YTKNState=} state
 * @returns {string} HTML
 */
function render(theme, item, state) {
  const template = document.createElement('template')
  template.innerHTML = theme.template
  const root = template.content
  const doc = template.content.ownerDocument
  const each = (selector, change) => [...root.querySelectorAll(selector)].reverse().forEach(change)
  const words = key => {
    const own = theme.info.manifest?.strings[key]
    if (own) return own[lang.replace('-', '_')] ?? own[lang.split('-')[0]] ?? own.en
    if (key === 'intro') return item.last ? t('lastSongOfNight') : t('titleCardPresenting')
    return MESSAGES.includes(key) ? t(key) : ''
  }

  each('ytkn-if', element => {
    const show = element.hasAttribute('last') ? !!item.last : element.hasAttribute('not-last') ? !item.last : true
    if (show) element.replaceWith(...element.childNodes)
    else element.remove()
  })
  each('ytkn-repeat', element => {
    const count = number(element, 'count', 1, 100)
    const copies = []
    for (let i = 0; i < count; i++) {
      for (const child of element.childNodes) {
        const copy = /** @type {HTMLElement} */ (child.cloneNode(true))
        if (copy.nodeType === Node.ELEMENT_NODE) {
          copy.style.setProperty('--ytkn-i', String(i))
          copy.style.setProperty('--ytkn-n', String(count))
        }
        copies.push(copy)
      }
    }
    element.replaceWith(...copies)
  })
  each('ytkn-letters', element => {
    const text = element.hasAttribute('key') ? words(element.getAttribute('key')) : element.textContent ?? ''
    let index = 0
    const out = text.trim().split(/\s+/).flatMap((word, w) => {
      const span = doc.createElement('span')
      span.className = 'ytkn-word'
      for (const letter of word) {
        const one = doc.createElement('span')
        one.textContent = letter
        one.style.setProperty('--ytkn-i', String(index++))
        span.append(one)
      }
      return w ? [doc.createTextNode(' '), span] : [span]
    })
    element.replaceWith(...out)
  })
  each('ytkn-song-lines', element => {
    const lines = songLines(item.video.title, number(element, 'width', 15, 200))
    const at = number(element, 'at', 0.6, 30)
    const total = number(element, 'for', 2.6, 30)
    const length = lines.reduce((sum, line) => sum + ems(line), 0)
    let start = at
    element.replaceWith(...lines.map((line, i) => {
      const div = doc.createElement('div')
      div.className = 'ytkn-line'
      const time = total * ems(line) / length
      div.style.cssText = `--ytkn-line: ${i}; --ytkn-sing-at: ${start.toFixed(2)}s; --ytkn-sing-for: ${time.toFixed(2)}s`
      start += time
      const ball = doc.createElement('span')
      ball.className = 'ytkn-ball'
      const plain = doc.createElement('div')
      plain.textContent = line
      const sung = doc.createElement('div')
      sung.className = 'ytkn-sung'
      sung.setAttribute('aria-hidden', 'true')
      sung.textContent = line
      div.append(ball, plain, sung)
      return div
    }))
  })
  let animals = 0
  each('ytkn-animals', element => {
    const seeds = singersAnimals(item, state, number(element, 'most', 4, 8) || 1)
    const avatar = element.getAttribute('kind') === 'avatar'
    animals = Math.max(animals, seeds.length)
    element.replaceWith(...seeds.map((seed, i) => {
      const span = doc.createElement('span')
      span.className = 'ytkn-animal'
      span.style.setProperty('--ytkn-i', String(i))
      const img = doc.createElement('img')
      img.alt = ''
      img.src = avatar ? PixelAnimals.imageURL(seed, true) : PixelAnimals.standingImageURL(seed)
      span.append(img)
      return span
    }))
  })
  each('ytkn-text', element => element.replaceWith(doc.createTextNode(words(element.getAttribute('key') ?? ''))))
  each('ytkn-song', element => element.replaceWith(doc.createTextNode(item.video.title)))
  each('ytkn-singers', element => element.replaceWith(doc.createTextNode(Singers.label(item.name))))

  const card = doc.createElement('div')
  card.className = 'ytkn-title-card ytkn-theme-card'
  card.setAttribute('ytkn-theme', theme.info.id)
  if (item.last) card.setAttribute('ytkn-last', '')
  card.style.setProperty('--ytkn-animals', String(animals))
  card.append(root)
  return card.outerHTML
}
