import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { State } from './state.mjs'
import { Assets } from './assets.mjs'
import { ViewMode } from './view-mode.mjs'
import { titleCardHtml } from './title-card.mjs'
import { PlayerLink } from './player-link.mjs'
import { Pitch } from './pitch.mjs'
import { Icon } from './svg.mjs'
import { Singers } from './singers.mjs'
import { Jingle } from './jingle.mjs'
import { Voice } from './voice.mjs'
import { History } from './history.mjs'
import { HostMemory } from './host-memory.mjs'
import { Stats } from './stats.mjs'
import { localize, onLanguageChange, t } from './i18n.mjs'
import { TabTitle } from './tab-title.mjs'
import { VideoDelay } from './video-delay.mjs'
import { clampLyrics, LyricsMemory } from './lyrics.mjs'
import { Levels } from './levels.mjs'
import { bindTips } from './info-tip.mjs'
import { upNextHtml } from './up-next.mjs'
import { PlayerErrors } from './player-errors.mjs'
import { NightAwards } from './night-awards.mjs'
import { StageAnimals } from './stage-animals.mjs'
import { Requests } from './requests.mjs'
import { qrSvg } from './qr.mjs'

/**
 * Drives YouTube's own player for karaoke, full screen, in the player tab
 * (opened with #ytkn-play, usually from the Kiosk). Nothing here runs in
 * the Kiosk tab, so the Kiosk never makes a sound: it sends commands
 * through PlayerLink and changes the queue, and the player follows.
 *
 * The queue is the source of truth: whatever is first in the queue is what
 * should be playing. Skipping or finishing a song just removes it from the
 * queue, and the player follows.
 */
export const Player = {
  /** @type {YTKNQueueItem | null} The song currently loaded */
  item: null,

  /** @type {HTMLVideoElement | null} */
  videoElement: null,

  /** @type {HTMLElement | null} YouTube's ytd-player element */
  containerElement: null,

  /** @type {HTMLElement | null} Our overlay above the player (title card, up next, toolbar) */
  overlayElement: null,

  /** Has the current song finished */
  ended: false,

  /** Is the intro title card showing */
  titleCardActive: false,

  /**
   * The song startSong() has finished starting (shown its title card, or set
   * it playing). Until then YouTube's own autoplay is kept quiet (see hold).
   * @type {string | null}
   */
  startedId: null,

  /** Has a song been started since this page loaded */
  startedOnce: false,

  /** Avoid overlapping runs of the async run loop */
  busy: false,

  /** Something changed during a run: run again as soon as it finishes */
  runAgain: false,

  /** @type {{ id: string, at: number } | null} Last song we navigated to */
  navigating: null,

  /**
   * @param {boolean=} soon Something changed: if a run is under way, run again
   * straight after it rather than waiting for the next tick
   */
  async run(soon = false) {
    if (Player.busy) {
      if (soon) Player.runAgain = true
      return
    }
    Player.busy = true
    try {
      do {
        Player.runAgain = false
        await tick()
      } while (Player.runAgain)
    } catch (error) {
      console.log('YTKN Player error', error)
    } finally {
      Player.busy = false
    }
  },

  /** Skip the current song */
  async skip() {
    const queue = await Queue.load()
    if (!queue.items.length) return
    if (Player.item) {
      Player.ended = true
      Player.videoElement?.pause()
    }
    await Queue.removeItem(0)
  },

  /**
   * During a song's intro: straight on to the song, cutting off the fanfare
   * and the announcement
   */
  skipIntro() {
    if (!Player.titleCardActive || !Player.item || !Player.videoElement) return
    Voice.stop()
    Jingle.stop()
    // (the intro's own timers then find it's over and leave the song be)
    hideTitleCard()
    Player.videoElement.currentTime = 0.01
    Player.videoElement.play()
  },

  togglePlay() {
    const video = Player.videoElement
    if (!video || Player.titleCardActive) return
    if (video.paused) video.play()
    else video.pause()
  },

  /** Back to the start of the song, with its intro again if that's on */
  async restart() {
    if (!Player.videoElement || !Player.item || Player.titleCardActive) return
    const state = await State.load()
    if (!Player.item || Player.titleCardActive) return
    Player.videoElement.currentTime = 0.01
    if (state.titleCards) showTitleCard(Player.item, state)
    else Player.videoElement.play()
  },

  /**
   * @param {number} time Seconds
   */
  seek(time) {
    if (!Player.videoElement || isAdShowing()) return
    Player.videoElement.currentTime = time
  },

  /** Is a song loaded and playing right now */
  isPlaying() {
    return !!Player.item && !!Player.videoElement && !Player.videoElement.paused && !isAdShowing()
  },

  isAdShowing() {
    return isAdShowing()
  },

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen?.().catch(() => {})
  },

  /**
   * Close the Player's window (or its tab, if it's in a window with others).
   * Only the background script can be sure to: a page can only close a
   * window it opened itself, or one that hasn't been anywhere else yet.
   */
  async close() {
    try {
      await chrome.runtime.sendMessage({ type: 'ytkn-close-tab' })
    } catch {
      // The extension's been reloaded under this page: leave it as YouTube instead
      Player.exit()
    }
  },

  /** Leave the Player and go back to YouTube */
  /**
   * The extension's been turned off or reloaded under this page: stop and take
   * the Player away (Chrome has already taken its styles), staying the Player
   * for when the page is reloaded
   */
  shutdown() {
    const steps = [
      () => NightAwards.stop(),
      () => TabTitle.release('player'),
      () => Player.videoElement?.pause(),
      stopSong,
      () => syncAdjustments(null),
      () => VideoDelay.stop(),
      () => Levels.stop(),
      releaseAll,
      removeLayout,
      () => document.fullscreenElement && document.exitFullscreen().catch(() => {}),
    ]
    // Each whatever the others do: some may need the extension that's gone
    for (const step of steps) {
      try { step() } catch (error) { console.debug('YTKN Player.shutdown', error) }
    }
  },

  exit() {
    ViewMode.setPlayer(false)
    PlayerLink.closed()
    stopSong()
    syncAdjustments(null)
    Levels.stop()
    Player.videoElement?.pause()
    releaseAll()
    removeLayout()
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    Utils.youtubeNavigate('/')
  },
}

