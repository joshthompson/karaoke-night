/**
 * The extension's reading of YouTube's data (extension/scripts/youtube-data.mjs),
 * in plain Node, in milliseconds, on every commit: against every layout of
 * YouTube's data the YouTube check has met (tests/fixtures/, see
 * support/youtube-fixtures.mjs), so a change can't break the reading of an
 * older layout some people still get. And the fiddly parts, on their own.
 *
 *   node --test tests/unit/
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  durationSeconds, extractInitialData, extractJson, firstContinuation, hasUnreadVideos,
  parseCollaborators, parsePlayerResponse, parsePlaylistPage, parseResults, pictureKey, text, viewCount,
} from '../../extension/scripts/youtube-data.mjs'
import { expectations, loadFixtures, read } from '../support/youtube-fixtures.mjs'

const VIDEO_ID = /^[\w-]{11}$/

const fixtures = loadFixtures()

test('there are fixtures of YouTube\'s data to check against', () => {
  assert.ok(fixtures.length > 0, 'tests/fixtures/ is empty: run the YouTube check and copy reports/fixtures/ in')
})

for (const fixture of fixtures) {
  test(`reads ${fixture.file} as well as when it was kept (${fixture.capturedAt.slice(0, 10)})`, () => {
    const found = read(fixture.kind, fixture.data, fixture.url)
    const now = expectations(fixture.kind, fixture.data, fixture.url)
    const then = fixture.expected
    if (fixture.kind === 'watch') {
      assert.equal(now.id, then.id, 'the video\'s ID')
      assert.ok(now.id === null || VIDEO_ID.test(now.id))
      assert.equal(now.titled, then.titled, 'its title')
      assert.equal(now.duration, then.duration, 'its length')
      assert.equal(now.live, then.live, 'whether it\'s live')
      return
    }
    if (fixture.kind === 'playlists') {
      assert.ok(now.playlists >= then.playlists, `playlists: ${now.playlists}, was ${then.playlists}`)
      assert.ok(now.titled >= then.titled, `with titles: ${now.titled}, was ${then.titled}`)
      assert.ok(now.counted >= then.counted, `with counts: ${now.counted}, was ${then.counted}`)
      for (const playlist of found.playlists) assert.match(playlist.id, /^[\w-]{10,}$/)
      return
    }
    assert.ok(now.videos >= then.videos, `videos: ${now.videos}, was ${then.videos}`)
    assert.ok(now.titled >= then.titled, `with titles: ${now.titled}, was ${then.titled}`)
    assert.ok(now.timed >= then.timed, `with lengths: ${now.timed}, was ${then.timed}`)
    assert.ok(now.channels >= then.channels, `with channels: ${now.channels}, was ${then.channels}`)
    if (then.more) assert.ok(now.more, 'a token for more')
    if (then.info) assert.ok(now.info, 'the playlist\'s title')
    for (const video of found.videos) {
      assert.match(video.id, VIDEO_ID)
      assert.equal(video.url, `/watch?v=${video.id}`)
      assert.ok(Number.isFinite(video.duration) && video.duration >= 0)
    }
  })

  test(`${fixture.file} is a layout of its own`, () => {
    // (The signature is of all YouTube sent; what's kept is trimmed, so it's checked by name)
    assert.equal(fixture.file, `${fixture.kind}-${fixture.signature}.json`)
    const twins = fixtures.filter(other => other.signature === fixture.signature)
    assert.equal(twins.length, 1, `the same layout as ${twins.map(other => other.file).join(', ')}`)
  })
}

test('finds ytInitialData by its braces, whatever follows it', () => {
  const html = '<script>var ytInitialData = {"a":"};</script>","b":{"c":[1,2]}};window.other = 1;</script>'
  assert.deepEqual(extractInitialData(html), { a: '};</script>', b: { c: [1, 2] } })
  assert.deepEqual(extractInitialData('<script>window["ytInitialData"] = {"x":"\\"}"};</script>'), { x: '"}' })
  assert.equal(extractInitialData('<html>no data</html>'), null)
  assert.equal(extractJson('var x = {"broken": ', /var x = /), null)
})

/**
 * The ways YouTube puts ytInitialData in its pages. Which one someone gets
 * can differ from visitor to visitor, so all of them have to work.
 * @type {Record<string, (json: string) => string>}
 */
const PAGES = {
  'in a script': json => `<script nonce="n">var ytInitialData = ${json};</script>`,
  'on window': json => `<script nonce="n">window["ytInitialData"] = ${json};</script>`,
  // (Since December 2026. The script after it is YouTube's own, reading it.)
  'in an element of its own': json => `<script id="yt-initial-data" type="application/json" nonce="n">${json}</script>`
    + '<script nonce="n">var ytDataEl = document.getElementById(\'yt-initial-data\'); if (ytDataEl) {try {window[\'ytInitialData\'] = JSON.parse(ytDataEl.textContent);} catch (e) {}}</script>',
}

