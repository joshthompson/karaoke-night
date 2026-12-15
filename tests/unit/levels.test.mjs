// The equaliser's bars, from a band's level, its peak and its trough (see levels.mjs)
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { barLevel } = await import('../../extension/scripts/levels.mjs')

test('a song that\'s loud all the time still uses most of the bars\' height', () => {
  // Between 200 and 240 of 255, peaking at 245: once the bars were 0.67 to 0.96
  assert.equal(barLevel(200, 245, 195), 0.19)
  assert.equal(barLevel(220, 245, 195), 0.47)
  assert.equal(barLevel(240, 245, 195), 0.88)
  assert.equal(barLevel(245, 245, 195), 1)
})

test('a quiet song with plenty going on, as before (nearly)', () => {
  assert.equal(barLevel(100, 200, 0), 0.25)
  assert.equal(barLevel(100, 200, 40), 0.16)
})

test('a steady sound doesn\'t make the bars twitch: the range is never too narrow', () => {
  // The trough's caught up with the peak
  assert.equal(barLevel(238, 240, 238), 0.9)
  assert.equal(barLevel(230, 240, 238), 0.56)
})

test('quieter than the bottom is the bottom', () => {
  assert.equal(barLevel(50, 245, 195), 0)
})
