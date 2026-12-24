/**
 * The data the extension reads from YouTube: search results, videos and
 * playlists (search.mjs, from the data YouTube puts in its pages), and more
 * of a list (youtube-api.mjs, YouTube's internal API).
 *
 * Each check calls the extension's own code on youtube.com, so it reads
 * YouTube exactly as the extension does. When one fails, YouTube's raw data
 * is attached to the report.
 *
 * And whenever YouTube's data is in a layout none of tests/fixtures/ has,
 * it's kept in reports/fixtures/ (see youtube-fixtures.mjs): copy it into
 * tests/fixtures/, and the Node tests check every commit still reads it.
 */
import { test, expect } from '../support/fixtures.mjs'
import { openYouTube, skipIfBlocked, blockedTextReason, attachEvidence } from '../support/youtube.mjs'
import { captureYouTubeData, saveNewLayouts } from '../support/youtube-fixtures.mjs'
import { extractInitialData } from '../../extension/scripts/youtube-data.mjs'

/** A video that's been on YouTube since 2009 and isn't going anywhere */
const STABLE_VIDEO = 'dQw4w9WgXcQ'

const VIDEO_ID = /^[\w-]{11}$/

/** The extension's title for a video whose title it couldn't read, in the language it's showing */
let unknownTitle = 'Unknown video'

/** @type {ReturnType<typeof captureYouTubeData> | null} */
let capture = null

test.beforeEach(async ({ karaoke }) => {
  capture = captureYouTubeData(karaoke.page)
  await openYouTube(karaoke.page, '/')
  await karaoke.recordYouTubeVersion()
  unknownTitle = await karaoke.message('unknownVideo')
})

test.afterEach(async ({}, testInfo) => {
  if (!capture || testInfo.status !== testInfo.expectedStatus) return
  const written = saveNewLayouts(await capture.captured())
  for (const file of written) {
    testInfo.annotations.push({ type: 'new-layout', description: `YouTube's data in a layout tests/fixtures/ doesn't have: ${file.replace(/.*\/reports\//, 'reports/')}` })
  }
  capture = null
})

/**
 * Checks a list of videos as the Kiosk would show them
 * @param {any[]} videos
 * @param {number} atLeast
 */
async function expectGoodVideos(videos, atLeast) {
  expect(videos.length, 'how many videos were found').toBeGreaterThanOrEqual(atLeast)
  for (const video of videos) {
    expect(video.id, `a video's ID: ${JSON.stringify(video)}`).toMatch(VIDEO_ID)
    expect(video.url).toBe(`/watch?v=${video.id}`)
  }
  // Titles and lengths are read from nested data YouTube keeps changing:
  // nearly all of them should be there, not just "an ID"
  const titled = videos.filter(video => video.title && video.title !== unknownTitle)
  expect(titled.length, 'videos with a title').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.9))
  const timed = videos.filter(video => video.duration > 0)
  expect(timed.length, 'videos with a length').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.9))
  const channels = videos.filter(video => video.channel)
  expect(channels.length, 'videos with a channel').toBeGreaterThanOrEqual(Math.ceil(videos.length * 0.8))
}

/**
 * When a list comes back empty or wrong, is it YouTube refusing to serve
 * us, or has the page changed? Attaches the page for whoever fixes it.
 * @param {import('../support/extension-world.mjs').ExtensionWorld} world
 * @param {string} path
 */
async function explainEmpty(world, path) {
  const html = await world.run(async (mod, path) => (await fetch(path, { credentials: 'include' })).text(), path)
  skipIfBlocked(blockedTextReason(html))
  await attachEvidence('ytInitialData.json', extractInitialData(html) ?? '(no ytInitialData where the extension looks for it: see page.html)')
  await attachEvidence('page.html', html)
}

/**
 * Fetches each playlist as the Kiosk's playlists panel does, and fails
 * once, naming every one that's gone or can't be read
 * @param {import('../support/extension-world.mjs').ExtensionWorld} world
 * @param {{ id: string, label: string }[]} playlists label: whose it is (built-in, a season, a language)
 */
