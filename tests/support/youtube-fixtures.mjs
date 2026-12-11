/**
 * YouTube's data, kept from runs of the YouTube check, so the extension's
 * reading of it (extension/scripts/youtube-data.mjs) can be tested in plain
 * Node on every commit (tests/unit/), against every layout it's met: some
 * people still get an older one, while YouTube tries a new one out.
 *
 * During data.spec.mjs, captureYouTubeData() keeps what YouTube sends the
 * extension. saveNewLayouts() writes each one whose layout (see signature)
 * none of tests/fixtures/ has to reports/fixtures/: to keep one, copy it
 * into tests/fixtures/ and commit it.
 *
 * Nothing here needs Playwright, so the Node tests can use it too.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  extractInitialData, extractPlayerResponse, firstContinuation,
  parsePlayerResponse, parsePlaylistPage, parsePlaylists, parseResults,
} from '../../extension/scripts/youtube-data.mjs'

/** Where the kept ones are */
export const FIXTURES_DIR = resolve(fileURLToPath(import.meta.url), '../../fixtures')

/** Where new ones go, from a run */
const NEW_DIR = resolve(fileURLToPath(import.meta.url), '../../reports/fixtures')

/**
 * @typedef {'search' | 'playlists' | 'playlist' | 'more' | 'watch'} YTKNFixtureKind
 */

/**
 * @typedef {Object} YTKNFixture
 * @property {YTKNFixtureKind} kind
 * @property {string} signature See signature()
 * @property {string} url What was asked for
 * @property {string} capturedAt
 * @property {any} expected What the extension read from it then (see expectations)
 * @property {any} data YouTube's data, trimmed (see trim)
 */

/**
 * Which kind of data an address gives, if it's one the extension reads
 * @param {string} url
 * @returns {YTKNFixtureKind | null}
 */
export function kindOf(url) {
  const { pathname, searchParams } = new URL(url)
  if (pathname === '/results') return /EgIQAw/.test(searchParams.get('sp') ?? '') ? 'playlists' : 'search'
  if (pathname === '/playlist') return 'playlist'
  if (/^\/youtubei\/v1\/(search|browse)$/.test(pathname)) return 'more'
  if (pathname === '/watch') return 'watch'
  return null
}

/**
 * YouTube's data in a response
 * @param {YTKNFixtureKind} kind
 * @param {string} body
 * @returns {any}
 */
export function dataOf(kind, body) {
  if (kind === 'more') {
    try {
      return JSON.parse(body)
    } catch {
      return null
    }
  }
  return kind === 'watch' ? extractPlayerResponse(body) : extractInitialData(body)
}

/**
 * What the extension reads from some data, as it reads it (see
 * youtube-data.mjs): the Node tests check it still reads at least this much
 * @param {YTKNFixtureKind} kind
 * @param {any} data
 * @param {string} url
 */
export function read(kind, data, url) {
  switch (kind) {
    case 'search':
      return { videos: parseResults(data), more: firstContinuation(data?.contents) }
    case 'more': {
      const items = data.onResponseReceivedActions ?? data.onResponseReceivedCommands ?? data
      return { videos: parseResults(items), more: firstContinuation(items) }
    }
    case 'playlist': {
      const found = parsePlaylistPage(new URL(url).searchParams.get('list'), data)
      return { info: found?.info ?? null, videos: found?.page.videos ?? [], more: found?.page.more ?? null }
    }
    case 'playlists':
      return { playlists: parsePlaylists(data) }
    case 'watch':
      return parsePlayerResponse(data)
  }
}

/**
 * How much the extension read, in numbers, to check against later
 * @param {YTKNFixtureKind} kind
 * @param {any} data
 * @param {string} url
 */
export function expectations(kind, data, url) {
  const found = read(kind, data, url)
  if (kind === 'watch') return { id: found.video?.id ?? null, titled: !!found.video?.title, duration: found.video?.duration ?? 0, live: found.live }
  if (kind === 'playlists') {
    return { playlists: found.playlists.length, titled: found.playlists.filter(playlist => playlist.title).length, counted: found.playlists.filter(playlist => /\d/.test(playlist.count ?? '')).length }
  }
  const videos = found.videos
  return {
    videos: videos.length,
    titled: videos.filter(video => video.title).length,
    timed: videos.filter(video => video.duration > 0).length,
    channels: videos.filter(video => video.channel).length,
    more: !!found.more,
    ...(kind === 'playlist' && { info: !!found.info?.title }),
  }
}

/**
 * The layout of some data: the kinds of YouTube's renderers and view models
 * on the way down to each video or playlist in it, whatever's in them. Two
 * searches for different things have the same layout; a new kind of card,
 * or a new shape of results, has a new one.
 * @param {YTKNFixtureKind} kind
 * @param {any} data
 * @returns {string}
 */
export function signature(kind, data) {
  const shapes = new Set()
  const visit = (node, path) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(child => visit(child, path))
    if (typeof node.videoId === 'string' || typeof node.contentId === 'string' || typeof node.playlistId === 'string') shapes.add(path.join('>'))
    for (const [key, value] of Object.entries(node)) {
      const named = /(?:Renderer|ViewModel|Model)$/.test(key) && !/^(?:accessibility|logging)/i.test(key)
      visit(value, named && path.at(-1) !== key ? [...path, key] : path)
    }
  }
  visit(kind === 'watch' ? data?.videoDetails && { videoDetails: data.videoDetails } : data, [])
  const shape = [...shapes].sort().join('\n')
  return createHash('sha1').update(`${kind}\n${shape}`).digest('hex').slice(0, 10)
}