// Closed (or reloaded): tell the Kiosk now, rather than let it find out when
// the status goes stale, while presses of its play button go nowhere
window.addEventListener('pagehide', () => {
  if (ViewMode.isPlayer()) PlayerLink.closed()
})

// Follow the Kiosk's changes (queue, speed, key, volume) straight away
// rather than on the next tick, which a background tab only gets once a second
Queue.addChangeListener(() => ViewMode.isPlayer() && Player.run(true))
State.addChangeListener(() => ViewMode.isPlayer() && Player.run(true))

PlayerLink.onCommand(({ action, value }) => {
  if (!ViewMode.isPlayer()) return
  if (action === 'toggle-play') Player.togglePlay()
  if (action === 'restart') Player.restart()
  if (action === 'skip-intro') Player.skipIntro()
  if (action === 'seek') Player.seek(value)
})

// Hold each song from the moment YouTube starts playing it until the Player
// has started it itself (see hold). Media events don't bubble, so this
// listens as they pass the document on the way down.
document.addEventListener('play', holdUnstarted, true)
document.addEventListener('playing', holdUnstarted, true)
// view-flag.js held videos while the page loaded, until this script took over
if (globalThis.ytknEarlyHold) document.removeEventListener('play', globalThis.ytknEarlyHold, true)

async function tick() {
  const state = await State.load()
  const container = document.querySelector('ytd-watch-flexy ytd-player#ytd-player')
  const watchId = window.location.pathname === '/watch' ? Utils.urlToID() : null

  if (!state.on || !ViewMode.isPlayer()) {
    // The session's been ended: tonight's awards, then the Player's window
    // closes too
    if (!state.on && ViewMode.isPlayer() && !closing) {
      closing = true
      endNight(state)
    }
    if (Player.item) {
      stopSong()
      Player.videoElement?.pause()
    }
    // Nothing of YouTube's plays under the awards (its autoplay, say)
    if (NightAwards.isShowing()) document.querySelectorAll('video').forEach(video => video.pause())
    releaseAll()
    // Back to normal YouTube: original key
    syncAdjustments(null)
    Levels.follow(null, null)
    removeLayout()
    TabTitle.release('player')
    return
  }

  // A session's started again during the awards: carry on as the Player
  if (closing) {
    closing = false
    NightAwards.stop()
  }
  sawSession = true

  TabTitle.keep('player', t('playerTitle'))
  let queue = await Queue.load()

  // Opened on a video with an empty queue: queue that video
  if (!Player.startedOnce && watchId && queue.items.length === 0) {
    const video = Utils.currentVideo()
    queue = await Queue.add({ name: Singers.EVERYONE, speed: 1, lyrics: await LyricsMemory.get(video.id), video })
  }

  const current = queue.items[0] ?? null

  // The loaded song is no longer first in the queue (skipped, removed or finished)
  if (Player.item && Player.item.id !== current?.id) {
    const finished = Player.item
    const duringIntro = Player.titleCardActive
    stopSong()
    if (!current) {
      Player.videoElement?.pause()
      // The queue's run out: ask for more, unless the song never got going
      if (state.titleCards && state.voice && !duringIntro) Voice.say(Voice.queueEmpty(finished.name), state)
    }
  }

  // Follow the queue: go to the song that should be playing
  if (current && watchId !== current.video.id) {
    navigateTo(current)
  }

  // Show the player while on a karaoke song's page. In between (loading the
  // next song, or waiting for one to be queued, including when the queue runs
  // out) the empty stage covers everything.
  const onQueuedSong = !!container && !!watchId && !!current && watchId === (Player.item ?? current).video.id
  applyLayout(onQueuedSong ? container : null, state)

  // Nothing to sing: keep the last song's page quiet behind the stage
  if (!current && Player.videoElement && !Player.videoElement.paused && !isAdShowing()) {
    Player.videoElement.pause()
  }

  const video = container?.querySelector('video')
  if (video) {
    // Adverts play as normal (including one held before it was known to be
    // an advert); a song that's started before the Player starts it doesn't
    if (isAdShowing()) {
      if (video.ytknHeld && video.paused) video.play()
      release(video)
    } else if (isUnstarted() && !video.paused) {
      hold(video)
    }
  }
  // A song YouTube can't play: say so, then skip it
  checkSongError(current, watchId)
  if (onQueuedSong && video) {
    // Start the song once YouTube has loaded it and any ads have finished
    const loadedId = document.querySelector('ytd-watch-flexy')?.getAttribute('video-id')
    if (current && !Player.item && !songError && loadedId === current.video.id && !isAdShowing() && video.readyState >= 1) {
      startSong(current, video, state)
    }
  }

  // Speed, key, lyrics and volume are set from the Kiosk
  if (Player.item && Player.videoElement && current?.id === Player.item.id && !isAdShowing()) {
    const rate = parseFloat(current.speed) || 1
    if (Player.videoElement.playbackRate !== rate) Player.videoElement.playbackRate = rate
    Player.item.speed = current.speed
    Player.item.pitch = current.pitch
    Player.item.lyrics = current.lyrics
    const volume = state.volume ?? 1
    if (Math.abs(Player.videoElement.volume - volume) > 0.001) Player.videoElement.volume = volume
  }
  syncAdjustments(current)
  // The Kiosk's equaliser for the song (not its title card or an advert)
  const onSong = !!Player.item && current?.id === Player.item.id && !isAdShowing() && !Player.titleCardActive
  Levels.follow(Player.videoElement, onSong ? Player.item.id : null)
  // A song's playing: YouTube's fine, whatever went wrong before
  if (onSong && !Player.videoElement.paused && Player.videoElement.currentTime > 2) failsInARow = 0
  // Gone quiet near the end: it's over (unless that's turned off in the Kiosk's settings)
  if (onSong && state.skipQuietEnds && songOver()) songEnded()

  updateOverlay(queue, state, onQueuedSong)
  StageAnimals.update(Player.overlayElement, state, {
    item: onSong ? Player.item : null,
    playing: onSong && !Player.videoElement.paused,
    finishing: onSong && songFinishing(),
    // (Or the end of the queue: the empty stage has its own audience)
    covered: Player.titleCardActive || isAdShowing() || !current,
  })
  publishStatus()
}

