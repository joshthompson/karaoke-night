/**
 * One screen: how wide its drawer is beside the song, and which keys are its
 * shortcuts (see extension/scripts/one-screen.mjs)
 *
 *   node --test tests/unit/one-screen.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Just enough of Chrome and the page for the modules it imports to load
const noop = () => {}
globalThis.chrome = {
  runtime: { getManifest: () => ({ version: '0' }), id: 'test', getURL: path => path, onMessage: { addListener: noop } },
  storage: { onChanged: { addListener: noop }, local: { get: async () => ({}), set: async () => {} } },
  i18n: { getUILanguage: () => 'en', getMessage: () => '' },
}
// (Node's own would keep the test running)
globalThis.BroadcastChannel = class { postMessage() {} close() {} }
globalThis.document = { addEventListener: noop, querySelectorAll: () => [], documentElement: { classList: { toggle: noop, remove: noop }, style: { setProperty: noop } } }
/** @type {Record<string, (event: any) => void>} The page's own listeners, to press keys with */
const onWindow = {}
globalThis.window = { addEventListener: (type, listener) => { onWindow[type] = listener }, innerWidth: 1920, location: { hash: '' }, matchMedia: () => ({ matches: false, addEventListener: noop }) }
globalThis.sessionStorage = { getItem: () => null, setItem: noop, removeItem: noop }

const { drawerWidth, drawerMax, DRAWER_MIN, shortcutFor } = await import('../../extension/scripts/one-screen.mjs')
const { Config } = await import('../../extension/scripts/config.mjs')

test('the drawer takes about 30% of the screen, from 360 to 480 pixels', () => {
  assert.equal(drawerWidth(1280), 384)
  assert.equal(drawerWidth(1000), 360)
  assert.equal(drawerWidth(1920), 480)
  assert.equal(drawerWidth(3840), 480)
})

test('in a window too narrow to share, the drawer covers the song', () => {
  assert.equal(drawerWidth(700), 700)
  assert.equal(drawerWidth(759), 759)
  assert.equal(drawerWidth(760), 360)
})

test('made wider or narrower with its handle: from 320 pixels to 60% of the screen', () => {
  assert.equal(drawerWidth(1280, 600), 600)
  assert.equal(drawerWidth(1280, 100), DRAWER_MIN)
  assert.equal(drawerWidth(1280, 1200), 768)
  assert.equal(drawerMax(1280), 768)
  // The same width, in a smaller window, is kept to that window's 60%
  assert.equal(drawerWidth(900, 700), 540)
  // 0 is the usual width
  assert.equal(drawerWidth(1280, 0), 384)
})

test('however wide it was made, it covers the song in a window too narrow to share', () => {
  assert.equal(drawerWidth(700, 400), 700)
})

test('the shortcuts', () => {
  assert.equal(shortcutFor({ key: ' ' }), 'play')
  assert.equal(shortcutFor({ key: 'k' }), 'play')
  assert.equal(shortcutFor({ key: 'N' }), 'next')
  assert.equal(shortcutFor({ key: '/' }), 'search')
  assert.equal(shortcutFor({ key: 'q' }), 'queue')
  assert.equal(shortcutFor({ key: 'Escape' }), 'close')
  assert.equal(shortcutFor({ key: 'x' }), null)
})

test('a key with Ctrl, ⌘ or Alt is the browser\'s, not a shortcut', () => {
  assert.equal(shortcutFor({ key: 'q', metaKey: true }), null)
  assert.equal(shortcutFor({ key: 'n', ctrlKey: true }), null)
  assert.equal(shortcutFor({ key: ' ', altKey: true }), null)
})

/**
 * A key pressed or let go, in one screen
 * @param {'keydown' | 'keyup'} type
 * @param {string} key
 * @param {string} code
 * @param {string=} inside What it's in, e.g. 'input': matches selectors with that in them
 * @returns {boolean} Did YouTube get it
 */
function press(type, key, code, inside) {
  let reached = true
  const target = Object.assign(new Element(), { closest: selector => inside && selector.split(/[\s,]+/).includes(inside) ? {} : null })
  onWindow[type]?.({ key, code, target, defaultPrevented: false, repeat: false, preventDefault: noop, stopImmediatePropagation: () => { reached = false } })
  return reached
}

test('YouTube gets neither the press nor the release of a shortcut (it plays or pauses when space is let go)', t => {
  globalThis.Element = class {}
  const { getItem } = sessionStorage
  const { querySelector } = document
  // (This tab's the Player, as one screen)
  sessionStorage.getItem = key => [Config.PLAYER_TAB_STORAGE_KEY, Config.ONE_SCREEN_STORAGE_KEY].includes(key) ? '1' : null
  document.querySelector = () => null
  t.after(() => {
    sessionStorage.getItem = getItem
    document.querySelector = querySelector
  })

  assert.equal(press('keydown', ' ', 'Space'), false)
  assert.equal(press('keyup', ' ', 'Space'), false)
  // Only the release of what was pressed: the next is its own
  assert.equal(press('keyup', ' ', 'Space'), true)
  // Not a shortcut, or typed: left alone, both ways
  assert.equal(press('keydown', 'm', 'KeyM'), true)
  assert.equal(press('keyup', 'm', 'KeyM'), true)
  assert.equal(press('keydown', ' ', 'Space', 'input'), true)
  assert.equal(press('keyup', ' ', 'Space', 'input'), true)
  // Let go in another window, so never seen here: typing after isn't held back
  assert.equal(press('keydown', ' ', 'Space'), false)
  assert.equal(press('keydown', ' ', 'Space', 'input'), true)
  assert.equal(press('keyup', ' ', 'Space', 'input'), true)
})
