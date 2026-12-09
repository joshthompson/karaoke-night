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
import { openYouTube, checkNotBlocked } from '../support/youtube.mjs'

/** @typedef {import('@playwright/test').Page} Page */

test('A karaoke night: from search to the end of the queue', async ({ karaoke }) => {
  test.setTimeout(8 * 60 * 1000)
  const kiosk = karaoke.page
  const kioskWorld = await karaoke.world(kiosk)
  /** @type {Page} */
  let player
  /** @type {import('../support/extension-world.mjs').ExtensionWorld} */
  let playerWorld

  /** Queue items, in order */
  const queue = async () => (await kioskWorld.run(async mod => (await mod('queue.mjs')).Queue.load())).items
  /** What the Player's doing, from inside it */
  const playerNow = () => playerWorld.run(async mod => {
    const { Player } = await mod('player.mjs')
    const { Pitch } = await mod('pitch.mjs')
    const video = document.querySelector('#movie_player video')
    return {
      itemId: Player.item?.id ?? null,
      titleCard: Player.titleCardActive,
      ad: Player.isAdShowing(),
      paused: video?.paused ?? true,
      time: video?.currentTime ?? 0,
      duration: video?.duration ?? 0,
      rate: video?.playbackRate ?? 1,
      pitchProblem: Pitch.problem,
      watching: new URLSearchParams(location.search).get('v'),
      visibility: document.visibilityState,
      focus: document.hasFocus(),
      held: !!video?.ytknHeld,
    }
  })

  /**
   * Waits for the Player to be playing a queue item, getting past adverts
   * (pressing Skip, as someone at the big screen would) and the intro card
   * @param {{ id: string, video: { duration: number } }} item
   * @param {{ expectTitleCard?: boolean }=} options
   */
  async function untilPlaying(item, { expectTitleCard = false } = {}) {
    const itemId = item.id
    let wrongVideoSince = 0
    const until = Date.now() + 4 * 60 * 1000
    let sawTitleCard = false
    let heldDuringTitleCard = true
    let adPausedSince = 0
    for (;;) {
      await checkNotBlocked(player)
      await failOnPlayerError()
      const now = await playerNow().catch(() => null)
      if (now?.ad) {
        if (!test.info().annotations.some(annotation => annotation.type === 'advert')) {
          test.info().annotations.push({ type: 'advert', description: 'An advert played on the Player' })
        }
        const skip = player.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern').first()
        if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000 }).catch(() => {})
        // An advert that stops partway: the Player holds it, or YouTube paused it
        adPausedSince = now.paused ? adPausedSince || Date.now() : 0
        if (adPausedSince && Date.now() - adPausedSince > 10000) {
          throw new Error(`An advert stopped partway and stayed paused, so the song never started: ${JSON.stringify(now)}`)
        }
      } else {
        adPausedSince = 0
      }
      if (now?.itemId === itemId && now.titleCard) {
        sawTitleCard = true
        // YouTube autoplays every video it loads: the Player must hold it back during the intro
        if (!now.paused) heldDuringTitleCard = false
      }
      if (now?.itemId === itemId && !now.titleCard && !now.ad && !now.paused && now.time > 1) {
        // The song itself, not an advert the Player took for it: their lengths
        // differ. (Doesn't rely on YouTube's ad-showing class, which the
        // Player itself relies on.)
        if (Math.abs(now.duration - item.video.duration) <= 3) break
        wrongVideoSince ||= Date.now()
        if (Date.now() - wrongVideoSince > 30000) {
          throw new Error(`The Player started the song while a ${Math.round(now.duration)}s video was playing, not the ${item.video.duration}s song. Probably an advert YouTube no longer marks the way player.mjs's isAdShowing() looks for.`)
        }
      } else {
        wrongVideoSince = 0
      }
      if (Date.now() > until) {
        throw new Error(`The Player never got the song playing. Last seen: ${JSON.stringify(now)}`)
      }
      await player.waitForTimeout(200)
    }
    if (expectTitleCard) {
      expect(sawTitleCard, 'the intro title card showed before the song').toBe(true)
      expect(heldDuringTitleCard, 'YouTube\'s autoplay was held back while the intro showed').toBe(true)
    }
  }

  /** YouTube's player showing its own error, which the Player would sit on */
  async function failOnPlayerError() {
    const error = await player.locator('.ytp-error').filter({ visible: true }).first().textContent({ timeout: 500 }).catch(() => null)
    if (error) throw new Error(`YouTube's player showed an error: "${error.trim()}"`)
  }

  await test.step('open Karaoke Controls', async () => {
    await openYouTube(kiosk, '/#ytkn-kiosk')
    await karaoke.recordYouTubeVersion(kiosk)
    // The intro card on, without the spoken announcement (quicker)
    await karaoke.setState({ on: true, titleCards: true, voice: false })
    await expect(kiosk.locator('.ytkn-kiosk')).toBeVisible()
    // Before anyone searches, it shows popular karaoke songs
    await expect(kiosk.locator('.ytkn-kiosk-results [ytkn-result]').first(), 'the suggested songs').toBeVisible({ timeout: 20000 })
  })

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

  // The last song: the first video ever put on YouTube (2005), 19 seconds
  // long, so the night can reach the end of the queue by itself. (Jumping to
  // near the end of a song instead makes YouTube's player give up with
  // "Something went wrong" in a browser it thinks is a robot.)
  await kioskWorld.run(async mod => {
    const { Search } = await mod('search.mjs')
    const { Queue } = await mod('queue.mjs')
    const [video] = await Search.video('jNQXAC9IVRw')
    await Queue.add({ name: 'Everyone', speed: 1, video })
  })
  const [first, second, last] = await queue()
  expect(last?.video.duration, 'the short last song').toBeLessThan(30)

  await test.step('open the Player', async () => {
    const opened = karaoke.context.waitForEvent('page')
    await kiosk.locator('[ytkn-action=stage]').click()
    player = await opened
    playerWorld = await karaoke.world(player)
    await player.waitForLoadState('domcontentloaded')
    await checkNotBlocked(player)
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
    await untilPlaying(last)
    // It finishes by itself (VIDEO_END_BUFFER before the very end)
    await expect.poll(async () => {
      await failOnPlayerError()
      return (await queue()).length
    }, { message: 'the finished song left the queue', timeout: 60000 }).toBe(0)
    await expect(player.locator('.ytkn-stage-waiting'), 'the empty stage, waiting for more songs').toBeVisible()
    await expect.poll(async () => (await playerNow()).paused, { message: 'nothing playing behind the stage' }).toBe(true)
    const history = await kioskWorld.run(async mod => (await mod('history.mjs')).History.load())
    expect(history.items?.length ?? history.length, 'the songs sung, in History').toBeGreaterThanOrEqual(3)
  })
})