let lastPublished = 0
/** Closing the window, as the session's over (after the awards, if there are any) */
let closing = false
/** This page has been the Player while a session was on (so it was there for some of the night) */
let sawSession = false

/**
 * The session's been ended: tonight's awards (see NightAwards), if the host
 * ended it with them, this Player was on for the night and anyone sang,
 * then the window closes
 * @param {YTKNState} state
 */
async function endNight(state) {
  if (state.endWithAwards && sawSession && await NightAwards.show(state, () => Player.close())) return
  Player.close()
}

/**
 * Tell the Kiosk what's playing
 * @param {boolean=} now Something changed, so don't wait for the next regular update
 */
function publishStatus(now = false) {
  if (!now && Date.now() - lastPublished < 500) return
  lastPublished = Date.now()
  const video = Player.videoElement
  const loaded = !!Player.item && !!video
  PlayerLink.publish({
    itemId: Player.item?.id ?? null,
    time: loaded ? video.currentTime : 0,
    duration: loaded && Number.isFinite(video.duration) ? video.duration : 0,
    paused: loaded ? video.paused : true,
    buffering: loaded && !video.paused && (video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA),
    rate: loaded ? video.playbackRate : 1,
    titleCard: Player.titleCardActive,
    ad: isAdShowing(),
    keyProblem: Player.item?.pitch ? Pitch.problem : null,
    lyricsProblem: clampLyrics(Player.item?.lyrics) < 0 ? Pitch.problem : null,
    songError: songError?.counted
      ? { itemId: songError.itemId, title: songError.title, reason: songError.reason, skipAt: songError.skipAt, waiting: songError.waiting }
      : null,
    skipped: lastSkipped && Date.now() - lastSkipped.at < SKIPPED_NOTICE_FOR ? lastSkipped : null,
  })
}

/* Songs YouTube can't play */

/** How long YouTube has to keep showing an error before it counts, so a flash of one while it changes videos doesn't (ms) */
const ERROR_AFTER = 2500
/** How long the Player says it can't play a song before skipping it (ms) */
const SKIP_AFTER = 6000
/**
 * A song that hasn't started this long after its page opened, with no
 * advert on, is one YouTube can't play, however YouTube shows that (or if
 * it shows nothing, or shows it in a way PlayerErrors doesn't know yet) (ms)
 */
const STUCK_AFTER = 45000
/**
 * After this many songs in a row YouTube can't play, the Player stops
 * skipping them and waits for the host: by then it's probably YouTube
 * (signed out, offline, its robot check) rather than the songs, and
 * skipping would empty the whole queue in a minute
 */
const FAILS_BEFORE_WAITING = 2
/** How long Karaoke Controls say a song was skipped, after it was (ms) */
const SKIPPED_NOTICE_FOR = 30000

