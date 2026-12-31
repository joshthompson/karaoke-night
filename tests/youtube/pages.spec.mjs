/**
 * The extension on YouTube's own pages: its Karaoke button in YouTube's
 * header, reading the videos on a page (video-cards.mjs), its items in
 * YouTube's ⋮ menus (video-menu.mjs), and moving between pages the way
 * YouTube's own links do (Utils.youtubeNavigate).
 *
 * These depend on YouTube's page structure, which changes most often, and
 * is where YouTube tries changes out on some visitors first.
 */
import { test, expect } from '../support/fixtures.mjs'
import { openYouTube, attachEvidence } from '../support/youtube.mjs'

const STABLE_VIDEO = 'dQw4w9WgXcQ'
const STABLE_PLAYLIST = 'PL8D4Iby0Bmm-g8xzHZUzNmj25Jf_N-Nnc'

/** Pages with lists of videos on them. (YouTube's home page is empty for a new visitor, so it isn't one.) */
const PLACES = [
  { name: 'search results', path: '/results?search_query=abba+karaoke' },
  { name: 'a video\'s suggestions', path: `/watch?v=${STABLE_VIDEO}` },
  { name: 'a playlist\'s page', path: `/playlist?list=${STABLE_PLAYLIST}` },
]

/**
 * Reads the cards on the page as the extension does, and marks the first
 * ordinary video's card and its ⋮ button so Playwright can click them
 * @param {import('../support/extension-world.mjs').ExtensionWorld} world
 * @param {number} limit
 */
function readCards(world, limit = 12) {
  return world.run(async (mod, limit) => {
    const { VideoCards } = await mod('video-cards.mjs')
    const links = [...document.querySelectorAll('a[href*="watch?v="], a[href*="/shorts/"]')].filter(link => link.querySelector('img'))
    const cards = [...new Set(links.map(link => VideoCards.cardFor(link)).filter(Boolean))]
    const read = []
    let marked = null
    for (const card of cards.slice(0, limit)) {
      const video = await VideoCards.details(card)
      // Shorts show no length on their cards (the Player reads it when it plays)
      const short = card.localName.startsWith('ytm-shorts') || !!card.querySelector('a[href*="/shorts/"]')
      read.push({ tag: card.localName, video, short, html: video?.title && (video.duration || short) ? null : card.outerHTML.slice(0, 4000) })
      if (!marked && video?.duration && !VideoCards.blockReason(card)) {
        // Its ⋮ button: YouTube's menu renderer in older cards, or else the
        // card's last button outside its thumbnail
        const button = card.querySelector('ytd-menu-renderer button')
          ?? [...card.querySelectorAll('button')].filter(button => !button.closest('a')).at(-1)
        if (button) {
          card.setAttribute('data-ytkn-test-card', '')
          button.setAttribute('data-ytkn-test-menu', '')
          marked = video
        }
      }
    }
    return { found: cards.length, tags: [...new Set(cards.map(card => card.localName))], read, marked }
  }, limit)
}

/**
 * Opens a ⋮ menu by clicking its button, and returns what the extension
 * put in it
 * @param {import('@playwright/test').Page} page
 * @param {import('../support/extension-world.mjs').ExtensionWorld} world
 * @param {import('@playwright/test').Locator} button
 */
async function openMenu(page, world, button) {
  await button.scrollIntoViewIfNeeded()
  await button.hover()
  await button.click()
  const item = page.locator('[ytkn-menu-item]').filter({ visible: true })
  try {
    await item.first().waitFor({ timeout: 5000 })
  } catch {
    // Why not: no menu at all, or a menu the extension doesn't know
    const popups = await world.run(async () => [...document.querySelectorAll('ytd-popup-container *, tp-yt-iron-dropdown, yt-sheet-view-model, [role="menu"], [role="listbox"]')]
      .filter(element => element.getBoundingClientRect().height > 20 && element.getBoundingClientRect().width > 20)
      .map(element => element.localName)
      .filter((name, index, all) => all.indexOf(name) === index)
      .slice(0, 15))
    await attachEvidence('open-popups.txt', popups.join('\n'))
    throw new Error(popups.length
      ? `A menu opened, but Karaoke Night didn't add its item to it. YouTube may have a new kind of menu. Open elements: ${popups.join(', ')}`
      : 'Clicking ⋮ opened no menu (or the test couldn\'t find the ⋮ button)')
  }
  return world.run(async () => {
    const item = document.querySelector('[ytkn-menu-item]')
    const list = item.parentElement
    const entries = [...list.children].filter(element => element.getBoundingClientRect().height > 0)
    const rect = item.getBoundingClientRect()
    return {
      label: item.textContent.trim(),
      kind: item.closest('ytd-menu-popup-renderer, yt-list-view-model, ytmusic-menu-popup-renderer')?.localName ?? 'unknown',
      copied: !item.classList.contains('ytkn-menu-item'),
      first: entries[0] === item,
      last: entries.at(-1) === item,
      // Fully on screen and not cut short
      visible: rect.width > 0 && rect.height > 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight
        && item.scrollWidth <= item.clientWidth + 1,
      iconShowing: (item.querySelector('[ytkn-menu-icon] svg')?.getBoundingClientRect().width ?? 0) > 0,
    }
  })
}