for (const [where, page] of Object.entries(PAGES)) {
  test(`finds ytInitialData ${where}, for every layout of search results and playlists`, () => {
    const kept = fixtures.filter(fixture => ['search', 'playlists', 'playlist'].includes(fixture.kind))
    assert.ok(kept.length > 0)
    for (const { file, data } of kept) {
      const html = `<html><script>ytcfg.set({"a":1});</script>${page(JSON.stringify(data).replaceAll('<', '\\u003c'))}</html>`
      assert.deepEqual(extractInitialData(html), data, file)
    }
  })
}

test('finds ytInitialData\'s own element however its attributes are written, and only that element', () => {
  assert.deepEqual(extractInitialData('<script type="application/json" id=\'yt-initial-data\'>\n {"a":"}"}\n</script>'), { a: '}' })
  assert.deepEqual(extractInitialData('<script id=yt-initial-data>{"a":1}</script>'), { a: 1 })
  assert.equal(extractInitialData('<script id="yt-initial-data-2">{"a":1}</script>'), null)
  assert.equal(extractInitialData('<script data-id="yt-initial-data">{"a":1}</script>'), null)
  assert.equal(extractInitialData('<script id="yt-initial-data"></script>'), null)
  // An empty or broken one of either doesn't stop the other being read
  assert.deepEqual(extractInitialData('<script>var ytInitialData = null;</script><script id="yt-initial-data">{"a":1}</script>'), { a: 1 })
  assert.deepEqual(extractInitialData('<script id="yt-initial-data"></script><script>var ytInitialData = {"a":1};</script>'), { a: 1 })
})

test('reads lengths and YouTube\'s text', () => {
  assert.equal(durationSeconds('3:05'), 185)
  assert.equal(durationSeconds('1:02:03'), 3723)
  assert.equal(text({ simpleText: 'a' }), 'a')
  assert.equal(text({ runs: [{ text: 'a' }, { text: 'b' }] }), 'ab')
  assert.equal(text({ content: 'c' }), 'c')
  assert.equal(text(null), '')
})

test('reads videos in either of YouTube\'s layouts, and skips the rest', () => {
  const data = {
    contents: [
      { videoRenderer: { videoId: 'aaaaaaaaaaa', title: { runs: [{ text: 'One' }] }, lengthText: { simpleText: '3:00' }, ownerText: { runs: [{ text: 'Them' }] } } },
      // Live: no length
      { videoRenderer: { videoId: 'bbbbbbbbbbb', title: { simpleText: 'Live' } } },
      { reelShelfRenderer: { items: [{ videoRenderer: { videoId: 'ccccccccccc', lengthText: { simpleText: '0:30' } } }] } },
      {
        lockupViewModel: {
          contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
          contentId: 'ddddddddddd',
          contentImage: { thumbnailViewModel: { overlays: [{ badge: { text: '4:01' } }] } },
          metadata: { lockupMetadataViewModel: { title: { content: 'Two' } } },
        },
      },
      { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentId: 'PLxxxxxxxxxx' } },
      { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'more-please' } } } },
    ],
  }
  const videos = parseResults(data)
  assert.deepEqual(videos.map(video => [video.id, video.title, video.duration]), [['aaaaaaaaaaa', 'One', 180], ['ddddddddddd', 'Two', 241]])
  assert.equal(videos[0].channel, 'Them')
  assert.equal(firstContinuation(data.contents), 'more-please')
  assert.equal(hasUnreadVideos(data), false)
  // Videos in a shape it doesn't know: a sign YouTube's changed (see YouTubeChanges)
  assert.equal(hasUnreadVideos({ contents: [{ newVideoThing: { videoId: 'eeeeeeeeeee' } }] }), true)
  assert.equal(hasUnreadVideos({ contents: [{ messageRenderer: { text: 'No results' } }] }), false)
})

test('reads a watch page\'s video, and says when it\'s live or refused', () => {
  const details = { videoId: 'aaaaaaaaaaa', title: 'One', author: 'Them', lengthSeconds: '213' }
  assert.deepEqual(parsePlayerResponse({ videoDetails: details, playabilityStatus: { status: 'OK' } }).video?.duration, 213)
  assert.equal(parsePlayerResponse({ videoDetails: { ...details, isLive: true }, playabilityStatus: { status: 'OK' } }).live, true)
  assert.equal(parsePlayerResponse({ playabilityStatus: { status: 'ERROR' } }).video, null)
  assert.equal(parsePlayerResponse({ playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you\'re human' } }).status, 'LOGIN_REQUIRED')
})