/**
 * A song YouTube can't play (see checkSongError)
 * @typedef {Object} YTKNSongError
 * @property {string} itemId
 * @property {string} title
 * @property {string} reason What YouTube says is wrong, in its words, or ours if it says nothing
 * @property {number} since When it was first seen
 * @property {boolean} counted It's been there long enough to count: it's shown, and the song's stopped
 * @property {number | null} skipAt When it'll be skipped (null until it counts, and while waiting)
 * @property {boolean} waiting Too many in a row: not skipping it, waiting for the host to
 */

/** @type {YTKNSongError | null} */
let songError = null
/** Songs in a row YouTube couldn't play, until one plays */
let failsInARow = 0
/** @type {{ title: string, reason: string, at: number } | null} The last song skipped, for Karaoke Controls to say so */
let lastSkipped = null
/** @type {{ itemId: string, at: number } | null} Since when the first song has been on its page without starting */
let waitingToStart = null

/**
 * Notices when YouTube can't play the first song in the queue (at its start
 * or partway through), shows that on the stage and in Karaoke Controls,
 * and skips it after SKIP_AFTER, unless too many have failed in a row.
 * @param {YTKNQueueItem | null} current
 * @param {string | null} watchId The video this page is showing
 */
function checkSongError(current, watchId) {
  const now = Date.now()
  if (songError && songError.itemId !== current?.id) songError = null
  if (!current || watchId !== current.video.id) {
    waitingToStart = null
    return
  }

  const ad = isAdShowing()
  if (Player.item?.id === current.id || ad || waitingToStart?.itemId !== current.id) {
    waitingToStart = { itemId: current.id, at: now }
  }
  const stuck = now - waitingToStart.at > STUCK_AFTER
  const found = ad ? null : PlayerErrors.reason()
  if (found === null && !stuck) {
    // None, or it went away (YouTube recovered by itself)
    songError = null
    return
  }

  const reason = found || t('songDidntStart')
  songError ??= { itemId: current.id, title: current.video.title, reason, since: now, counted: false, skipAt: null, waiting: false }
  songError.reason = reason
  if (!songError.counted && now - songError.since >= ERROR_AFTER) {
    console.log('YTKN YouTube can\'t play', current.video.title, reason)
    failsInARow++
    songError.counted = true
    songError.waiting = failsInARow >= FAILS_BEFORE_WAITING
    songError.skipAt = songError.waiting ? null : now + SKIP_AFTER
    // Partway through: stop it, and hold whatever YouTube tries next
    if (Player.item) stopSong()
    Player.videoElement?.pause()
    publishStatus(true)
  }
  if (songError.skipAt && now >= songError.skipAt) skipSongError(songError)
}

/**
 * @param {YTKNSongError} error
 */
async function skipSongError(error) {
  error.skipAt = null // Once
  const queue = await Queue.load()
  if (queue.items[0]?.id !== error.itemId) return
  lastSkipped = { title: error.title, reason: error.reason, at: Date.now() }
  await Queue.removeItem(0)
}

/**
 * The song's key change and lyrics timing, set from the Kiosk. Adverts and
 * anything else that isn't the loaded song play as they are.
 * @param {YTKNQueueItem | null} current First in the queue
 */
function syncAdjustments(current) {
  const video = Player.videoElement
  if (!video) return
  const onSong = !!Player.item && current?.id === Player.item.id && !isAdShowing()
  const pitch = onSong ? current.pitch ?? 0 : 0
  // Earlier lyrics hold the audio back, later ones the picture (see lyrics.mjs)
  const lyrics = onSong ? clampLyrics(current.lyrics) : 0
  Pitch.apply(video, pitch, video.playbackRate, Math.max(0, -lyrics))
  VideoDelay.apply(video, Math.max(0, lyrics))
  const needsClick = Pitch.problem === 'needs-click' && (!!pitch || lyrics < 0)
  updateKeyPrompt(needsClick, !!pitch)
}

/**
 * @param {YTKNQueueItem} item
 */
function navigateTo(item) {
  const now = Date.now()
  // Don't navigate repeatedly while YouTube is loading the page
  if (Player.navigating?.id === item.id && now - Player.navigating.at < 5000) return
  Player.navigating = { id: item.id, at: now }
  Utils.youtubeNavigate(`/watch?v=${item.video.id}#${Config.PLAYER_HASH}`)
}

/**
 * @param {YTKNQueueItem} item
 * @param {HTMLVideoElement} video
 * @param {YTKNState} state
 */
async function startSong(item, video, state) {
  console.log('YTKN Starting song', item.video.title)
  Player.item = item
  Player.ended = false
  Player.startedOnce = true
  Player.navigating = null
  attachVideo(video)
  Queue.setActive(0)

  video.playbackRate = parseFloat(item.speed) || 1
  video.volume = state.volume ?? 1
  syncAdjustments(item)

  // Carry on from where a reload left off
  const position = await PlayerLink.loadPosition(item.id)
  if (Player.item?.id !== item.id) return
  Player.startedId = item.id
  release(video)
  if (state.titleCards && position < 2) {
    showTitleCard(item, state)
  } else {
    video.currentTime = position >= 2 ? position : 0.01
    video.play()
  }
}

function stopSong() {
  // Skipped during its intro: stop the announcement too
  if (Player.titleCardActive) Voice.stop()
  Player.item = null
  Player.startedId = null
  Player.ended = false
  hideTitleCard()
}