test.describe('Karaoke button in YouTube\'s header', () => {
  test('shows in the header and opens Karaoke Controls', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, '/')
    await karaoke.recordYouTubeVersion()
    const button = page.locator('ytd-masthead #end .ytkn-page-header [ytkn-action=start-session]')
    await expect(button, 'the Karaoke button, at the start of the buttons on the right of YouTube\'s header').toBeVisible()
    // Not covered by anything of YouTube's, and the same height as its neighbours
    await button.click({ trial: true })
    const box = await button.boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(28)
    expect(box.height).toBeLessThanOrEqual(48)

    await button.click()
    // On YouTube's home page this tab becomes Karaoke Controls (see openKiosk in background.mjs)
    await expect(page.locator('.ytkn-kiosk')).toBeVisible()
    const state = await (await karaoke.world()).run(async mod => (await mod('state.mjs')).State.load())
    expect(state.on, 'a session has started').toBe(true)
  })
})

test.describe('Reading videos on YouTube pages', () => {
  for (const place of PLACES) {
    test(`reads videos on ${place.name}`, async ({ karaoke }) => {
      const page = karaoke.page
      await openYouTube(page, place.path)
      await karaoke.recordYouTubeVersion()
      await page.locator('a[href*="watch?v="] img').first().waitFor({ state: 'attached', timeout: 20000 })
      await page.waitForTimeout(1500) // Let YouTube finish filling the list in
      const world = await karaoke.world()
      const cards = await readCards(world)
      test.info().annotations.push({ type: 'cards', description: `${place.name}: ${cards.tags.join(', ')}` })
      const problems = cards.read.filter(card => card.html)
      if (problems.length) await attachEvidence('cards-not-fully-read.json', problems)

      expect(cards.found, 'video cards found').toBeGreaterThanOrEqual(8)
      const videos = cards.read.map(card => card.video).filter(Boolean)
      expect(videos.length, 'cards read').toBe(cards.read.length)
      for (const video of videos) expect(video.id, JSON.stringify(video)).toMatch(/^[\w-]{11}$/)
      const unknown = await karaoke.message('unknownVideo')
      expect(videos.filter(video => video.title && video.title !== unknown).length, 'cards with a title').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.9))
      // Live videos have no length; Shorts don't show theirs
      const notShorts = cards.read.filter(card => !card.short && card.video)
      expect(notShorts.filter(card => card.video.duration > 0).length, 'cards (not Shorts) with a length').toBeGreaterThanOrEqual(Math.ceil(notShorts.length * 0.8))
    })
  }

  test('reads the video on its own page', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `/watch?v=${STABLE_VIDEO}`)
    await karaoke.recordYouTubeVersion()
    const world = await karaoke.world()
    const video = await world.waitFor(async mod => {
      const video = (await mod('utils.mjs')).Utils.currentVideo()
      return video?.duration ? video : null
    }, { message: 'Utils.currentVideo() never had the title and length', timeout: 30000 })
    expect(video.id).toBe(STABLE_VIDEO)
    expect(video.title).toMatch(/never gonna give you up/i)
    expect(video.duration).toBeGreaterThan(200)
  })

  test('reads the video on its own page, if YouTube moves its title', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `/watch?v=${STABLE_VIDEO}`)
    await karaoke.recordYouTubeVersion()
    const world = await karaoke.world()
    // As if YouTube had moved its heading: the page can't say which video
    // it is, so it's not ready (rather than "Unknown video"), and the
    // video's data says instead (see watch-video.mjs)
    const result = await world.run(async mod => {
      const { Utils } = await mod('utils.mjs')
      const { watchVideo } = await mod('watch-video.mjs')
      for (const heading of document.querySelectorAll('ytd-watch-metadata h1, ytd-watch-flexy #title h1, ytd-watch-flexy h1')) heading.textContent = ''
      return { ready: Utils.currentVideo(), video: await watchVideo({ wait: 1000 }) }
    })
    expect(result.ready, 'not ready without a title').toBeNull()
    expect(result.video?.id).toBe(STABLE_VIDEO)
    expect(result.video?.title).toMatch(/never gonna give you up/i)
    expect(result.video?.duration).toBeGreaterThan(200)
  })

  test('refuses live videos', async ({ karaoke }) => {
    const page = karaoke.page
    // sp=EgJAAQ%3D%3D is YouTube's "Live" filter
    await openYouTube(page, '/results?search_query=music+live&sp=EgJAAQ%253D%253D')
    await karaoke.recordYouTubeVersion()
    await page.locator('a[href*="watch?v="] img').first().waitFor({ state: 'attached', timeout: 20000 })
    await page.waitForTimeout(1500)
    const result = await (await karaoke.world()).run(async mod => {
      const { VideoCards } = await mod('video-cards.mjs')
      const links = [...document.querySelectorAll('a[href*="watch?v="]')].filter(link => link.querySelector('img'))
      const cards = [...new Set(links.map(link => VideoCards.cardFor(link)).filter(Boolean))].slice(0, 10)
      const notRefused = cards.filter(card => !VideoCards.blockReason(card))
      // Without YouTube's words (which are English): a sign on the card, or
      // no length on it, so its data is asked (see addVideoFromMenu)
      let withoutWords = 0
      let example = null
      for (const card of cards) {
        const video = await VideoCards.details(card)
        if (VideoCards.isLiveBySigns(card) || (video && VideoCards.isLiveMaybe(card, video))) withoutWords++
        else example ??= card.outerHTML.slice(0, 4000)
      }
      return { cards: cards.length, refused: cards.length - notRefused.length, withoutWords, example: notRefused[0]?.outerHTML.slice(0, 4000) ?? example }
    })
    if (result.example) await attachEvidence('live-card-not-refused.html', result.example)
    expect(result.cards, 'live videos found').toBeGreaterThanOrEqual(5)
    // (One or two may have just ended)
    expect(result.refused, 'live videos recognised as live (VideoCards.blockReason)').toBeGreaterThanOrEqual(Math.ceil(result.cards * 0.8))
    expect(result.withoutWords, 'live videos recognised without reading YouTube\'s words').toBeGreaterThanOrEqual(Math.ceil(result.cards * 0.8))
  })
})