/** Parts of YouTube's data the extension never reads, left out so fixtures stay small */
const DROPPED_KEYS = new Set([
  'trackingParams', 'clickTrackingParams', 'loggingDirectives', 'loggingContext', 'accessibility', 'accessibilityData',
  'responseContext', 'frameworkUpdates', 'topbar', 'streamingData', 'playbackTracking', 'storyboards', 'attestation',
  'heartbeatParams', 'playerConfig', 'adPlacements', 'adSlots', 'playerAds', 'annotations', 'captions', 'endscreen',
  'cards', 'messages', 'paidContentOverlay', 'adBreakHeartbeatParams', 'onResponseReceivedEndpoints', 'webPlayerActionsPorting',
  'commandMetadata', 'webCommandMetadata', 'playerParams', 'inlinePlayerData', 'itemPlayback', 'serviceEndpoint',
  'searchEndpoint', 'sendFeedbackAction', 'feedbackEndpoint', 'menu', 'contextualMenu', 'onShow', 'onHidden', 'onVisible',
  'impressionEndpoints', 'rendererContext',
])

/** Strings are cut to this long: what's read is short (ids, titles, lengths); what isn't, like tokens, needn't be whole */
const LONGEST_STRING = 120

/** Lists longer than this keep this many of their first items, and their last (where YouTube puts "more") */
const MOST_ITEMS = 20

/**
 * YouTube's data made small enough to keep: without DROPPED_KEYS anywhere
 * in it, long strings cut short, and long lists cut down. Adverts stay, as
 * reading them as songs is one of the ways to get YouTube's data wrong.
 * Expectations are taken from what's left (see saveNewLayouts).
 * @param {any} data
 * @returns {any}
 */
export function trim(data) {
  if (typeof data === 'string') return data.length > LONGEST_STRING ? data.slice(0, LONGEST_STRING) : data
  if (Array.isArray(data)) return (data.length > MOST_ITEMS + 1 ? [...data.slice(0, MOST_ITEMS), data.at(-1)] : data).map(trim)
  if (!data || typeof data !== 'object') return data
  return Object.fromEntries(Object.entries(data).filter(([key]) => !DROPPED_KEYS.has(key)).map(([key, value]) => [key, trim(value)]))
}

/**
 * Whether what's read from some trimmed data is what's read from all of it,
 * allowing for fewer of everything: nothing that was read is lost entirely
 * @param {Record<string, any>} full
 * @param {Record<string, any>} trimmed
 */
function readsAlike(full, trimmed) {
  return Object.keys(full).every(key => typeof full[key] === 'number' ? !(full[key] > 0) || trimmed[key] > 0 : full[key] === trimmed[key])
}

/**
 * The kept fixtures
 * @returns {YTKNFixture[]}
 */
export function loadFixtures() {
  let names = []
  try {
    names = readdirSync(FIXTURES_DIR).filter(name => name.endsWith('.json'))
  } catch {
    return []
  }
  return names.sort().map(name => ({ file: name, ...JSON.parse(readFileSync(join(FIXTURES_DIR, name), 'utf8')) }))
}

/**
 * Keeps what YouTube sends the extension on a page: search results,
 * playlists, more of a list, a video's watch page
 * @param {import('@playwright/test').Page} page
 * @returns {{ captured: () => Promise<{ kind: YTKNFixtureKind, url: string, body: string }[]> }}
 */
export function captureYouTubeData(page) {
  /** @type {Promise<any>[]} */
  const bodies = []
  page.on('response', response => {
    const request = response.request()
    if (!['fetch', 'xhr'].includes(request.resourceType()) || response.status() !== 200) return
    let kind
    try {
      kind = kindOf(response.url())
    } catch {
      return
    }
    if (!kind) return
    bodies.push(response.text().then(body => ({ kind, url: response.url(), body }), () => null))
  })
  return { captured: async () => (await Promise.all(bodies)).filter(Boolean) }
}

/**
 * Writes each response whose layout no kept fixture has to reports/fixtures/
 * @param {{ kind: YTKNFixtureKind, url: string, body: string }[]} captured
 * @returns {string[]} The files written
 */
export function saveNewLayouts(captured) {
  const known = new Set(loadFixtures().map(fixture => fixture.signature))
  const written = []
  for (const { kind, url, body } of captured) {
    const data = dataOf(kind, body)
    if (!data) continue
    const expected = expectations(kind, data, url)
    // Nothing read: that's for the check to fail on, not a layout to keep
    if ((expected.videos ?? expected.playlists ?? (expected.id ? 1 : 0)) === 0) continue
    const id = signature(kind, data)
    if (known.has(id)) continue
    known.add(id)
    mkdirSync(NEW_DIR, { recursive: true })
    const file = join(NEW_DIR, `${kind}-${id}.json`)
    // (Without anything in the address that could say who asked)
    const address = new URL(url)
    const trimmed = trim(data)
    const trimmedReads = expectations(kind, trimmed, url)
    // (If trimming loses something the extension reads, keep it all: a larger file, but a true one)
    const kept = readsAlike(expected, trimmedReads) ? { expected: trimmedReads, data: trimmed } : { expected, data }
    const fixture = { kind, signature: id, url: `${address.origin}${address.pathname}${address.search}`, capturedAt: new Date().toISOString(), ...kept }
    writeFileSync(file, `${JSON.stringify(fixture)}\n`)
    written.push(file)
  }
  return written
}
