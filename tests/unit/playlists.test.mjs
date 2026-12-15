/**
 * The playlists in Karaoke Controls' search panel at each time of year, and
 * in each language (see extension/scripts/playlists.mjs)
 *
 *   node --test tests/unit/playlists.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Just enough of Chrome for the modules it imports to load
const noop = () => {}
globalThis.chrome = {
  runtime: { getManifest: () => ({ version: '0' }), id: 'test', getURL: path => path, onMessage: { addListener: noop } },
  storage: { onChanged: { addListener: noop }, local: { get: async () => ({}), set: async () => {} } },
  i18n: { getUILanguage: () => 'en', getMessage: () => '' },
}
globalThis.BroadcastChannel = class { postMessage() {} close() {} }

const { Playlists } = await import('../../extension/scripts/playlists.mjs')

const VALENTINES = 'PLPnYnrYl7-6y5eGJpb_8INJC2IBFZbpUp'
const VALENTINES_HINDI = 'PLiNOWmcC25BnhHEJ8Ejl1UBIvIqExs7DE'
const seasonal = (date, language = 'en', state = {}) =>
  Playlists.shown(/** @type {*} */ ({ playlists: [], ...state }), date, language).filter(playlist => playlist.season)

test("Valentine's playlist from 10 to 18 February", () => {
  assert.deepEqual(seasonal(new Date(2027, 1, 9)), [])
  assert.deepEqual(seasonal(new Date(2027, 1, 10)), [{ id: VALENTINES, season: 'seasonValentines' }])
  assert.deepEqual(seasonal(new Date(2027, 1, 18)), [{ id: VALENTINES, season: 'seasonValentines' }])
  assert.deepEqual(seasonal(new Date(2027, 1, 19)), [])
})

test("in Hindi, the Hindi one in its place", () => {
  assert.deepEqual(seasonal(new Date(2027, 1, 14), 'hi'), [{ id: VALENTINES_HINDI, season: 'seasonValentines' }])
})

test('a removed one stays away', () => {
  assert.deepEqual(seasonal(new Date(2027, 1, 14), 'hi', { hiddenPlaylists: [VALENTINES_HINDI] }), [])
  assert.deepEqual(seasonal(new Date(2027, 1, 14), 'en', { hiddenPlaylists: [VALENTINES_HINDI] }), [{ id: VALENTINES, season: 'seasonValentines' }])
})
