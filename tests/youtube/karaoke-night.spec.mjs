/**
 * A whole karaoke night, as the host runs it: Karaoke Controls in one tab,
 * the Player in its own window. Search, queue two songs, open the Player,
 * then check each song is introduced and played full screen with nothing
 * of YouTube's on top, follows the speed and key from Karaoke Controls,
 * shows in the preview, can be paused and skipped, and moves on by itself
 * at the end.
 *
 * This is where YouTube's watch page and its player matter most: the
 * Player drives YouTube's own player (player.mjs), finds it by its
 * elements, holds back YouTube's autoplay, waits out adverts and moves
 * between songs without reloading.
 */
import { test, expect } from '../support/fixtures.mjs'
import { Night, VIDEOS } from '../support/night.mjs'

/** @typedef {import('@playwright/test').Page} Page */

test('A karaoke night: from search to the end of the queue', async ({ karaoke }) => {
  test.setTimeout(8 * 60 * 1000)
  /** @type {Night} */
  let night
  await test.step('open Karaoke Controls', async () => {
    // The intro card on, without the spoken announcement (quicker)
    night = await Night.start(karaoke, { titleCards: true })
    // Before anyone searches, it shows popular karaoke songs
    await expect(night.kiosk.locator('.ytkn-kiosk-results [ytkn-result]').first(), 'the suggested songs').toBeVisible({ timeout: 20000 })
  })
  const { kiosk, kioskWorld, queue, playerNow, untilPlaying, failOnPlayerError } = night
  /** @type {Page} */
  let player
  /** @type {import('../support/extension-world.mjs').ExtensionWorld} */
  let playerWorld

  /** @type {string[]} */
  const titles = []
  await test.step('search and queue two songs', async () => {
    await kiosk.locator('.ytkn-kiosk-search-form input[name=query]').fill('queen')
    await kiosk.locator('.ytkn-kiosk-search-form input[name=query]').press('Enter')
    const results = kiosk.locator('.ytkn-kiosk-results [ytkn-result]')
    await expect(results.first()).toContainText(/queen/i, { timeout: 20000 })
    expect(await results.count(), 'search results').toBeGreaterThanOrEqual(5)

    for (const index of [0, 1]) {
      await results.nth(index).click()
      const dialog = kiosk.locator('form.ytkn-add')
      await expect(dialog).toBeVisible()
      titles.push(await dialog.locator('.ytkn-add-title').textContent())
      await dialog.locator('[type=submit]').click()
      await expect(dialog).toBeHidden()
    }
    const items = await queue()
    expect(items.map(item => item.video.title)).toEqual(titles)
    for (const item of items) expect(item.video.duration, `${item.video.title}'s length`).toBeGreaterThan(60)
  })

  // The last song is very short, so the night can reach the end of the
  // queue by itself. (Jumping to near the end of a song instead makes
  // YouTube's player give up with "Something went wrong" in a browser it
  // thinks is a robot.) YouTube sometimes puts its "confirm you're human"
  // check on that video for GitHub's computers: then the last step skips
  // the second song instead, and the end of a song isn't checked.
  const short = await night.queueVideo(VIDEOS.short, { orNullIfBlocked: true })
  if (!short) {
    test.info().annotations.push({ type: 'partly-blocked', description: 'YouTube wanted "Me at the zoo" signed in ("confirm you\'re human"), so a song wasn\'t played to its end' })
  }
  const [first, second, last] = await queue()
  if (short) expect(last.video.duration, 'the short last song').toBeLessThan(30)

  await test.step('open the Player', async () => {
    player = await night.openPlayer()
    playerWorld = night.playerWorld
  })

  await test.step('the first song is introduced, then plays', async () => {
    await untilPlaying(first, { expectTitleCard: true })
    await karaoke.recordYouTubeVersion(player)
    const now = await playerNow()
    expect(now.watching, 'the Player went to the first song\'s page').toBe(first.video.id)
  })

  await test.step('the song fills the screen, with nothing of YouTube\'s on it', async () => {
    // YouTube shows its controls when the mouse moves over its player
    await player.mouse.move(400, 300)
    await player.mouse.move(640, 500, { steps: 5 })
    await player.waitForTimeout(300)
    const layout = await player.evaluate(() => {
      const video = document.querySelector('#movie_player video')
      const rect = video.getBoundingClientRect()
      const app = document.querySelector('ytd-app')
      return {
        video: { width: rect.width, height: rect.height, left: rect.left, top: rect.top },
        window: { width: innerWidth, height: innerHeight },
        appHidden: getComputedStyle(app).visibility === 'hidden',
        // Anything of YouTube's drawn over the video (see visibleOverlays)
        overlays: visibleOverlays(),
      }

      /**
       * Elements inside YouTube's player, apart from the video and what holds
       * it, that draw something on screen. Found by looking, not by name, so
       * it catches things YouTube adds that player.css doesn't know to hide yet.
       */
      function visibleOverlays() {
        const playerElement = document.querySelector('#movie_player')
        const found = []
        for (const element of playerElement.querySelectorAll('*')) {
          if (element === video || element.contains(video) || element.closest('[ytkn]')) continue
          const box = element.getBoundingClientRect()
          if (box.width < 4 || box.height < 4 || box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue
          const style = getComputedStyle(element)
          if (style.visibility !== 'visible') continue
          let opacity = 1
          for (let up = element; up && up !== playerElement.parentElement; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity)
          if (opacity < 0.05) continue
          const alpha = colour => Number(colour.match(/rgba?\([^)]*?,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+))?\)/)?.[1] ?? (colour === 'transparent' ? 0 : 1))
          const paints = [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())
            || style.backgroundImage !== 'none'
            || alpha(style.backgroundColor) > 0.05
            || ['img', 'svg', 'canvas', 'button'].includes(element.localName)
          if (paints) found.push(element)
        }
        // Just the outermost of each
        return found
          .filter(element => !found.some(other => other !== element && other.contains(element)))
          .map(element => `${element.localName}${[...element.classList].map(name => `.${name}`).join('')}`)
      }
    })
    await test.info().attach('player.png', { body: await player.screenshot(), contentType: 'image/png' })
    expect(layout.appHidden, 'the rest of YouTube is hidden').toBe(true)
    // object-fit: contain inside a box the size of the window
    expect(Math.abs(layout.video.width - layout.window.width), 'the video fills the window\'s width').toBeLessThanOrEqual(2)
    expect(Math.abs(layout.video.height - layout.window.height), 'the video fills the window\'s height').toBeLessThanOrEqual(2)
    expect(layout.overlays, `Showing over the lyrics: ${layout.overlays.join(', ')}. Hide them in ytkn-player.css`).toEqual([])
  })

  await test.step('Karaoke Controls show what\'s playing, and the preview follows it', async () => {
    await expect(kiosk.locator('.ytkn-kiosk-now-title')).toHaveText(first.video.title)
    const status = await kioskWorld.run(async mod => {
      const { PlayerLink } = await mod('player-link.mjs')
      await PlayerLink.load()
      return PlayerLink.live()
    })
    expect(status?.itemId, 'the Player reports what it\'s playing').toBe(first.id)
    expect(status.paused).toBe(false)

    // The preview: the same song on this tab's own page behind Karaoke
    // Controls, muted, at the same place (see kiosk-preview.mjs)
    const until = Date.now() + 3 * 60 * 1000
    let preview
    for (;;) {
      const skip = kiosk.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern').first()
      if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000, force: true }).catch(() => {})
      preview = await kiosk.evaluate(() => {
        const video = document.querySelector('.ytkn-preview-player video')
        return video && { time: video.currentTime, muted: video.muted, paused: video.paused, ad: !!document.querySelector('#movie_player.ad-showing') }
      })
      const playing = await playerNow()
      if (preview && !preview.ad && !preview.paused && Math.abs(preview.time - playing.time) < 3) break
      if (Date.now() > until) throw new Error(`The preview never caught up with the Player. Preview: ${JSON.stringify(preview)}, Player: ${JSON.stringify(playing)}`)
      await kiosk.waitForTimeout(500)
    }
    expect(preview.muted, 'the preview is silent').toBe(true)
    await test.info().attach('karaoke-controls.png', { body: await kiosk.screenshot(), contentType: 'image/png' })
  })

  await test.step('pause and play from Karaoke Controls', async () => {
    const play = kiosk.locator('.ytkn-kiosk-controls [ytkn-action=play]')
    await play.click()
    await expect.poll(async () => (await playerNow()).paused, { message: 'the Player paused' }).toBe(true)
    await play.click()
    await expect.poll(async () => (await playerNow()).paused, { message: 'the Player played again' }).toBe(false)
  })

  await test.step('speed and key changes reach the song', async () => {
    await kiosk.locator('.ytkn-kiosk-settings [ytkn-action=faster]').click()
    const speed = Number((await queue())[0].speed)
    expect(speed, 'faster').toBeGreaterThan(1)
    await expect.poll(async () => (await playerNow()).rate, { message: 'the song\'s playback rate' }).toBeCloseTo(speed, 2)

    await kiosk.locator('.ytkn-kiosk-settings [ytkn-action=key-up]').click()
    expect((await queue())[0].pitch, 'a key higher').toBe(1)
    // Routed through Web Audio for the key change, without needing a click
    // (this browser allows autoplay; a real one would ask once)
    await player.waitForTimeout(1500)
    const now = await playerNow()
    expect(now.pitchProblem, 'the key change is working').toBeNull()
    expect(now.paused, 'still playing after the key change').toBe(false)
  })

  await test.step('skip to the next song, without reloading the Player', async () => {
    await player.evaluate(() => { window.ytknTestMarker = true })
    await kiosk.locator('.ytkn-kiosk-controls [ytkn-action=next]').click()
    await untilPlaying(second, { expectTitleCard: true })
    const now = await playerNow()
    expect(now.watching).toBe(second.video.id)
    expect(now.rate, 'back to normal speed for a new song').toBe(1)
    // Still works if not, but reloading flashes YouTube's page on the big
    // screen between songs (see Utils.youtubeNavigate)
    expect.soft(await player.evaluate(() => window.ytknTestMarker === true), 'moved to the next song without reloading the page').toBe(true)
  })

  await test.step('at the end of the last song, the queue moves on and the stage waits for more', async () => {
    await kiosk.locator('.ytkn-kiosk-controls [ytkn-action=next]').click()
    if (last) {
      await untilPlaying(last)
      // It finishes by itself (at the end of the video, or once it has gone quiet near the end)
      await expect.poll(async () => {
        await failOnPlayerError()
        return (await queue()).length
      }, { message: 'the finished song left the queue', timeout: 60000 }).toBe(0)
    }
    await expect.poll(async () => (await queue()).length, { message: 'the queue is empty' }).toBe(0)
    await expect(player.locator('.ytkn-stage-waiting'), 'the empty stage, waiting for more songs').toBeVisible()
    await expect.poll(async () => (await playerNow()).paused, { message: 'nothing playing behind the stage' }).toBe(true)
    const history = await kioskWorld.run(async mod => (await mod('history.mjs')).History.load())
    expect(history.items?.length ?? history.length, 'the songs sung, in History').toBeGreaterThanOrEqual(last ? 3 : 2)
  })
})

