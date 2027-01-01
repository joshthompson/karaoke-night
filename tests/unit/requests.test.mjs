/**
 * Making tonight's requests playlist, when the page that's making it is left
 * partway: the next page carries on, and never makes a second playlist (see
 * extension/scripts/requests.mjs)
 *
 *   node --test tests/unit/requests.test.mjs
 */
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'

// Just enough of Chrome, and of YouTube's page, for it to run
const noop = () => {}
const stored = {}
globalThis.chrome = {
  runtime: { getManifest: () => ({ version: '0' }), id: 'test', getURL: path => path, onMessage: { addListener: noop } },
  storage: {
    onChanged: { addListener: noop },
    local: {
      get: async key => (typeof key === 'string' ? { [key]: stored[key] } : { ...stored }),
      set: async items => void Object.assign(stored, items),
    },
  },
  i18n: { getUILanguage: () => 'en', getMessage: key => key },
}
globalThis.BroadcastChannel = class { postMessage() {} close() {} }
globalThis.window = /** @type {*} */ ({ location: new URL('https://www.youtube.com/') })
globalThis.document = /** @type {*} */ ({
  cookie: 'SAPISID=test',
  querySelectorAll: () => [],
  scripts: [{ textContent: 'ytcfg.set({"INNERTUBE_CLIENT_VERSION":"2","LOGGED_IN":true})' }],
})
// (The cover needs a canvas: without one it's left off, as when YouTube won't take it)
console.log = noop

const LINK = 'https://www.youtube.com/playlist?list=PLone&jct=abc'
const ANSWERS = {
  'playlist/get_add_to_playlist': { createPlaylistParamsCollaborationEnabled: 'on' },
  'playlist/create': { playlistId: 'PLone', actions: [{ showEngagementPanelEndpoint: { identifier: { tag: 'PAplaylist_collaborate' }, globalConfiguration: { params: 'p' } } }] },
  get_panel: { collaborationInviteLink: LINK },
  'playlist/delete': {},
}
/** @type {string[]} */
let calls = []
/** @type {Record<string, Promise<any>>} Answers held back, by endpoint */
let held = {}
globalThis.fetch = /** @type {*} */ (async url => {
  const endpoint = String(url).match(/youtubei\/v1\/([^?]+)/)?.[1]
  calls.push(endpoint)
  await held[endpoint]
  return { ok: endpoint in ANSWERS, status: endpoint in ANSWERS ? 200 : 500, json: async () => ANSWERS[endpoint] }
})
const count = endpoint => calls.filter(call => call === endpoint).length
/** Holds back an endpoint's answer till it's let go */
const hold = endpoint => {
  let letGo
  held[endpoint] = new Promise(resolve => { letGo = resolve })
  return letGo
}
const until = async check => {
  while (!await check()) await new Promise(resolve => setTimeout(resolve, 2))
}

const { State } = await import('../../extension/scripts/state.mjs')
let pages = 0
/** Each page has the module afresh, as after it's loaded again */
const page = async () => (await import(`../../extension/scripts/requests.mjs?page=${++pages}`)).Requests

beforeEach(async () => {
  calls = []
  held = {}
  await State.save({ ...State.Default, on: true, requests: true })
})

test('it\'s made in one go, with the steps in the state on the way', async () => {
  const requests = await page()
  const letGo = hold('get_panel')
  const making = requests.make()
  await until(() => count('get_panel'))
  assert.equal(requests.making(await State.load()), 2)
  letGo()
  await making
  const state = await State.load()
  assert.equal(state.requestsPlaylist, 'PLone')
  assert.equal(state.requestsLink, LINK)
  assert.equal(state.requestsMaking, null)
  assert.equal(count('playlist/delete'), 0)
})

test('left while YouTube makes it: leaving waits to hear which it is, and the next page does the rest', async () => {
  const first = await page()
  const letGo = hold('playlist/create')
  const making = first.make()
  await until(() => count('playlist/create'))
  let left = false
  const leaving = first.beforeLeaving().then(() => { left = true })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(left, false)
  letGo()
  await Promise.all([leaving, making])
  assert.equal((await State.load()).requestsMaking.id, 'PLone')
  assert.equal(count('get_panel'), 0)

  await (await page()).carryOn()
  assert.equal((await State.load()).requestsPlaylist, 'PLone')
  assert.equal(count('playlist/create'), 1)
  assert.equal(count('playlist/delete'), 0)
})

test('left after it\'s made: nothing\'s deleted, and the next page does the rest', async () => {
  const first = await page()
  const letGo = hold('get_panel')
  const making = first.make()
  await until(() => count('get_panel'))
  await first.beforeLeaving()
  letGo()
  await making
  assert.equal((await State.load()).requestsPlaylist, '')

  await (await page()).carryOn()
  assert.equal((await State.load()).requestsPlaylist, 'PLone')
  assert.equal(count('playlist/create'), 1)
  assert.equal(count('playlist/delete'), 0)
})

test('about to be left, but the page stays after all: it carries on itself', async () => {
  const requests = await page()
  const letGo = hold('get_panel')
  const making = requests.make()
  await until(() => count('get_panel'))
  await requests.beforeLeaving()
  letGo()
  await making
  await requests.carryOn()
  assert.equal((await State.load()).requestsPlaylist, 'PLone')
  assert.equal(count('playlist/create'), 1)
})

test('the night ends while it\'s being made: it\'s deleted, not finished', async () => {
  const requests = await page()
  const letGo = hold('get_panel')
  const making = requests.make()
  await until(() => count('get_panel'))
  await State.update({ on: false, ...requests.ended(await State.load()) })
  letGo()
  await making
  const state = await State.load()
  assert.equal(state.requestsPlaylist, '')
  assert.equal(state.requestsMaking, null)
  assert.equal(count('playlist/delete'), 1)
  assert.equal(requests.status(), null)
})

test('one left long ago is deleted, and another isn\'t made without being asked for', async () => {
  await State.update({ requestsMaking: { startedAt: Date.now() - 60 * 60 * 1000, step: 2, id: 'PLold' } })
  const requests = await page()
  assert.equal(requests.making(await State.load()), null)
  await requests.carryOn()
  const state = await State.load()
  assert.deepEqual([state.requestsMaking, state.requestsPlaylist, state.requestsToDelete], [null, '', []])
  assert.deepEqual(calls, ['playlist/delete'])
})

test('with nothing left partway, a page opening does nothing', async () => {
  await (await page()).carryOn()
  assert.deepEqual(calls, [])
})

test('when YouTube won\'t, it says so, and nothing\'s left half made', async () => {
  const requests = await page()
  const panel = ANSWERS.get_panel
  ANSWERS.get_panel = {}
  await requests.make()
  ANSWERS.get_panel = panel
  const state = await State.load()
  assert.equal(requests.status(), 'failed')
  assert.deepEqual([state.requestsMaking, state.requestsPlaylist], [null, ''])
  assert.equal(count('playlist/delete'), 1)
})