/* Holding songs until they're started */

/**
 * YouTube starts playing each song the moment it loads it, a moment before
 * the Player has started it (and paused it for the intro title card), so
 * until then it's kept paused. view-flag.js does the same while the page
 * loads. (Not muted: YouTube mutes and unmutes the video itself as it loads.)
 * @param {HTMLVideoElement} video
 */
function hold(video) {
  video.ytknHeld = true
  video.pause()
}

/**
 * The Player has started the song (or it's an advert): stop holding it.
 * It doesn't play it: whoever releases it does that.
 * @param {HTMLVideoElement | null | undefined} video
 */
function release(video) {
  if (video) video.ytknHeld = false
}

/** Is the Player on a song it hasn't finished starting (see startSong) */
function isUnstarted() {
  return !Player.item || Player.startedId !== Player.item.id
}

/** Back to normal YouTube: nothing's held back */
function releaseAll() {
  document.querySelectorAll('video').forEach(release)
}

/**
 * Something started playing in the Player: hold it if it's a song the
 * Player hasn't started yet. Adverts play as normal.
 * @param {Event} event
 */
function holdUnstarted(event) {
  const video = event.target
  if (!(video instanceof HTMLVideoElement) || !video.closest('#movie_player') || !ViewMode.isPlayer()) return
  if (isAdShowing()) release(video)
  else if (isUnstarted()) hold(video)
}

/**
 * Listens to the video element. YouTube reuses the same element for every
 * video (and for ads), so every handler checks what's actually playing.
 * @param {HTMLVideoElement} video
 */
function attachVideo(video) {
  if (Player.videoElement === video) return
  Player.videoElement = video

  let lastSaved = 0
  video.addEventListener('timeupdate', async () => {
    if (!Player.item || Player.ended || Player.titleCardActive || isAdShowing()) return

    // Save the position now and again so a reload can resume the song. This
    // is kept out of the queue, which the Kiosk is editing at the same time.
    if (Date.now() - lastSaved > 2000) {
      lastSaved = Date.now()
      PlayerLink.savePosition(Player.item.id, video.currentTime)

      // Fill in the duration (once) if it couldn't be read when the song was queued
      if (!Player.item.video.duration && Number.isFinite(video.duration)) {
        Player.item.video.duration = video.duration
        const queue = await Queue.load()
        const first = queue.items[0]
        if (first?.id === Player.item?.id && !first.video.duration) {
          first.video.duration = video.duration
          await Queue.save(queue)
        }
      }
    }
  })

  video.addEventListener('ended', () => {
    if (Player.item && !Player.ended && !isAdShowing()) songEnded()
  })

  // YouTube autoplays; keep the video paused behind the title card
  video.addEventListener('play', () => {
    if (Player.titleCardActive && !isAdShowing()) video.pause()
  })

  // So the Kiosk's controls respond straight away
  for (const type of ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting', 'playing', 'canplay']) {
    video.addEventListener(type, () => publishStatus(true))
  }
}

/* The end of a song */

/**
 * A song plays to the end of its video, unless it goes quiet before then
 * and stays quiet (an outro of silence, or the channel's logo), and that's
 * not turned off (state.skipQuietEnds): in its last this many seconds of video
 */
const QUIET_END_WITHIN = 30
/** As good as silent for this long (ms): it's over. (Longer than levels.mjs's SILENT_FOR, so a copy of the sound that's gone dead has been captured afresh first.) */
const QUIET_END_AFTER = 4000
/** Before it can end that way, it's sounded for this long (ms), so the sound's being measured at all */
const QUIET_END_SOUNDED = 10000
/** Its sound fading out (or quiet) for this long (ms), near the end: it's finishing */
const FADING_FOR = 1000
/** Without its sound to go by: finishing for its last seconds (s) */
const FINISHING_FOR = 3

/**
 * How long's left of the video (s), at the speed it's playing at
 */
function songLeft() {
  const video = Player.videoElement
  return (video.duration - video.currentTime) / (video.playbackRate || 1)
}

/** Near enough the end of the video for its sound to say it's finishing (see QUIET_END_WITHIN) */
function nearTheEnd() {
  const video = Player.videoElement
  return video.duration - video.currentTime < QUIET_END_WITHIN
}

/**
 * The song's over: it's gone quiet near the end and stayed that way (see
 * the tick, and state.skipQuietEnds). Or the video's ended: see attachVideo.
 */
function songOver() {
  const heard = Player.item && Levels.heard(Player.item.id)
  return !!heard && nearTheEnd() && heard.soundedFor > QUIET_END_SOUNDED && heard.quietFor > QUIET_END_AFTER
}

/**
 * The song's finishing (the animals on stage cheer): it's fading out or
 * gone quiet near the end, or without its sound to go by, it's in the last
 * few seconds of the video
 */
function songFinishing() {
  const heard = Levels.heard(Player.item.id)
  // (For a second at least, so a pause between notes isn't the end)
  if (heard && nearTheEnd() && (heard.fadingFor > FADING_FOR || heard.quietFor > FADING_FOR)) return true
  return songLeft() < FINISHING_FOR
}