test.describe('Karaoke in YouTube\'s ⋮ menus', () => {
  for (const place of PLACES) {
    test(`offers to start a session from a video's ⋮ on ${place.name}`, async ({ karaoke }) => {
      const page = karaoke.page
      await openYouTube(page, place.path)
      await karaoke.recordYouTubeVersion()
      await page.locator('a[href*="watch?v="] img').first().waitFor({ state: 'attached', timeout: 20000 })
      await page.waitForTimeout(1500)
      const world = await karaoke.world()
      const cards = await readCards(world, 6)
      expect(cards.marked, 'a video card with a ⋮ button').toBeTruthy()

      const menu = await openMenu(page, world, page.locator('[data-ytkn-test-menu]'))
      test.info().annotations.push({ type: 'menu', description: `${place.name}: ${menu.kind}${menu.copied ? ' (copied YouTube\'s item)' : ' (plain item)'}` })
      expect(menu.label).toBe(await karaoke.message('menuStartSession'))
      expect(menu.kind, 'a kind of menu the extension knows').not.toBe('unknown')
      expect(menu.last, 'at the bottom, out of the way of YouTube\'s own items').toBe(true)
      expect(menu.visible, 'fully on screen and not cut short').toBe(true)
      expect(menu.iconShowing, 'its microphone icon showing').toBe(true)

      await page.locator('[ytkn-menu-item]').filter({ visible: true }).first().click()
      await expect(page.locator('form.ytkn-add'), 'the "who\'s singing" dialog').toBeVisible()
      await expect(page.locator('.ytkn-add-title')).toHaveText(cards.marked.title)
    })
  }

  test('offers to start a session from the ⋮ under a video on its own page', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `/watch?v=${STABLE_VIDEO}`)
    await karaoke.recordYouTubeVersion()
    const world = await karaoke.world()
    const button = page.locator('ytd-watch-metadata #actions ytd-menu-renderer #button-shape button').filter({ visible: true }).last()
    await expect(button, 'the ⋮ button under the video').toBeVisible({ timeout: 20000 })
    const menu = await openMenu(page, world, button)
    test.info().annotations.push({ type: 'menu', description: `watch page: ${menu.kind}` })
    expect(menu.label).toBe(await karaoke.message('menuStartSession'))
    expect(menu.visible, 'fully on screen and not cut short').toBe(true)

    await page.locator('[ytkn-menu-item]').filter({ visible: true }).first().click()
    await expect(page.locator('.ytkn-add-title')).toHaveText(/never gonna give you up/i)
  })

  test('during a session, adds a video to the queue from its ⋮', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, PLACES[0].path)
    await karaoke.recordYouTubeVersion()
    await karaoke.setState({ on: true })
    await page.locator('a[href*="watch?v="] img').first().waitFor({ state: 'attached', timeout: 20000 })
    await page.waitForTimeout(1500)
    const world = await karaoke.world()
    const cards = await readCards(world, 6)
    expect(cards.marked, 'a video card with a ⋮ button').toBeTruthy()

    const menu = await openMenu(page, world, page.locator('[data-ytkn-test-menu]'))
    expect(menu.label).toBe(await karaoke.message('menuAddToKaraoke'))
    expect(menu.first, 'at the top of the menu during a session').toBe(true)

    await page.locator('[ytkn-menu-item]').filter({ visible: true }).first().click()
    await page.locator('form.ytkn-add [type=submit]').click()
    const queue = await world.waitFor(async mod => {
      const queue = await (await mod('queue.mjs')).Queue.load()
      return queue.items.length ? queue : null
    }, { message: 'The video never reached the queue' })
    expect(queue.items[0].video.id).toBe(cards.marked.id)
    expect(queue.items[0].video.duration).toBe(cards.marked.duration)
  })
})

