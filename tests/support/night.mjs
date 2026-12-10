/**
 * A karaoke night for a test to run: Karaoke Controls in the first tab and
 * the Player in the window it opens, with ways to see what each is doing
 * from inside the extension (see ExtensionWorld).
 */
import { test, expect } from '@playwright/test'
import { openYouTube, checkNotBlocked } from './youtube.mjs'

/** Videos that won't go away, or won't ever exist */
export const VIDEOS = {
  /** The first video put on YouTube (2005), 19 seconds long: a song that ends by itself */
  short: 'jNQXAC9IVRw',
  /** Rick Astley's "Never Gonna Give You Up", 3:33: a song that's still playing when a test's done */
  long: 'dQw4w9WgXcQ',
  /** One letter off Rick Astley's: no such video, so YouTube says it's unavailable */
  missing: 'dQw4w9WgXc0',
  missingToo: 'dQw4w9WgXc1',
}

export class Night {
  /**
   * Opens Karaoke Controls with a session on
   * @param {import('./fixtures.mjs').Karaoke} karaoke
   * @param {Partial<YTKNState>} state
   */
  static async start(karaoke, state = {}) {
    const night = new Night(karaoke)
    night.kioskWorld = await karaoke.world(night.kiosk)
    await openYouTube(night.kiosk, '/#ytkn-kiosk')
    await karaoke.recordYouTubeVersion(night.kiosk)
    await karaoke.setState({ on: true, voice: false, ...state })
    await expect(night.kiosk.locator('.ytkn-kiosk')).toBeVisible()
    return night
  }

  /**
   * @param {import('./fixtures.mjs').Karaoke} karaoke
   */
  constructor(karaoke) {
    this.karaoke = karaoke
    this.kiosk = karaoke.page
    /** @type {import('./extension-world.mjs').ExtensionWorld} */
    this.kioskWorld = null
    /** @type {import('@playwright/test').Page} */
    this.player = null
    /** @type {import('./extension-world.mjs').ExtensionWorld} */
    this.playerWorld = null
  }

  /** The queue's items, in order */
  queue = async () => (await this.kioskWorld.run(async mod => (await mod('queue.mjs')).Queue.load())).items

  /**
   * Queues a video by its ID, as Everyone, as if from search
   * @param {string} id
   * @returns {Promise<any>} The queue item
   */
  queueVideo = async id => {
    const items = await this.kioskWorld.run(async (mod, id) => {
      const { Search } = await mod('search.mjs')
      const { Queue } = await mod('queue.mjs')
      // A video that doesn't exist has no details to find: queued as it would be from an old link
      const [video] = await Search.video(id)
      const queue = await Queue.add({ name: 'Everyone', speed: 1, video: video ?? { id, title: `Missing video ${id}`, url: `/watch?v=${id}`, image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, duration: 200 } })
      return queue.items
    }, id)
    return items.at(-1)
  }

  /** Opens the Player from Karaoke Controls, in its own window */
  openPlayer = async () => {
    const opened = this.karaoke.context.waitForEvent('page')
    await this.kiosk.locator('[ytkn-action=stage]').click()
    this.player = await opened
    this.playerWorld = await this.karaoke.world(this.player)
    await this.player.waitForLoadState('domcontentloaded')
    await checkNotBlocked(this.player)
    return this.player
  }

  /** What the Player's doing, from inside it */
  playerNow = () => this.playerWorld.run(async mod => {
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

  /** YouTube's player showing its own error, which the test wasn't expecting */
  failOnPlayerError = async () => {
    const error = await this.player.locator('.ytp-error').filter({ visible: true }).first().textContent({ timeout: 500 }).catch(() => null)
    if (error) throw new Error(`YouTube's player showed an error: "${error.trim()}"`)
  }

  /**
   * Waits for the Player to be playing a queue item, getting past adverts
   * (pressing Skip, as someone at the big screen would) and the intro card
   * @param {{ id: string, video: { duration: number } }} item
   * @param {{ expectTitleCard?: boolean }=} options
   */
  untilPlaying = async (item, { expectTitleCard = false } = {}) => {
    const player = this.player
    const until = Date.now() + 4 * 60 * 1000
    let sawTitleCard = false
    let heldDuringTitleCard = true
    let adPausedSince = 0
    let wrongVideoSince = 0
    for (;;) {
      await checkNotBlocked(player)
      await this.failOnPlayerError()
      const now = await this.playerNow().catch(() => null)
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
      if (now?.itemId === item.id && now.titleCard) {
        sawTitleCard = true
        // YouTube autoplays every video it loads: the Player must hold it back during the intro
        if (!now.paused) heldDuringTitleCard = false
      }
      if (now?.itemId === item.id && !now.titleCard && !now.ad && !now.paused && now.time > 1) {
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
}