test('A song YouTube can\'t play: skipped, with a message, but not every song in a row', async ({ karaoke }) => {
  test.setTimeout(6 * 60 * 1000)
  const night = await Night.start(karaoke, { titleCards: false })
  const { kiosk, queue, untilPlaying, playerNow } = night
  const missing = await night.queueVideo(VIDEOS.missing)
  const song = await night.queueVideo(VIDEOS.long)
  const cantPlay = await karaoke.message('playerCantPlay')
  const player = await night.openPlayer()

  await test.step('the Player says it can\'t play the song, and so do Karaoke Controls', async () => {
    const card = player.locator('.ytkn-stage-error')
    await expect(card, 'the "can\'t play this song" card on the big screen').toBeVisible({ timeout: 60000 })
    await expect(card).toContainText(cantPlay)
    await expect(card.locator('.ytkn-stage-loading-title')).toHaveText(missing.video.title)
    await expect(card.locator('.ytkn-stage-error-reason'), 'YouTube\'s reason').not.toBeEmpty()
    await expect(card.locator('.ytkn-stage-error-next')).toHaveText(await karaoke.message('playerSkippingSong'))
    await test.info().attach('player-cant-play.png', { body: await player.screenshot(), contentType: 'image/png' })
    await expect(kiosk.locator('.ytkn-kiosk-preview-problem'), 'the same, over the preview').toContainText(cantPlay)
  })

  await test.step('it\'s skipped, Karaoke Controls say so, and the next song plays', async () => {
    await expect.poll(async () => (await queue())[0]?.id, { message: 'the song left the queue', timeout: 20000 }).toBe(song.id)
    await expect(kiosk.locator('.ytkn-kiosk-now-notice'), 'the "skipped" note').toContainText(missing.video.title)
    await test.info().attach('karaoke-controls-skipped.png', { body: await kiosk.screenshot(), contentType: 'image/png' })
    await untilPlaying(song)
  })

  await test.step('after two in a row it stops skipping, and waits for the host', async () => {
    // A song that played (which starts the count again), then two that
    // can't be played after it
    await expect.poll(async () => (await playerNow()).time, { message: 'the song played for a few seconds' }).toBeGreaterThan(3)
    await night.queueVideo(VIDEOS.missing)
    const secondMissing = await night.queueVideo(VIDEOS.missingToo)
    const after = await night.queueVideo(VIDEOS.other)
    await kiosk.locator('.ytkn-kiosk-controls [ytkn-action=next]').click()
    await expect.poll(async () => (await queue())[0]?.id, { message: 'the first one that can\'t be played was skipped', timeout: 90000 }).toBe(secondMissing.id)
    const card = player.locator('.ytkn-stage-error')
    await expect(card.locator('.ytkn-stage-error-next')).toHaveText(await karaoke.message('playerSongsFailing'), { timeout: 20000 })
    await expect(kiosk.locator('.ytkn-kiosk-preview-message')).toContainText(await karaoke.message('kioskSongsFailing'))
    // Not skipped by itself: well past when it would have been
    await player.waitForTimeout(12000)
    expect((await queue())[0]?.id, 'still waiting on the second one').toBe(secondMissing.id)

    // The host skips it, and the night carries on
    await kiosk.locator('.ytkn-kiosk-controls [ytkn-action=next]').click()
    await untilPlaying(after)
  })
})