test.describe('Moving between YouTube pages', () => {
  test('goes to another video without reloading the page, as YouTube\'s links do', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `/watch?v=${STABLE_VIDEO}`)
    await karaoke.recordYouTubeVersion()
    await page.locator('ytd-watch-flexy[video-id]').waitFor({ state: 'attached', timeout: 20000 })
    const world = await karaoke.world()
    const next = await world.waitFor(async () => [...document.querySelectorAll('ytd-watch-flexy #secondary a[href*="watch?v="]')]
      .map(link => new URL(link.href).searchParams.get('v')).find(id => id && id !== 'dQw4w9WgXcQ'), { message: 'No suggestions to go to' })

    // Marks this page: a reload would lose it
    await page.evaluate(() => { window.ytknTestMarker = true })
    await world.run(async (mod, next) => (await mod('utils.mjs')).Utils.youtubeNavigate(`/watch?v=${next}`), next)
    await expect(page.locator(`ytd-watch-flexy[video-id="${next}"]`), 'YouTube shows the other video').toBeAttached({ timeout: 20000 })
    // If this fails, the Player and Karaoke Controls still work, but reload
    // the page for every song, which flashes and is slower (Utils.youtubeNavigate
    // falls back to that). Soft, so it's reported without stopping the test.
    expect.soft(await page.evaluate(() => window.ytknTestMarker === true), 'moved without reloading the page (YouTube\'s yt-navigate event)').toBe(true)
  })
})

/*
 * YouTube Music: the extension adds its button, its ⋮ items and reads
 * cards there too (music.youtube.com)
 */