test('reads how many views a video has, in any language YouTube writes it in', () => {
  const cases = {
    '57,960,703 views': 57960703, '1.234.567 visualizzazioni': 1234567, '57 960 703 vues': 57960703,
    '1 234 567 vues': 1234567, '5,796万 回視聴': 57960000, '1845812404': 1845812404,
    // YouTube's short way: roughly
    '57M views': 57e6, '1.5K views': 1500, '10 Mio.': 1e7, '1,2 k': 1200, '3,4 млн просмотров': 3.4e6,
    '15万回視聴': 150000, '845 mil visualizaciones': 845000, '1,2 Md de vues': 1.2e9, '2.3 lakh views': 230000,
    '1,2 tỷ lượt xem': 1.2e9, '1 view': 1,
    // No number, or one it can't be sure of
    'No views': undefined, '1,2 zillion views': undefined,
  }
  for (const [words, views] of Object.entries(cases)) assert.equal(viewCount(words), views, words)
})

test('reads the views of the videos in search results, in every layout', () => {
  for (const fixture of fixtures.filter(fixture => fixture.kind === 'search')) {
    const { videos } = read(fixture.kind, fixture.data, fixture.url)
    assert.ok(videos.every(video => Number.isFinite(video.views)), fixture.file)
  }
})

// The shapes of a requests playlist's page and its Collaborate panel, as
// YouTube sent them in December 2026 (the people made up)
const picture = (id, size) => `https://yt3.ggpht.com/ytc/${id}=s${size}-c-k-c0x00ffffff-no-rj`
const avatar = id => ({ avatarViewModel: { image: { sources: [48, 88, 176].map(size => ({ url: picture(id, size), width: size, height: size })) } } })
const song = (videoId, by) => ({
  playlistVideoRenderer: {
    videoId, title: { runs: [{ text: `Song ${videoId}` }] }, lengthText: { simpleText: '3:07' },
    shortBylineText: { runs: [{ text: 'Sing King' }] },
    thumbnailOverlays: by ? [{ thumbnailOverlayAvatarStackViewModel: { avatarStack: { avatarStackViewModel: { avatars: [avatar(by)] } } } }] : [],
  },
})
const requestsPage = {
  metadata: { playlistMetadataRenderer: { title: 'Karaoke Night Requests - 14 Dec 2026' } },
  header: { pageHeaderRenderer: { content: { pageHeaderViewModel: { metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ avatarStack: { avatarStackViewModel: {
    text: { content: 'by Jamie and 1 other' },
    rendererContext: { commandContext: { onTap: { innertubeCommand: { showEngagementPanelEndpoint: {
      identifier: { tag: 'PAplaylist_collaborate' },
      globalConfiguration: { params: 'panel-params' },
    } } } } },
  } } }] }] } } } } } },
  contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
    { itemSectionRenderer: { contents: [{ playlistVideoListRenderer: { contents: [song('aaaaaaaaaaa', 'jamie'), song('bbbbbbbbbbb', 'remi')] } }] } },
    // YouTube's suggestions to add, on the owner's own playlist: not in it
    { itemSectionRenderer: { contents: [song('ccccccccccc')] } },
  ] } } } }] } },
}

test('reads who added each song to a playlist guests add to, and only the playlist\'s own songs', () => {
  const { page } = parsePlaylistPage('PLx', requestsPage)
  assert.deepEqual(page.videos.map(video => video.id), ['aaaaaaaaaaa', 'bbbbbbbbbbb'])
  assert.equal(page.videos[0].addedBy, picture('jamie', 88))
  assert.deepEqual(page.collaborate, { panelId: 'PAplaylist_collaborate', params: 'panel-params' })
})

test('reads the names and pictures of the people adding to a playlist, to match its songs', () => {
  const person = (name, id) => ({ contentListItemViewModel: { title: { content: name }, avatar: avatar(id) } })
  const panel = { content: { engagementPanelSectionListRenderer: { content: { playlistCollaborationViewModel: {
    playlistCollaborators: [person('Jamie', 'jamie'), person('Remi', 'remi')],
  } } } } }
  const people = parseCollaborators(panel)
  assert.deepEqual(people.map(person => person.name), ['Jamie', 'Remi'])
  // The same picture at the panel's size and the song's
  assert.equal(pictureKey(people[1].picture), pictureKey(picture('remi', 48)))
  // Anything that isn't one of YouTube's pictures of people isn't kept
  assert.deepEqual(parseCollaborators({ content: { playlistCollaborators: [{ contentListItemViewModel: {
    title: { content: 'Link' }, avatar: { avatarViewModel: { image: { sources: [{ url: 'javascript:alert(1)' }] } } },
  } }] } }), [])
})