async function songEnded() {
  if (Player.ended) return
  Player.ended = true
  Player.videoElement?.pause()
  const queue = await Queue.load()
  if (queue.items[0]?.id === Player.item?.id) await Queue.removeItem(0)
}

function isAdShowing() {
  return !!document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')
}

/* Layout */

let lastRect = ''

/**
 * Full screen black stage, with YouTube's player pinned over it while a song
 * is on screen
 * @param {HTMLElement | null} container The player, or null to show just the stage
 * @param {YTKNState} state
 */
function applyLayout(container, state) {
  if (Player.containerElement && Player.containerElement !== container) {
    Player.containerElement.classList.remove('ytkn-player-container')
    Player.containerElement = null
  }

  const root = document.documentElement
  root.classList.add('ytkn-player-stage')
  root.classList.toggle('ytkn-player-active', !!container)
  if (container) {
    Player.containerElement = container
    container.classList.add('ytkn-player-container')
  }
  // For the styles that lift it out of YouTube's layout (see ytkn-player.css)
  Utils.markAncestors(container, 'ytkn-around-player')

  const rectKey = `${window.innerWidth},${window.innerHeight},${!!container}`
  if (rectKey !== lastRect) {
    lastRect = rectKey
    root.style.setProperty('--ytkn-player-top', '0px')
    root.style.setProperty('--ytkn-player-left', '0px')
    root.style.setProperty('--ytkn-player-width', `${window.innerWidth}px`)
    root.style.setProperty('--ytkn-player-height', `${window.innerHeight}px`)
    // YouTube sizes the video when the window resizes
    window.dispatchEvent(new Event('resize'))
  }

  if (!Player.overlayElement?.isConnected) createOverlay()
  // Not on the empty stage between songs, nor over a song YouTube can't
  // play: they say what's happening themselves
  Player.overlayElement.querySelector('.ytkn-up-next')
    .classList.toggle('ytkn-hidden', !state.upNextBanner || !container || !!songError?.counted)
}

function removeLayout() {
  if (!Player.containerElement && !Player.overlayElement) return
  const root = document.documentElement
  root.classList.remove('ytkn-player-active', 'ytkn-player-stage')
  Player.containerElement?.classList.remove('ytkn-player-container')
  Player.containerElement = null
  Utils.markAncestors(null, 'ytkn-around-player')
  Player.overlayElement?.remove()
  Player.overlayElement = null
  Player.titleCardActive = false
  lastRect = ''
  window.dispatchEvent(new Event('resize'))
}

function createOverlay() {
  const overlay = Utils.stringToDOM(`
    <div class="ytkn-player-overlay">
      <div class="ytkn-stage-waiting ytkn-hidden">
        <div class="ytkn-stage-scene">
          <img src="${Assets.EMPTY_STAGE}" alt="" />
          <span class="ytkn-stage-waiting-text">${t('playerWaiting')}</span>
        </div>
      </div>
      <div class="ytkn-stage-loading ytkn-hidden">
        <img class="ytkn-stage-loading-bg" alt="" />
        <div class="ytkn-stage-loading-card">
          <span class="ytkn-stage-spinner"></span>
          <span class="ytkn-stage-loading-label">${t('playerNextUp')}</span>
          <span class="ytkn-stage-loading-title"></span>
          <span class="ytkn-stage-loading-singer"><img alt="" /><span></span></span>
        </div>
      </div>
      <div class="ytkn-stage-loading ytkn-stage-error ytkn-hidden">
        <img class="ytkn-stage-loading-bg" alt="" />
        <div class="ytkn-stage-loading-card">
          <span class="ytkn-stage-error-icon">${Icon('warning')}</span>
          <span class="ytkn-stage-loading-label">${t('playerCantPlay')}</span>
          <span class="ytkn-stage-loading-title"></span>
          <span class="ytkn-stage-error-reason"></span>
          <span class="ytkn-stage-error-next"></span>
        </div>
      </div>
      <div class="ytkn-stage-requests ytkn-hidden">
        <div class="ytkn-stage-requests-code"></div>
        <span class="ytkn-stage-requests-text">${t('requestsScan')}</span>
      </div>
      <div class="ytkn-up-next"></div>
      <div class="ytkn-stage-key-prompt ytkn-hidden">${t('playerKeyPrompt')}</div>
      <div class="ytkn-stage-toolbar">
        <button class="ytkn-stage-btn" ytkn-action="play" title="${t('playPause')}">${Icon('pause')}</button>
        <button class="ytkn-stage-btn" ytkn-action="next" title="${t('nextSong')}">${Icon('next')}</button>
        <button class="ytkn-stage-btn" ytkn-action="fullscreen" title="${t('fullScreen')}">${Icon('fullscreen')}</button>
        <button class="ytkn-stage-btn" ytkn-action="exit" title="${t('closePlayer')}">${Icon('close')}</button>
      </div>
    </div>
  `)
  document.body.append(localize(overlay))
  Player.overlayElement = overlay
  bindTips(overlay)

  overlay.querySelector('[ytkn-action=play]').addEventListener('click', () => Player.togglePlay())
  // During the intro it skips just that, to the song
  overlay.querySelector('[ytkn-action=next]').addEventListener('click', () => {
    if (Player.titleCardActive) Player.skipIntro()
    else Player.skip()
  })
  overlay.querySelector('[ytkn-action=fullscreen]').addEventListener('click', () => Player.toggleFullscreen())
  overlay.querySelector('[ytkn-action=exit]').addEventListener('click', () => Player.close())

  // Show the toolbar and cursor only while the mouse moves
  let idleTimer
  const wake = () => {
    overlay.classList.add('ytkn-awake')
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => overlay.classList.remove('ytkn-awake'), 2500)
  }
  document.addEventListener('mousemove', () => {
    if (overlay.isConnected) wake()
  })
}

