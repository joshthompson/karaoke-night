/**
 * Who a song's shown as being sung by: its singers, the guest who requested
 * it, or Somebody (see Singers.songLabel in extension/scripts/singers.mjs)
 *
 *   node --test tests/unit/singers.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Just enough of Chrome for the modules it imports to load
const noop = () => {}
globalThis.chrome = {
  runtime: { getManifest: () => ({ version: '0' }), id: 'test', getURL: path => path, onMessage: { addListener: noop } },
  storage: { onChanged: { addListener: noop }, local: { get: async () => ({}), set: async () => {} } },
  i18n: { getUILanguage: () => 'en', getMessage: key => key },
}
globalThis.BroadcastChannel = class { postMessage() {} close() {} }

const { Singers } = await import('../../extension/scripts/singers.mjs')

const picture = 'https://yt3.ggpht.com/remi=s88'
const song = (more = {}, requester = undefined) => /** @type {*} */ ({ id: 'i', name: '', video: { id: 'v', title: 'Song', requester }, ...more })

test('whoever was picked to sing it comes first, even for a request', () => {
  const item = song({ name: 'Jamie', request: true }, { name: 'Remi', picture })
  assert.equal(Singers.songLabel(item), 'Jamie')
  assert.equal(Singers.requester(item), null)
})

test('with nobody picked, it\'s the guest who asked for it', () => {
  const item = song({ request: true }, { name: 'Remi', picture })
  assert.equal(Singers.songLabel(item), 'Remi')
  assert.equal(Singers.requester(item).picture, picture)
})

test('it\'s Somebody when nobody knows who asked', () => {
  const somebody = Singers.label('')
  assert.equal(Singers.songLabel(song()), somebody)
  assert.equal(Singers.songLabel(song({ request: true })), somebody)
  // Their picture is known, but not their name
  const unnamed = song({ request: true }, { name: '', picture })
  assert.equal(Singers.songLabel(unnamed), somebody)
  assert.equal(Singers.requester(unnamed).picture, picture)
  // Queued again by the host, so it's not the guest's any more
  assert.equal(Singers.songLabel(song({}, { name: 'Remi', picture })), somebody)
})
