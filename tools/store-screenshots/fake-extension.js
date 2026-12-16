/**
 * Stands in for Chrome's extension APIs, so the extension's own modules run
 * in an ordinary page served by tools/make-store-screenshots.mjs, with a
 * made-up night of karaoke in storage. Nothing is fetched from YouTube: the
 * search results are made up here, and the screenshot script blocks any
 * request that isn't to its own server.
 *
 * Query parameters:
 * - lang: the language, as a folder of _locales/ (e.g. pt_BR)
 * - theme: the Kiosk's colour scheme, dark (the default) or light
 * - cardTheme: the title card's theme (see CardThemes in card-themes.mjs), or Automatic
 * - today: the date it is, e.g. 2026-12-13 (13 June 2026 if not given)
 * - singers: the three singers' names, e.g. Aoi,Hikaru,Rin (Jamie,Remi,Link if not given)
 * - song: the title of the song that's on (Moonlight Disco Party (Karaoke) if not given)
 * - key: the key it's on, e.g. 0 (-1 if not given)
 * - lines: its words on the Player, the sung part, the rest of the line and
 *   the next line, between |s (Under the disco|moonlight|we sing until the morning if not given)
 *
 * They're in window.madeUp, for the pages: { singers, song, lines }.
 */
(() => {
  const params = new URLSearchParams(location.search)
  const lang = params.get('lang') || 'en'
  const madeUp = window.madeUp = {
    singers: params.get('singers')?.split(',') ?? ['Jamie', 'Remi', 'Link'],
    song: params.get('song') ?? 'Moonlight Disco Party (Karaoke)',
    lines: params.get('lines')?.split('|') ?? ['Under the disco', 'moonlight', 'we sing until the morning'],
  }
  const [JAMIE, REMI, LINK] = madeUp.singers

  // It's always Saturday 13 June 2026, 21:40, whenever the pictures are
  // made: an evening for the stats, out of season for the seasonal playlists
  // and card themes (or the day in ?today=2026-12-13)
  const RealDate = Date
  const today = params.get('today')?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const offset = +(today ? new RealDate(+today[1], +today[2] - 1, +today[3], 21, 40) : new RealDate(2026, 5, 13, 21, 40)) - RealDate.now()
  window.Date = class extends RealDate {
    constructor(...args) {
      if (args.length) super(...args)
      else super(RealDate.now() + offset)
    }
    static now() {
      return RealDate.now() + offset
    }
  }

  /** The extension's files are served at /extension/ */
  const extensionURL = path => `/extension/${path.replace(/^\//, '')}`

  const readJSON = path => {
    const request = new XMLHttpRequest()
    request.open('GET', path, false)
    request.send()
    return JSON.parse(request.responseText)
  }

  // English is Chrome's choice (Automatic), through chrome.i18n. Any other
  // language is picked in the language menu, which reads its messages itself.
  const english = Object.fromEntries(Object.entries(readJSON(extensionURL('_locales/en/messages.json')))
    .map(([key, entry]) => [key.toLowerCase(), entry]))
  const getMessage = (key, substitutions = []) => {
    const entry = english[key.toLowerCase()]
    if (!entry) return ''
    const subs = [substitutions].flat().map(String)
    const contents = Object.fromEntries(Object.entries(entry.placeholders ?? {}).map(([name, value]) => [name.toLowerCase(), value.content ?? '']))
    return entry.message
      .replace(/\$(\w+)\$/g, (match, name) => contents[name.toLowerCase()] ?? match)
      .replace(/\$(\$|[1-9])/g, (_, which) => which === '$' ? '$' : subs[Number(which) - 1] ?? '')
  }

  /* A made-up night */

  const SONGS = [
    ['song0', madeUp.song, 222], ['song1', 'Pancakes at Midnight (Karaoke Version)', 198],
    ['song2', 'Big Hair Ballad (Karaoke)', 265], ['song3', 'The Frog Who Could Sing (Karaoke)', 183],
    ['song4', 'Neon Rollerskates (Karaoke)', 211], ['song5', 'Lighthouse Lullaby (Karaoke Version)', 247],
    ['song6', 'Bunny Hop Boogie (Karaoke)', 176], ['song7', 'Thunder in My Teacup (Karaoke)', 232],
    ['song8', 'Velvet Sky Highway (Karaoke)', 254], ['song9', 'Encore for the Cat (Karaoke)', 201],
  ]
  const CHANNELS = ['Sing Along Studio', 'Pixel Karaoke Co.', 'Mic Drop Karaoke']
  const video = ([id, title, duration], i = 0) => ({ id, title, url: `/watch?v=${id}`, image: `/thumbs/${id}.png`, duration, channel: CHANNELS[i % 3] })
  // Jamie and Remi, and Link when there's a third
  const PEOPLE = [JAMIE, REMI, LINK, JAMIE, REMI, 'Everyone', `${JAMIE} + ${REMI}`, LINK, `${REMI} + ${LINK}`, JAMIE]

  // The same night every time
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647

  const history = []
  let n = 0
  const night = (start, count, spacing) => {
    let when = start
    for (let i = 0; i < count; i++) {
      const song = SONGS[Math.floor(random() * SONGS.length)]
      history.push({
        when,
        item: {
          id: `h${n++}`, name: PEOPLE[Math.floor(random() * PEOPLE.length)], speed: random() < 0.1 ? 1.15 : 1,
          pitch: random() < 0.15 ? Math.round(random() * 8 - 4) : 0, video: video(song, n), active: false, position: 0,
        },
      })
      when += spacing * (0.6 + random() * 0.9)
    }
  }
  const DAY = 86400000, HOUR = 3600000, MINUTE = 60000
  const now = Date.now()
  const evening = new Date()
  evening.setHours(19, 30, 0, 0)
  night(+evening - 30 * DAY, 14, 6 * MINUTE)
  night(+evening - 16 * DAY, 22, 5 * MINUTE)
  night(+evening - 9 * DAY + HOUR, 9, 7 * MINUTE)
  night(+evening - 2 * DAY, 18, 6 * MINUTE)
  const sessionStart = now - 2.2 * HOUR
  night(sessionStart, 19, 6.5 * MINUTE)

  const key = Number(params.get('key') ?? -1)
  const queue = [[0, `${JAMIE} + ${REMI}`], [3, LINK], [1, REMI], [6, 'Everyone'], [2, JAMIE]]
    .map(([song, name], i) => ({ id: `i${i}`, name, speed: 1, pitch: i === 0 ? key : 0, video: video(SONGS[song], song), active: false, position: 0 }))

  const store = {
    'ytkn-state': JSON.stringify({
      on: true, theme: params.get('theme') || 'dark', singers: [JAMIE, REMI, LINK],
      avatars: { [JAMIE.toLowerCase()]: 172, [REMI.toLowerCase()]: 446, [LINK.toLowerCase()]: 390 }, titleCards: true, upNextBanner: true, volume: 0.8,
      sessionStart, ...(params.get('cardTheme') && { cardTheme: params.get('cardTheme') }),
    }),
    'ytkn-queue': JSON.stringify({ items: queue, updatedAt: now }),
    'ytkn-history': JSON.stringify({ items: history.filter(entry => entry.when < now), updatedAt: now }),
    ...(lang !== 'en' && { 'ytkn-language': lang }),
  }

  // Every playlist the search panel shows is a made-up one, already known,
  // so none is fetched
  const PLAYLISTS = [
    ['Party Karaoke Hits', '48 videos'], ['Duets for Two', '32 videos'], ['Big Ballads', '27 videos'],
    ['Sing-Along Classics', '64 videos'], ['Rock Anthems', '40 videos'], ['Feel-Good Pop', '55 videos'],
  ]
  /** @type {Map<string, number>} Each playlist asked about, in turn, so no two look the same */
  const playlistTurns = new Map()
  const playlistInfo = id => {
    if (!playlistTurns.has(id)) playlistTurns.set(id, playlistTurns.size)
    const n = playlistTurns.get(id)
    const [title, count] = PLAYLISTS[n % PLAYLISTS.length]
    return { id, title, count, channel: CHANNELS[n % 3], image: `/thumbs/song${(n * 3) % 10}.png`, savedAt: now }
  }
  store['ytkn-playlist-info'] = new Proxy({}, {
    get: (known, id) => typeof id === 'string' && /^[A-Z]{2}[\w-]{10,}$/.test(id) ? playlistInfo(id) : known[id],
    has: (known, id) => typeof id === 'string' && /^[A-Z]{2}[\w-]{10,}$/.test(id),
  })

  const pick = keys => keys == null ? { ...store }
    : Object.fromEntries([keys].flat().filter(key => key in store).map(key => [key, store[key]]))

  const event = () => ({ addListener() {}, removeListener() {} })
  window.chrome = {
    runtime: {
      id: 'store-screenshots',
      getURL: extensionURL,
      getManifest: () => readJSON(extensionURL('manifest.json')),
      sendMessage: async () => undefined,
      onMessage: event(),
    },
    i18n: { getMessage, getUILanguage: () => 'en-GB' },
    storage: {
      local: { get: async keys => pick(keys), set: async values => { Object.assign(store, values) }, remove: async () => {} },
      onChanged: event(),
    },
  }

  // Searches and YouTube's lists: these songs, in reverse
  const results = SONGS.slice().reverse().map(([id, title, duration], i) => ({
    videoRenderer: {
      videoId: id, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: CHANNELS[i % 3] }] },
      lengthText: { simpleText: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}` },
    },
  }))
  const pageFetch = window.fetch.bind(window)
  window.fetch = async (url, options) => {
    if (new URL(String(url?.url ?? url), location.href).origin === location.origin) return pageFetch(url, options)
    const html = `<script>var ytInitialData = ${JSON.stringify({ contents: results })};<\/script>`
    return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })
  }

  sessionStorage.setItem('ytkn-kiosk', '1')
  document.documentElement.lang = lang.replace('_', '-')
})()