let lastOverlayUpdate = 0


/**
 * @param {YTKNQueue} queue
 * @param {YTKNState} state
 * @param {boolean} onSong Is a song's video on screen
 */
function updateOverlay(queue, state, onSong) {
  if (!Player.overlayElement) return
  updateStage(queue, state, onSong)
  if (Date.now() - lastOverlayUpdate < 500) return
  lastOverlayUpdate = Date.now()

  const playButton = Player.overlayElement.querySelector('[ytkn-action=play]')
  const icon = Player.videoElement?.paused ? Icon('play') : Icon('pause')
  if (playButton.innerHTML !== icon) playButton.innerHTML = icon

  if (!state.upNextBanner) return
  const banner = Player.overlayElement.querySelector('.ytkn-up-next')
  const video = Player.videoElement
  const remaining = video && Player.item ? songLeft() : undefined
  const html = upNextHtml(queue, state, remaining)
  if (banner.innerHTML !== html) banner.innerHTML = html
}

/**
 * What's on screen when a song's video isn't: the next song while it loads,
 * or the empty stage when nothing is queued. Runs every tick, so it never
 * shows the wrong one, even for a moment.
 * @param {YTKNQueue} queue
 * @param {YTKNState} state
 * @param {boolean} onSong Is a song's video on screen
 */
function updateStage(queue, state, onSong) {
  const current = queue.items[0]
  updateErrorCard(current)
  updateRequestsCode(state, onSong, !!current)
  Player.overlayElement.querySelector('.ytkn-stage-waiting').classList.toggle('ytkn-hidden', onSong || !!current)
  const loading = Player.overlayElement.querySelector('.ytkn-stage-loading:not(.ytkn-stage-error)')
  loading.classList.toggle('ytkn-hidden', onSong || !current)
  if (!current) return

  const key = `${current.id}|${current.name}`
  if (loading.getAttribute('ytkn-item') === key) return
  loading.setAttribute('ytkn-item', key)
  const name = current.name || Singers.EVERYONE
  const roster = [Singers.EVERYONE, ...(state.singers ?? []).filter(singer => !Singers.isEveryone(singer))]
  // mqdefault, not the hqdefault YouTube preloads (see the Kiosk's preview)
  loading.querySelector('.ytkn-stage-loading-bg').src = Utils.videoImage(current.video.id, 'mqdefault')
  loading.querySelector('.ytkn-stage-loading-title').textContent = current.video.title
  loading.querySelector('.ytkn-stage-loading-singer img').src = Singers.avatarURL(Singers.split(name)[0] ?? name, state.avatars ?? {}, roster)
  loading.querySelector('.ytkn-stage-loading-singer span').textContent = Singers.label(current.name)
}

/**
 * Song requests' QR code (see requests.mjs), for guests to scan from their
 * seats, in the top corner: big on the empty stage, smaller while the next
 * song loads, and small on the intro's title card and, unless it's turned
 * off (requestsCodeOnSong), while a song plays. Never over a song YouTube
 * can't play (which says what's happening itself).
 * @param {YTKNState} state
 * @param {boolean} onSong Is a song's video on screen
 * @param {boolean} queued Is there a song to come
 */
function updateRequestsCode(state, onSong, queued) {
  const code = Player.overlayElement.querySelector('.ytkn-stage-requests')
  const failing = !Player.overlayElement.querySelector('.ytkn-stage-error').classList.contains('ytkn-hidden')
  const size = !Requests.isOn(state) || failing ? null
    : Player.titleCardActive ? 'small'
    : onSong ? (state.requestsCodeOnSong ? 'small' : null)
    : queued ? 'medium' : 'big'
  code.classList.toggle('ytkn-hidden', !size)
  // (Who's up next makes room for it, see .ytkn-up-next)
  Player.overlayElement.classList.toggle('ytkn-requests-code-shown', !!size)
  if (!size) return
  if (code.getAttribute('ytkn-size') !== size) code.setAttribute('ytkn-size', size)
  if (code.getAttribute('ytkn-link') !== state.requestsLink) {
    code.setAttribute('ytkn-link', state.requestsLink)
    code.querySelector('.ytkn-stage-requests-code').innerHTML = qrSvg(state.requestsLink)
  }
}

/**
 * Over everything while YouTube can't play the song: which song, what
 * YouTube says, and that it's being skipped (or, after too many in a row,
 * that the Player's waiting for the host)
 * @param {YTKNQueueItem | undefined} current
 */
