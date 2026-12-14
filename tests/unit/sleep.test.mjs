/**
 * When a karaoke session goes to sleep: after two hours with no song, and
 * not while anything says it's being used (see extension/scripts/sleep.mjs)
 *
 *   node --test tests/unit/sleep.test.mjs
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
// (Node's own would keep the test running)
globalThis.BroadcastChannel = class { postMessage() {} close() {} }

const { Sleep, SLEEP_AFTER } = await import('../../extension/scripts/sleep.mjs')

const now = Date.UTC(2026, 11, 14, 23, 0)
const hours = n => n * 60 * 60 * 1000
const session = (more = {}) => ({ on: true, asleep: false, sessionStart: 0, sessionKeptAt: 0, awakeSince: 0, ...more })

test('it sleeps two hours after the last song', () => {
  assert.equal(SLEEP_AFTER, hours(2))
  assert.equal(Sleep.due(session(), now - hours(1.9), 0, now), false)
  assert.equal(Sleep.due(session(), now - hours(2.1), 0, now), true)
})

test('a song still playing, or a session just started, carried on or woken, keeps it awake', () => {
  const lastSong = now - hours(3)
  assert.equal(Sleep.due(session(), lastSong, now - 1000, now), false)
  assert.equal(Sleep.due(session({ sessionStart: now - hours(1) }), lastSong, 0, now), false)
  assert.equal(Sleep.due(session({ sessionKeptAt: now - hours(1) }), lastSong, 0, now), false)
  assert.equal(Sleep.due(session({ awakeSince: now - hours(1) }), lastSong, 0, now), false)
  assert.equal(Sleep.due(session({ awakeSince: now - hours(2.5) }), lastSong, 0, now), true)
})

test('only a session that is on and awake can go to sleep', () => {
  assert.equal(Sleep.due(session({ on: false }), 0, 0, now), false)
  assert.equal(Sleep.due(session({ asleep: true }), 0, 0, now), false)
  // Never a song, and nothing else to go by: asleep
  assert.equal(Sleep.due(session(), 0, 0, now), true)
})
