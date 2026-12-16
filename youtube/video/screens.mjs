/**
 * The extension's real screens for the video, in one language: Karaoke
 * Controls, the Player and the title card, running with the made-up night
 * of tools/store-screenshots/fake-extension.js.
 *
 * Karaoke Controls is driven as a guest would: typing a search, adding a
 * song and picking who's singing. Each step's picture is kept, and where
 * things are on it (`boxes`, in the page's pixels, 1440x900), so the video's
 * cursor and camera land on the right spots in every language.
 */

/** Karaoke Controls' size, and how much sharper its pictures are, for zooming in */
export const CONTROLS = { width: 1440, height: 900, scale: 2 }
/** The Player's and the title card's size: 1920x1080 once scaled */
const PLAYER = { width: 1280, height: 720, scale: 1.5 }

/**
 * Made-up search results for what the video types (no YouTube involved):
 * [thumbnail, title, seconds]. The first is the video's own song, named in
 * its language.
 */
const RESULTS = [
  ['song0', null, 222],
  ['song4', 'Neon Rollerskates (Karaoke)', 211],
  ['song6', 'Disco Llama Shuffle (Karaoke)', 189],
  ['song8', 'Glitterball Heart (Karaoke Version)', 236],
  ['song2', 'Saturday Night Sparkle (Karaoke)', 245],
]
/** The result the video adds (sung by the second and third singers) */
const ADDED = 2

/** The card themes that come with the extension (see card-themes.mjs), in the order the video shows them */
export const THEMES = ['halloween', 'christmas', 'new-years-eve', 'valentines', 'festival', 'stage', 'blue-screen']

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

/**
 * @param {Awaited<ReturnType<typeof import('./chrome.mjs').start>>['page']} page
 * @param {string} origin
 * @param {{ language: string, typed: string, singers: string[], song: string, lyrics: string[][] }} options
 *   singers: the three singers' names; song: the song's title; lyrics: its words for each note, line by line
 * @returns {Promise<{ pictures: Map<string, Buffer>, boxes: Record<string, any> }>}
 *   pictures by name (e.g. results.png); boxes by name
 */