function updateErrorCard(current) {
  const card = Player.overlayElement.querySelector('.ytkn-stage-error')
  const error = songError?.counted && songError.itemId === current?.id ? songError : null
  card.classList.toggle('ytkn-hidden', !error)
  if (!error) return
  const key = `${error.itemId}|${error.reason}|${error.waiting}`
  if (card.getAttribute('ytkn-error') === key) return
  card.setAttribute('ytkn-error', key)
  card.querySelector('.ytkn-stage-loading-bg').src = Utils.videoImage(current.video.id, 'mqdefault')
  card.querySelector('.ytkn-stage-loading-title').textContent = current.video.title
  card.querySelector('.ytkn-stage-error-reason').textContent = error.reason
  card.querySelector('.ytkn-stage-error-next').textContent = error.waiting ? t('playerSongsFailing') : t('playerSkippingSong')
}

/**
 * The browser won't change the key or hold the audio back (for the lyrics)
 * until this tab has been clicked
 * @param {boolean} show
 * @param {boolean=} forKey For a key change (or else just the lyrics)
 */
function updateKeyPrompt(show, forKey = true) {
  const prompt = Player.overlayElement?.querySelector('.ytkn-stage-key-prompt')
  if (!prompt) return
  prompt.classList.toggle('ytkn-hidden', !show)
  const text = forKey ? t('playerKeyPrompt') : t('playerLyricsPrompt')
  if (show && prompt.textContent !== text) prompt.textContent = text
}

/* Title card */

/** When the voice starts, after the card and its fanfare (ms) */
const TITLE_CARD_VOICE_AT = 1000
/** The pause between the voice and the song (ms) */
const TITLE_CARD_PAUSE = 700
/** The longest the voice can take before the song starts anyway (ms) */
const TITLE_CARD_VOICE_LIMIT = 8000
/** How long the card shows with the voice off: long enough for the fanfare (ms) */
const TITLE_CARD_SILENT = 3000

/**
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 */
function showTitleCard(item, state) {
  Player.titleCardActive = true
  Player.videoElement?.pause()
  publishStatus(true)

  const titleCardElement = Utils.stringToDOM(titleCardHtml(item))
  // (under the toolbar, which stays usable)
  Player.overlayElement.querySelector('.ytkn-stage-toolbar').before(titleCardElement)
  showIntroToolbar(true)
  Jingle.play(state.volume ?? 1)

  // Stop if the song changes (e.g. skipped) while the card is up
  const stillCurrent = () => Player.item?.id === item.id && titleCardElement.isConnected

  let started = false
  const startSong = () => {
    if (started || !stillCurrent()) return
    started = true
    hideTitleCard()
    Player.videoElement.currentTime = 0.01
    Player.videoElement.play()
  }

  // Who's up, out loud too unless that's turned off in the Kiosk, once the
  // fanfare's got going. The song starts just after: straight after the
  // voice, or once the fanfare's done without it.
  setTimeout(() => {
    if (!stillCurrent()) return
    if (!state.voice) return setTimeout(startSong, TITLE_CARD_SILENT - TITLE_CARD_VOICE_AT)
    // In case the voice never finishes
    setTimeout(startSong, TITLE_CARD_VOICE_LIMIT)
    rememberTonight(item, state).then(fact => {
      if (!stillCurrent()) return
      Voice.say(Voice.announcement(item.name, item.video.title, fact), state)
        .then(() => setTimeout(startSong, TITLE_CARD_PAUSE))
    })
  }, TITLE_CARD_VOICE_AT)
}

/** What the host last said about tonight, so it isn't the same again next song (see HostMemory) */
let lastFact = null

/**
 * Now and then, something about tonight for the announcement (see HostMemory)
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 * @returns {Promise<YTKNFact | null>}
 */
async function rememberTonight(item, state) {
  try {
    const goes = Stats.goes(await History.load())
    const fact = HostMemory.fact(item, goes, { sessionStart: state.sessionStart, last: lastFact })
    lastFact = fact?.key ?? null
    return fact
  } catch (error) {
    console.debug('YTKN HostMemory', error)
    return null
  }
}

function hideTitleCard() {
  if (!Player.titleCardActive) return
  Player.titleCardActive = false
  Player.overlayElement?.querySelector('.ytkn-title-card')?.remove()
  showIntroToolbar(false)
  publishStatus(true)
  if (languageChanged) redrawOverlay()
}

/**
 * The toolbar during a song's intro: no play / pause (there's nothing to
 * pause), and skip skips the intro rather than the song
 * @param {boolean} intro
 */
function showIntroToolbar(intro) {
  const overlay = Player.overlayElement
  if (!overlay) return
  overlay.classList.toggle('ytkn-stage-intro', intro)
  overlay.querySelector('[ytkn-action=next]')?.setAttribute('title', intro ? t('skipIntro') : t('nextSong'))
}

/** A new language was picked during a song's intro: change over once it's done */
let languageChanged = false

/**
 * The overlay again in a new language (picked in the popup). Not during a
 * song's intro, which waits until it's finished: the next tick puts it back.
 */
function redrawOverlay() {
  languageChanged = Player.titleCardActive
  if (languageChanged || !Player.overlayElement) return
  Player.overlayElement.remove()
  Player.overlayElement = null
}

onLanguageChange(redrawOverlay)
