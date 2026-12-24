/**
 * Single screen mode (extension/scripts/one-screen.mjs), on YouTube's own
 * watch page: its keyboard shortcuts, where YouTube has shortcuts of its own
 * on the same keys.
 */
import { test, expect } from '../support/fixtures.mjs'
import { Night, VIDEOS } from '../support/night.mjs'

test('Single screen mode: space and K pause the song and carry on, once for each press', async ({ karaoke }) => {
  const night = await Night.start(karaoke, { titleCards: false })
  const item = await night.queueVideo(VIDEOS.long)
  const page = night.kiosk
  // (Another address, not just another hash, so the page loads again)
  await page.goto('https://www.youtube.com/?one#ytkn-one')
  night.player = page
  night.playerWorld = await karaoke.world(page)
  await night.untilPlaying(item)

  /** @type {Record<string, () => Promise<void>>} */
  const focuses = {
    'nothing focused': () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur()),
    'YouTube\'s player focused': () => page.evaluate(() => document.querySelector('#movie_player').focus()),
    'the bar\'s play button focused': () => page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.ytkn-one-bar [ytkn-action=play]')).focus()),
  }
  let paused = false
  for (const [name, focus] of Object.entries(focuses)) {
    for (const key of [' ', 'k']) {
      for (const _ of ['pause', 'play']) {
        await focus()
        // (Held a moment, as a finger does: YouTube acts on space when it's let go)
        await page.keyboard.press(key, { delay: 80 })
        paused = !paused
        // (Long enough for YouTube to undo it, if it's going to)
        await page.waitForTimeout(1000)
        expect((await night.playerNow()).paused, `${paused ? 'paused' : 'playing'} after "${key}", ${name}`).toBe(paused)
      }
    }
  }
})