export async function takeScreens(page, origin, { language, typed, singers, song, lyrics }) {
  const pictures = new Map()
  const boxes = {}
  // The made-up night in this language: its singers, the song on (in its
  // key, 0, so the video can take it up), and the song's first words on the
  // Player, partly sung (see fake-extension.js)
  const line = parts => parts.join('').trim()
  let sung = 5
  while (sung > 0 && !/\s$/.test(lyrics[0][sung - 1])) sung--
  const query = new URLSearchParams({
    lang: language, singers: singers.join(','), song, key: 0,
    lines: [line(lyrics[0].slice(0, sung)), line(lyrics[0].slice(sung)), line(lyrics[1])].join('|'),
  })
  await page.send('Emulation.setLocaleOverride', { locale: language === 'en' ? 'en-GB' : language.replace('_', '-') })

  /** Where an element is, or null */
  const box = selector => page.evaluate(`(() => {
    const element = ${selector}
    if (!element) return null
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  })()`)
  const shoot = async name => pictures.set(name, await page.capture())
  const run = async (script, settle = 300) => {
    await page.evaluate(`(async () => { ${script} })()`)
    await wait(settle)
  }

  // Karaoke Controls, as it is
  await page.open(`${origin}/pages/kiosk.html?${query}`, CONTROLS)
  // Searches get the made-up results
  await run(`
    const contents = ${JSON.stringify(RESULTS.map(([id, title, seconds]) => [id, title ?? song, seconds]))}.map(([id, title, seconds], i) => ({ videoRenderer: {
      videoId: id, title: { runs: [{ text: title }] },
      ownerText: { runs: [{ text: ['Sing Along Studio', 'Pixel Karaoke Co.', 'Mic Drop Karaoke'][i % 3] }] },
      lengthText: { simpleText: Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') },
    } }))
    const pageFetch = window.fetch
    window.fetch = async (url, options) => String(url?.url ?? url).startsWith('/results')
      ? new Response('<script>var ytInitialData = ' + JSON.stringify({ contents }) + ';<\\/script>', { headers: { 'content-type': 'text/html' } })
      : pageFetch(url, options)
  `, 0)
  boxes.search = await box(`document.querySelector('.ytkn-kiosk-search-bar')`)
  boxes.queue = await box(`document.querySelector('.ytkn-kiosk-queue')`)
  boxes.player = await box(`document.querySelector('.ytkn-kiosk-player')`)
  await shoot('controls.png')

  // Typing, a letter at a time
  const letters = [...typed]
  for (let i = 1; i <= letters.length; i++) {
    await run(`
      const input = document.querySelector('.ytkn-kiosk-search-form input')
      input.value = ${JSON.stringify(letters.slice(0, i).join(''))}
      input.dispatchEvent(new Event('input', { bubbles: true }))
    `, 120)
    await shoot(`typed-${i}.png`)
  }

  // The results
  await run(`document.querySelector('.ytkn-kiosk-search-form input').form.requestSubmit()`, 1500)
  boxes.results = await box(`document.querySelector('.ytkn-kiosk-results')`)
  boxes.result = await box(`document.querySelector('.ytkn-kiosk-result[ytkn-result="${ADDED}"]')`)
  boxes.resultAdd = await box(`document.querySelector('.ytkn-kiosk-result[ytkn-result="${ADDED}"] .ytkn-kiosk-row-add')`)
  await shoot('results.png')

  // Adding one: who's singing?
  await run(`document.querySelector('.ytkn-kiosk-result[ytkn-result="${ADDED}"]').click()`, 900)
  boxes.modal = await box(`document.querySelector('.ytkn-add')`)
  await shoot('modal.png')
  const singerBox = name => box(`[...document.querySelectorAll('.ytkn-add-singer')].find(button => button.textContent.trim() === ${JSON.stringify(name)})`)
  for (const [i, name] of singers.slice(1).entries()) {
    boxes[`singer${i}`] = await singerBox(name)
    await run(`[...document.querySelectorAll('.ytkn-add-singer')].find(button => button.textContent.trim() === ${JSON.stringify(name)}).click()`, 400)
    await shoot(`picked-${i + 1}.png`)
  }
  boxes.addButton = await box(`document.querySelector('.ytkn-add .ytkn-add-btn-primary')`)

  // Added, at the end of the queue
  await run(`document.querySelector('.ytkn-add .ytkn-add-btn-primary').click()`, 1500)
  boxes.added = await box(`[...document.querySelectorAll('.ytkn-kiosk-list .ytkn-kiosk-row')].at(-1)`)
  await shoot('added.png')

  // Changing the song's key: 0, then up a step at a time
  boxes.now = await box(`document.querySelector('.ytkn-kiosk-player')`)
  const keyUp = `document.querySelector('.ytkn-kiosk-player [ytkn-action="key-up"]')`
  boxes.keyUp = await box(keyUp)
  boxes.key = await box(`${keyUp}?.closest('.ytkn-kiosk-setting')`)
  await shoot('key-0.png')
  for (const n of [1, 2]) {
    await run(`${keyUp}.click()`, 500)
    await shoot(`key-${n}.png`)
  }

  // The night's stats
  await page.open(`${origin}/pages/kiosk.html?${query}&tab=stats`, CONTROLS)
  boxes.stats = await box(`document.querySelector('.ytkn-kiosk-queue')`)
  await shoot('stats.png')

  // The title card, in the classic theme and each of the others
  await page.open(`${origin}/pages/title-card.html?${query}`, PLAYER)
  await shoot('title-card.png')
  for (const theme of THEMES) {
    await page.open(`${origin}/pages/title-card.html?${query}&cardTheme=${theme}`, { ...PLAYER, timeout: 60 })
    // (Once any entrance has played)
    await wait(1500)
    await shoot(`theme-${theme}.png`)
  }

  // The Player's bar of who's up next, on nothing, to go over the video's own karaoke video
  await page.open(`${origin}/pages/player.html?${query}`, PLAYER)
  await page.evaluate(`(() => {
    document.querySelector('.fake-video').remove()
    document.querySelector('.ytkn-stage-animals')?.remove()
    for (const element of [document.documentElement, document.body]) element.style.setProperty('background', 'transparent', 'important')
  })()`)
  boxes.upNext = await box(`document.querySelector('.ytkn-up-next')`)
  await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
  await shoot('up-next.png')
  await page.send('Emulation.setDefaultBackgroundColorOverride', {})

  return { pictures, boxes }
}
