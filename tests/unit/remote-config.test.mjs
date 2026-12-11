/**
 * The fixes for YouTube's changes on the website (site/youtube.json, see
 * extension/scripts/remote-config.mjs): only what passes the checks is
 * used, and the file in the repo, which the Pages workflow publishes,
 * passes them.
 *
 *   node --test tests/unit/
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isSafeSelector, NUMBERS, sanitize, SWITCHES } from '../../extension/scripts/remote-config.mjs'
import { LISTS, WAYS } from '../../extension/scripts/youtube-dom.mjs'

const file = JSON.parse(readFileSync(new URL('../../site/youtube.json', import.meta.url), 'utf8'))

test('the website\'s file is in the format the extension reads', () => {
  assert.equal(file.version, 1)
  const clean = sanitize(file)
  // Everything in it passes: nothing in it is quietly ignored
  for (const [name, list] of Object.entries(file.selectors ?? {})) {
    assert.ok(name in WAYS || name in LISTS || ['menuLists', 'menuItems'].includes(name), `"${name}" isn't one of youtube-dom.mjs's things`)
    assert.deepEqual(clean.selectors[name], list, `every selector for ${name} passes`)
  }
  for (const [name, value] of Object.entries(file.numbers ?? {})) {
    assert.equal(clean.numbers[name], value, `${name} is in its range (${JSON.stringify(NUMBERS[name])})`)
  }
  for (const feature of Object.keys(file.off ?? {})) assert.ok(SWITCHES.includes(feature), `"${feature}" is a feature that can be turned off`)
})

test('only selectors, numbers in range and known switches get through', () => {
  const clean = sanitize({
    version: 1,
    selectors: {
      watchPlayer: ['ytd-player#ytd-player', 42, '', 'a { color: red }', 'x'.repeat(400)],
      'not a name': ['div'],
      videoTitle: 'h1',
    },
    numbers: { stuckAfter: 60000, skipAfter: 1, failsBeforeWaiting: '3', unknown: 5 },
    off: { preview: true, menuItems: 'yes', everything: true },
  })
  assert.deepEqual(clean.selectors, { watchPlayer: ['ytd-player#ytd-player'] })
  assert.deepEqual(clean.numbers, { stuckAfter: 60000 })
  assert.deepEqual(clean.off, { preview: true })
})

test('a file in another format is ignored', () => {
  assert.deepEqual(sanitize({ version: 2, numbers: { stuckAfter: 60000 } }), { selectors: {}, numbers: {}, off: {} })
  assert.deepEqual(sanitize(null), { selectors: {}, numbers: {}, off: {} })
  assert.deepEqual(sanitize('{"version":1}'), { selectors: {}, numbers: {}, off: {} })
})

test('no braces in a selector, so it can\'t end a CSS rule', () => {
  assert.equal(isSafeSelector('#movie_player .ytp-error'), true)
  assert.equal(isSafeSelector('div } body { display: none'), false)
})