test.describe('YouTube Music', () => {
  const MUSIC = 'https://music.youtube.com'
  // Not the songs its search box suggests, in the header: they're the same
  // element, but have no ⋮, and the extension leaves the header alone
  const RESULT_ROWS = 'ytmusic-responsive-list-item-renderer:not(ytmusic-nav-bar *)'

  test('the Karaoke button in YouTube Music\'s header', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `${MUSIC}/`)
    await karaoke.recordYouTubeVersion()
    const button = page.locator('ytmusic-nav-bar .ytkn-page-header [ytkn-action=start-session]')
    await expect(button, 'the Karaoke button, in YouTube Music\'s header').toBeVisible({ timeout: 20000 })
    await button.click({ trial: true })
  })

  test('reads songs in YouTube Music\'s search results, and offers karaoke in their ⋮', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `${MUSIC}/search?q=abba`)
    await karaoke.recordYouTubeVersion()
    await page.locator(`${RESULT_ROWS} a[href*="watch?v="]`).first().waitFor({ state: 'attached', timeout: 20000 })
    await page.waitForTimeout(1500)
    const world = await karaoke.world()
    const result = await world.run(async (mod, resultRows) => {
      const { VideoCards } = await mod('video-cards.mjs')
      const rows = [...document.querySelectorAll(resultRows)]
        .filter(row => row.querySelector('a[href*="watch?v="]'))
        .slice(0, 8)
      const read = []
      let marked = false
      for (const row of rows) {
        const card = VideoCards.cardFor(row.querySelector('a[href*="watch?v="]'))
        const video = card && await VideoCards.details(card)
        read.push({ tag: card?.localName ?? null, video, html: video?.title ? null : row.outerHTML.slice(0, 3000) })
        const button = row.querySelector('ytmusic-menu-renderer button, ytmusic-menu-renderer yt-button-shape button')
        if (!marked && video && button) {
          button.setAttribute('data-ytkn-test-menu', '')
          marked = true
        }
      }
      return { read, marked }
    }, RESULT_ROWS)
    const problems = result.read.filter(row => row.html)
    if (problems.length) await attachEvidence('music-rows-not-read.json', problems)
    expect(result.read.length, 'songs found').toBeGreaterThanOrEqual(4)
    const videos = result.read.map(row => row.video).filter(Boolean)
    expect(videos.length, 'songs read').toBe(result.read.length)
    const unknown = await karaoke.message('unknownVideo')
    expect(videos.filter(video => video.title && video.title !== unknown).length, 'songs with a title').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.9))
    expect(videos.filter(video => video.channel).length, 'songs with their artist').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.6))

    expect(result.marked, 'a song with a ⋮ button').toBe(true)
    // YouTube Music gives a row's ⋮ no width until the mouse is over the row
    await page.locator(RESULT_ROWS).filter({ has: page.locator('[data-ytkn-test-menu]') }).hover()
    const menu = await openMenu(page, world, page.locator('[data-ytkn-test-menu]'))
    test.info().annotations.push({ type: 'menu', description: `YouTube Music search: ${menu.kind}` })
    expect(menu.label).toBe(await karaoke.message('menuStartSession'))
    expect(menu.kind, 'a kind of menu the extension knows').not.toBe('unknown')
    expect(menu.visible, 'fully on screen and not cut short').toBe(true)
  })
})

/*
 * A narrow window: YouTube's watch page changes layout below about 1000px
 * wide, moving its suggestions (and their cards) under the video, and its
 * header squeezes the Karaoke button down to its icon
 */
test.describe('In a narrow window', () => {
  test.use({ youtubeViewport: { width: 900, height: 900 } })

  test('reads the suggestions under the video, and offers karaoke in their ⋮', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, `/watch?v=${STABLE_VIDEO}`)
    await karaoke.recordYouTubeVersion()
    // (Under the video, now)
    await page.locator('ytd-watch-flexy a[href*="watch?v="] img').first().waitFor({ state: 'attached', timeout: 20000 })
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(2000)
    const world = await karaoke.world()
    const cards = await readCards(world, 8)
    test.info().annotations.push({ type: 'cards', description: `narrow watch page: ${cards.tags.join(', ')}` })
    expect(cards.found, 'video cards found').toBeGreaterThanOrEqual(4)
    const videos = cards.read.map(card => card.video).filter(Boolean)
    expect(videos.length, 'cards read').toBe(cards.read.length)
    expect(cards.marked, 'a video card with a ⋮ button').toBeTruthy()

    const menu = await openMenu(page, world, page.locator('[data-ytkn-test-menu]'))
    expect(menu.label).toBe(await karaoke.message('menuStartSession'))
    expect(menu.visible, 'fully on screen and not cut short').toBe(true)
  })

  test('the Karaoke button fits in the header', async ({ karaoke }) => {
    const page = karaoke.page
    await openYouTube(page, '/')
    await karaoke.recordYouTubeVersion()
    const header = page.locator('ytd-masthead #end .ytkn-page-header')
    await expect(header).toBeAttached({ timeout: 20000 })
    // Whole, just its icon, or hidden, but never over the search box (see page-header.mjs)
    const fit = await page.evaluate(() => {
      const header = document.querySelector('ytd-masthead #end .ytkn-page-header')
      const box = header.getBoundingClientRect()
      const search = [...document.querySelectorAll('ytd-masthead #center > *')].map(element => element.getBoundingClientRect()).filter(rect => rect.width > 0)
      return {
        hidden: header.classList.contains('ytkn-page-header-hidden'),
        clear: search.every(rect => rect.right <= box.left + 0.5 || box.width === 0),
      }
    })
    expect(fit.hidden || fit.clear, 'the button doesn\'t run into the search box').toBe(true)
  })
})