async function expectPlaylistsWork(world, playlists) {
  const results = await world.run(async (mod, playlists, unknownTitle) => {
    const { Search } = await mod('search.mjs')
    const results = []
    // A few at a time: all at once and YouTube gets suspicious
    const queue = [...playlists]
    await Promise.all([1, 2, 3, 4].map(async () => {
      for (let playlist = queue.shift(); playlist; playlist = queue.shift()) {
        const found = await Search.playlist(playlist.id).catch(error => ({ error: String(error) }))
        const videos = found?.page?.videos ?? []
        const problems = []
        if (!found) problems.push('gone (deleted or made private by its owner), or YouTube\'s playlist page changed')
        else if (found.error) problems.push(found.error)
        else {
          if (!found.info.title) problems.push('no title')
          if (!/^https:\/\//.test(found.info.image ?? '')) problems.push('no picture')
          if (!/\d/.test(found.info.count ?? '')) problems.push('no count ("372 videos")')
          if (videos.length < 5) problems.push(`only ${videos.length} songs read`)
          else {
            if (videos.filter(video => video.title && video.title !== unknownTitle).length < videos.length * 0.9) problems.push('songs without titles')
            if (videos.filter(video => video.duration > 0).length < videos.length * 0.9) problems.push('songs without lengths')
          }
        }
        results.push({ ...playlist, title: found?.info?.title, songs: videos.length, problems })
      }
    }))
    return results
  }, playlists, unknownTitle)

  await attachEvidence('playlists.json', results)
  const broken = results.filter(result => result.problems.length)
  if (broken.length) await explainEmpty(world, `/playlist?list=${broken[0].id}`).catch(() => {})
  const list = broken.map(result => `${result.label} ${result.id}${result.title ? ` (${result.title})` : ''}: ${result.problems.join(', ')}`)
  expect(list, `Playlists that don't work:\n${list.join('\n')}`).toEqual([])
}

test.describe('Search', () => {
  test('finds karaoke videos, with titles, channels and lengths', async ({ karaoke }) => {
    const world = await karaoke.world()
    const page = await world.run(async mod => {
      const { Search } = await mod('search.mjs')
      return Search.page('bohemian rhapsody', { kind: 'karaoke' })
    })
    if (page.videos.length < 5) await explainEmpty(world, '/results?search_query=bohemian+rhapsody+karaoke&sp=EgIQAQ%253D%253D')
    await expectGoodVideos(page.videos, 5)
    expect(page.videos.some(video => /karaoke/i.test(video.title)), 'karaoke versions among the results').toBe(true)
    expect(page.more, 'a token for more results ("Show more")').toBeTruthy()
  })

  test('loads more results (YouTube\'s internal API)', async ({ karaoke }) => {
    const world = await karaoke.world()
    const result = await world.run(async mod => {
      const { Search } = await mod('search.mjs')
      const first = await Search.page('abba', { kind: 'karaoke' })
      if (!first.more) return { first, next: null }
      return { first, next: await Search.more('search', first.more) }
    })
    expect(result.first.more, 'a token for more results').toBeTruthy()
    if (!result.next?.videos.length) await attachEvidence('first-page.json', result)
    await expectGoodVideos(result.next.videos, 5)
    const firstIds = new Set(result.first.videos.map(video => video.id))
    const fresh = result.next.videos.filter(video => !firstIds.has(video.id))
    expect(fresh.length, 'new videos, not the first lot again').toBeGreaterThanOrEqual(5)
  })

  test('finds a video from a pasted link', async ({ karaoke }) => {
    const world = await karaoke.world()
    const links = [`https://youtu.be/${STABLE_VIDEO}`, `https://www.youtube.com/watch?v=${STABLE_VIDEO}&t=10`, STABLE_VIDEO]
    for (const link of links) {
      const page = await world.run(async (mod, link) => (await mod('search.mjs')).Search.page(link), link)
      if (!page.videos.length) {
        await explainEmpty(world, `/watch?v=${STABLE_VIDEO}`)
      }
      expect(page.videos, `the video for ${link}`).toHaveLength(1)
      const [video] = page.videos
      expect(video.id).toBe(STABLE_VIDEO)
      expect(video.title).toMatch(/never gonna give you up/i)
      expect(video.channel).toBeTruthy()
      expect(video.duration).toBeGreaterThan(200)
    }
  })
})

test.describe('Playlists', () => {
  test('the built-in playlists still exist, with titles, pictures and songs', async ({ karaoke }) => {
    const world = await karaoke.world()
    const playlists = await world.run(async mod => {
      const { DEFAULT_PLAYLISTS } = await mod('playlists.mjs')
      // The seasonal ones too, whatever the time of year
      const source = await (await fetch(chrome.runtime.getURL('scripts/playlists.mjs'))).text()
      const seasonal = [...source.matchAll(/id: '([\w-]+)', season: '(\w+)'/g)].map(([, id, season]) => ({ id, label: season }))
      return [...DEFAULT_PLAYLISTS.map(id => ({ id, label: 'built-in' })), ...seasonal]
    })
    expect(playlists.length).toBeGreaterThanOrEqual(4)
    await expectPlaylistsWork(world, playlists)
  })

  test('the playlist for each language still exists, with titles, pictures and songs', async ({ karaoke }) => {
    const world = await karaoke.world()
    const playlists = await world.run(async mod => {
      const { LANGUAGE_PLAYLISTS } = await mod('playlists.mjs')
      return Object.entries(LANGUAGE_PLAYLISTS).map(([language, id]) => ({ id, label: language }))
    })
    expect(playlists.length).toBeGreaterThanOrEqual(10)
    // A language's that's gone is left out (see playlists.mjs), so people
    // using the extension in that language quietly get none of their own
    await expectPlaylistsWork(world, playlists)
  })

  test('a long playlist loads more songs (YouTube\'s internal API)', async ({ karaoke }) => {
    const world = await karaoke.world()
    const result = await world.run(async mod => {
      const { Search } = await mod('search.mjs')
      const { DEFAULT_PLAYLISTS } = await mod('playlists.mjs')
      // The longest of the built-in ones has well over a page of songs
      for (const id of DEFAULT_PLAYLISTS) {
        const found = await Search.playlist(id)
        if (found?.page.more) return { id, first: found.page.videos.length, next: await Search.more('browse', found.page.more) }
      }
      return null
    })
    expect(result, 'a built-in playlist with more than one page of songs').toBeTruthy()
    await expectGoodVideos(result.next.videos, 5)
  })

  test('finds playlists by searching', async ({ karaoke }) => {
    const world = await karaoke.world()
    const playlists = await world.run(async mod => (await mod('search.mjs')).Search.playlists('karaoke hits'))
    if (playlists.length < 3) await explainEmpty(world, '/results?search_query=karaoke+hits&sp=EgIQAw%253D%253D')
    expect(playlists.length, 'playlists found').toBeGreaterThanOrEqual(3)
    for (const playlist of playlists) {
      expect(playlist.id, JSON.stringify(playlist)).toMatch(/^[\w-]{10,}$/)
    }
    const complete = playlists.filter(playlist => playlist.title && playlist.image && /\d/.test(playlist.count ?? ''))
    expect(complete.length, 'playlists with a title, picture and count').toBeGreaterThanOrEqual(Math.ceil(playlists.length * 0.8))
  })
})

test.describe('YouTube\'s internal API', () => {
  test('the page\'s settings the API needs can be read', async ({ karaoke }) => {
    const config = await (await karaoke.world()).run(async mod => (await mod('youtube-api.mjs')).YouTubeApi.config())
    expect(config.clientVersion, 'INNERTUBE_CLIENT_VERSION').toMatch(/^\d+\.\d{8}\.\d+\.\d+$/)
    expect(config.hl).toBeTruthy()
    expect(config.gl).toBeTruthy()
    expect(config.loggedIn).toBe(false)
  })
})