test('A song YouTube stumbles on: its page again, once, from where it got to', async ({ karaoke }) => {
  test.setTimeout(6 * 60 * 1000)
  const night = await Night.start(karaoke, { titleCards: false })
  const { queue, untilPlaying, playerNow } = night
  const song = await night.queueVideo(VIDEOS.long)
  const player = await night.openPlayer()
  await untilPlaying(song)
  await expect.poll(async () => (await playerNow()).time, { message: 'the song played for a while', timeout: 30000 }).toBeGreaterThan(8)

  // YouTube's "Something went wrong" in its player, as YouTube shows it
  // (in .ytp-error), on a page marked so a reload can be seen
  const stumble = () => player.evaluate(() => {
    const error = document.createElement('div')
    error.className = 'ytp-error'
    error.style.cssText = 'position: absolute; inset: 0; z-index: 100; background: #000; color: #fff'
    // (Built, not innerHTML: YouTube's page only takes HTML its own policy made)
    const reason = document.createElement('div')
    reason.className = 'ytp-error-content-wrap-reason'
    reason.append(Object.assign(document.createElement('span'), { textContent: 'Something went wrong. Refresh or try again later.' }))
    error.append(reason)
    document.querySelector('#movie_player').append(error)
    window.ytknTestMarker = true
  })

  await test.step('it loads the page again, and carries on from where it got to', async () => {
    const at = (await playerNow()).time
    await stumble()
    await expect.poll(() => player.evaluate(() => window.ytknTestMarker === true).catch(() => true), { message: 'the Player loaded the song\'s page again', timeout: 20000 }).toBe(false)
    await untilPlaying(song)
    expect((await playerNow()).time, 'from where it got to, not the start').toBeGreaterThan(at - 3)
    expect((await queue())[0]?.id, 'still the same song').toBe(song.id)
  })

  await test.step('the second time, it\'s skipped', async () => {
    await stumble()
    await expect(player.locator('.ytkn-stage-error'), 'the "can\'t play this song" card').toBeVisible({ timeout: 20000 })
    await expect(player.locator('.ytkn-stage-error-reason')).toContainText('Something went wrong')
    expect(await player.evaluate(() => window.ytknTestMarker === true), 'not loaded again').toBe(true)
    await expect.poll(async () => (await queue()).length, { message: 'the song was skipped', timeout: 30000 }).toBe(0)
  })
})
