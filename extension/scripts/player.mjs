import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { State } from './state.mjs'
import { Assets } from './assets.mjs'
import { ViewMode } from './view-mode.mjs'
import { titleCardHtml } from './title-card.mjs'
import { CardThemes } from './card-themes.mjs'
import { PlayerLink } from './player-link.mjs'
import { Pitch } from './pitch.mjs'
import { Icon } from './svg.mjs'
import { Singers } from './singers.mjs'
import { Jingle } from './jingle.mjs'
import { Voice } from './voice.mjs'
import { History } from './history.mjs'
import { HostMemory } from './host-memory.mjs'
import { Stats } from './stats.mjs'
import { dir, localize, onLanguageChange, t } from './i18n.mjs'
import { TabTitle } from './tab-title.mjs'
import { VideoDelay } from './video-delay.mjs'
import { clampLyrics, LyricsMemory } from './lyrics.mjs'
import { Levels } from './levels.mjs'
import { bindTips, setTip } from './info-tip.mjs'
import { drawUpNext, upNextHtml } from './up-next.mjs'
import { PlayerErrors } from './player-errors.mjs'
import { NightAwards } from './night-awards.mjs'
import { StageAnimals } from './stage-animals.mjs'
import { Requests } from './requests.mjs'
import { qrSvg } from './qr.mjs'
import { YouTubeDom } from './youtube-dom.mjs'
import { YouTubeChanges } from './youtube-changes.mjs'
import { RemoteConfig } from './remote-config.mjs'
import { Search } from './search.mjs'
import { OneScreen } from './one-screen.mjs'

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
    // (Once: its card theme, ready for the first song's intro)
    if (!themePrepared) themePrepared = State.load().then(state => CardThemes.prepare(state))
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
    release(Player.videoElement)
    Player.videoElement.currentTime = 0.01
    Player.videoElement.play()
  },

  togglePlay() {
    const video = Player.videoElement
    if (Player.titleCardActive) {
      flashPlayState(!introClock.paused)
      return toggleIntro()
    }
    if (!video) return
    if (video.paused) {
      pausedOnPurpose = false
      video.play()
      flashPlayState(false)
    } else {
      pausedOnPurpose = true
      video.pause()
      flashPlayState(true)
    }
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
   * One screen is the host's own tab, which stays, as YouTube.
   */
  async close() {
    if (ViewMode.isOneScreen()) return Player.exit()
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
    OneScreen.stop()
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

/** @type {Promise<void> | null} */
let themePrepared = null

// Closed (or reloaded): tell the Kiosk now, rather than let it find out when
// the status goes stale, while presses of its play button go nowhere
window.addEventListener('pagehide', () => {
  if (ViewMode.isPlayer()) PlayerLink.closed()
})

// Follow the Kiosk's changes (queue, speed, key, volume) straight away
// rather than on the next tick, which a background tab only gets once a second
Queue.addChangeListener(() => ViewMode.isPlayer() && Player.run(true))
State.addChangeListener(() => ViewMode.isPlayer() && Player.run(true))
// One screen's drawer opened or closed: the song makes room for it, or fills the screen again
OneScreen.onChange(() => ViewMode.isPlayer() && Player.run(true))
// The card theme ready before the next song's intro (so it isn't held up)
State.addChangeListener((state, old) => {
  if (ViewMode.isPlayer() && state.cardTheme !== old?.cardTheme) CardThemes.prepare(state)
})

PlayerLink.onCommand(({ action, value }) => {
  if (!ViewMode.isPlayer()) return
  if (action === 'toggle-play') Player.togglePlay()
  if (action === 'restart') Player.restart()
  if (action === 'skip-intro') Player.skipIntro()
  if (action === 'seek') Player.seek(value)
  if (action === 'play-awards') replayAwards(value)
})

/**
 * A night gone by's awards again, from the Kiosk's history: the song
 * playing pauses for them, and the stage comes back after
 * @param {{ from: number, to: number, heading: string }} night Its first and last songs' times, and its date
 */
async function replayAwards({ from, to, heading }) {
  // (not over a title card, which would start its song underneath)
  if (Player.titleCardActive || !ViewMode.isPlayer()) return
  const [history, state] = await Promise.all([History.load(), State.load()])
  const goes = Stats.goes(history).filter(entry => entry.when >= from && entry.when <= to)
  if (!goes.length || Player.titleCardActive) return
  if (Player.videoElement && !Player.videoElement.paused) {
    pausedOnPurpose = true
    Player.videoElement.pause()
  }
  NightAwards.show(state, () => {}, { goes, heading })
}

// Hold each song from the moment YouTube starts playing it until the Player
// has started it itself (see hold). Media events don't bubble, so this
// listens as they pass the document on the way down.
document.addEventListener('play', holdUnstarted, true)
document.addEventListener('playing', holdUnstarted, true)
// view-flag.js held videos while the page loaded, until this script took over
if (globalThis.ytknEarlyHold) document.removeEventListener('play', globalThis.ytknEarlyHold, true)

async function tick() {
  const state = await State.load()
  const container = YouTubeDom.watchPlayer()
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
    claimMediaKeys(false)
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
  claimMediaKeys(true)

  TabTitle.keep('player', t('playerTitle'))
  let queue = await Queue.load()

  // Opened on a video with an empty queue: queue that video, once YouTube's
  // shown which it is (see openedOn)
  if (!Player.startedOnce && watchId && queue.items.length === 0) {
    const video = await openedOn(watchId)
    if (video) queue = await Queue.add({ name: '', speed: 1, lyrics: await LyricsMemory.get(video.id), video })
  }

  const current = queue.items[0] ?? null

  // Keep up with the host marking it as the last song of the night, or not,
  // and with songs queued after it
  if (Player.item && Player.item.id === current?.id) Player.item.last = Queue.isLastSong(queue, current)

  // The loaded song is no longer first in the queue (skipped, removed or finished)
  if (Player.item && Player.item.id !== current?.id) {
    const finished = Player.item
    const duringIntro = Player.titleCardActive
    // (sung to the end, or skipped here, rather than taken out of the queue in the Kiosk)
    const done = Player.ended
    stopSong()
    if (!current) {
      Player.videoElement?.pause()
      if (finished.last && done && !duringIntro) {
        // The host said that was the last song: that's the night, with its awards
        await State.update({ on: false, endWithAwards: true, ...Requests.ended(state) })
      } else if (state.titleCards && state.voice && !duringIntro) {
        // The queue's run out: ask for more, unless the song never got going
        Voice.say(Voice.queueEmpty(finished.name), state)
      }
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
  noticeMissingPlayer(watchId, container)
  // The song's length, to tell an advert from it (see adState)
  songLength = current && watchId === current.video.id && current.video.duration
    ? { itemId: current.id, seconds: current.video.duration }
    : null

  // Nothing to sing: keep the last song's page quiet behind the stage
  if (!current && Player.videoElement && !Player.videoElement.paused && !isAdShowing()) {
    Player.videoElement.pause()
  }

  const video = container ? YouTubeDom.mainVideo(container) : null
  if (video) {
    // Adverts play as normal (including one held before it was known to be
    // an advert, which stays held until it's playing: see playHeldAdvert);
    // a song that's started before the Player starts it doesn't
    if (isAdShowing()) playHeldAdvert(video)
    else if (isUnstarted() && !video.paused) hold(video)
  }
  // A song YouTube can't play: say so, then skip it
  checkSongError(current, watchId)
  if (onQueuedSong && video) {
    // Start the song once YouTube has loaded it and any ads have finished
    const loadedId = YouTubeDom.loadedVideoId()
    // (Not while the signs of an advert disagree: see adState)
    if (current && !Player.item && !songError && loadedId === current.video.id && adState() === 'no' && video.readyState >= 1) {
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
  // A song that stopped by itself (see resumeUnexpectedPause)
  resumeUnexpectedPause(onSong)
  // Gone quiet near the end: it's over (unless that's turned off in the Kiosk's settings)
  if (onSong && state.skipQuietEnds && songOver()) songEnded()

  updateOverlay(queue, state, onQueuedSong)
  StageAnimals.update(Player.overlayElement, state, {
    // (The queue's, so who's singing is as it is now, changed or not)
    item: onSong ? current : null,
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
    paused: loaded ? isPaused() : true,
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

/*
 * These can be changed by the website's file (see remote-config.mjs), so
 * they're read each time
 */
/** How long YouTube has to keep showing an error before it counts, so a flash of one while it changes videos doesn't (ms) */
const ERROR_AFTER = () => RemoteConfig.number('errorAfter', 2500)
/** How long the Player says it can't play a song before skipping it (ms) */
const SKIP_AFTER = () => RemoteConfig.number('skipAfter', 6000)
/**
 * A song that hasn't started this long after its page opened, with no
 * advert on, is one YouTube can't play, however YouTube shows that (or if
 * it shows nothing, or shows it in a way PlayerErrors doesn't know yet) (ms)
 */
const STUCK_AFTER = () => RemoteConfig.number('stuckAfter', 45000)
/**
 * After this many songs in a row YouTube can't play, the Player stops
 * skipping them and waits for the host: by then it's probably YouTube
 * (signed out, offline, its robot check) rather than the songs, and
 * skipping would empty the whole queue in a minute
 */
const FAILS_BEFORE_WAITING = () => RemoteConfig.number('failsBeforeWaiting', 2)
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
  const stuck = now - waitingToStart.at > STUCK_AFTER()
  const found = ad ? null : PlayerErrors.find()
  if (found === null && !stuck) {
    // None, or it went away (YouTube recovered by itself)
    songError = null
    return
  }

  const reason = found?.reason || t('songDidntStart')
  songError ??= { itemId: current.id, title: current.video.title, reason, since: now, counted: false, skipAt: null, waiting: false }
  songError.reason = reason
  if (!songError.counted && now - songError.since >= ERROR_AFTER()) {
    // An error in YouTube's player may be a passing one: the page again
    // first, once (see retrySong)
    if (found?.kind === 'player' && retrySong(current)) return
    console.log('YTKN YouTube can\'t play', current.video.title, reason)
    // It never started, and YouTube didn't say why: its signs went unnoticed
    if (!found) YouTubeChanges.note('songs', 'stuck')
    failsInARow++
    songError.counted = true
    songError.waiting = failsInARow >= FAILS_BEFORE_WAITING()
    songError.skipAt = songError.waiting ? null : now + SKIP_AFTER()
    // Partway through: stop it, and hold whatever YouTube tries next
    if (Player.item) stopSong()
    Player.videoElement?.pause()
    publishStatus(true)
  }
  if (songError.skipAt && now >= songError.skipAt) skipSongError(songError)
}

/** Remembers, through the page loading again, which song was tried again (see retrySong) */
const RETRIED_KEY = 'ytkn-retried'

/**
 * YouTube's "Something went wrong. Refresh or try again later" is sometimes
 * a passing problem. Before skipping a song for an error in YouTube's player
 * (not a video that's unavailable), load its page again, once for each
 * song, and carry on from where it got to (PlayerLink keeps the place, see
 * startSong). Not during its intro, which would start again.
 * @param {YTKNQueueItem} item
 * @returns {boolean} Whether it's trying again
 */
function retrySong(item) {
  if (Player.titleCardActive) return false
  try {
    if (sessionStorage.getItem(RETRIED_KEY) === item.id) return false
    sessionStorage.setItem(RETRIED_KEY, item.id)
  } catch {
    return false
  }
  console.log('YTKN Trying again:', item.video.title)
  // (The place it got to, now, not up to two seconds ago)
  const video = Player.videoElement
  const saving = Player.item?.id === item.id && video && video.currentTime >= 2
    ? PlayerLink.savePosition(item.id, video.currentTime)
    : Promise.resolve()
  Promise.resolve(saving).finally(() => window.location.reload())
  return true
}

/** Since when this watch page has had no player YouTube's (see noticeMissingPlayer) */
let missingPlayerSince = 0
/** How long a watch page can be without YouTube's player before it's a sign YouTube's changed it (ms) */
const MISSING_PLAYER_FOR = 15000

/**
 * On a watch page, the Player couldn't find YouTube's player for a while:
 * a sign YouTube's changed something (see YouTubeChanges)
 * @param {string | null} watchId
 * @param {Element | null} container
 */
function noticeMissingPlayer(watchId, container) {
  if (!watchId || container) {
    missingPlayerSince = 0
    return
  }
  missingPlayerSince ||= Date.now()
  if (Date.now() - missingPlayerSince > MISSING_PLAYER_FOR) YouTubeChanges.note('player', 'watchPlayer')
}

/** @type {{ id: string, video: Promise<YTKNVideo | null> | YTKNVideo | null } | null} See openedOn */
let openedOnVideo = null
/** When this page's video started being looked for (see openedOn) */
let openedOnSince = 0
/** How long to wait for YouTube to show the video's title before looking it up instead (ms) */
const TITLE_WAIT = 5000

/**
 * The Player was opened on a video's page with nothing queued: that video,
 * once YouTube has shown its title (see Utils.currentVideo). If it hasn't
 * within a few seconds, YouTube's data for the video instead (one request,
 * once).
 * @param {string} id
 * @returns {Promise<YTKNVideo | null>} null: not yet
 */
async function openedOn(id) {
  const fromPage = Utils.currentVideo()
  if (fromPage) return fromPage
  if (openedOnVideo?.id !== id) {
    openedOnVideo = { id, video: null }
    openedOnSince = Date.now()
  }
  if (Date.now() - openedOnSince < TITLE_WAIT) return null
  openedOnVideo.video ??= Search.video(id).then(([video]) => video ?? null, () => null)
  return openedOnVideo.video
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
  pausedOnPurpose = false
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
  if (Player.titleCardActive) {
    endIntro()
    Voice.stop()
  }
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
  // YouTube may mark it as an advert a moment late: if so, it plays. (The
  // tick does this too, but a tab in the background only ticks once a second.)
  for (const after of [500, 1500, 3000]) {
    setTimeout(() => {
      if (video.ytknHeld && ViewMode.isPlayer() && isAdShowing()) playHeldAdvert(video)
    }, after)
  }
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
  if (!(video instanceof HTMLVideoElement) || !ViewMode.isPlayer() || video.closest('[ytkn]')) return
  if (!YouTubeDom.moviePlayer()?.contains(video)) return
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

  // YouTube autoplays; keep the video paused behind the title card. Held,
  // so if it turns out to be an advert YouTube marked late, it's played
  // after all (see playHeldAdvert)
  video.addEventListener('play', () => {
    if (Player.titleCardActive && !isAdShowing()) hold(video)
  })

  // Who paused it (see resumeUnexpectedPause)
  video.addEventListener('pause', () => {
    pausedByInput = Date.now() - lastInputAt < INPUT_PAUSES_WITHIN
  })
  video.addEventListener('play', () => {
    pausedByInput = false
    pausedOnPurpose = false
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

/* Adverts */

/** @type {{ itemId: string, seconds: number } | null} The first song's length, while on its page (see tick) */
let songLength = null

/**
 * When an advert's only sign is its length, how long it must stay so before
 * it's taken for an advert and played (ms): not a moment while YouTube
 * changes videos
 */
const AD_LENGTH_FOR = 1500
/**
 * How long the signs can disagree before the Player trusts YouTube's class
 * and starts the song anyway (ms): a song whose length was wrong in the
 * queue still plays, only late
 */
const AD_DOUBT_FOR = 60000

/** @type {{ key: string, since: number } | null} Since when the video's length has been off */
let lengthDoubt = null
/** @type {Set<string>} Songs played at a length other than the queue's (see AD_DOUBT_FOR) */
const trustedLengths = new Set()

/**
 * Is an advert on? YouTube marks its player with a class, which the
 * Player relied on alone: without it, it took the advert for the song,
 * showed the intro, then rewound the advert, and YouTube's player failed.
 * So it also looks for the advert's UI, and at the video's length: an
 * advert is rarely within a few seconds of the song's.
 *
 * - 'yes': YouTube's class or the advert's UI says so, or the length's been
 *   off for long enough to play it as an advert
 * - 'doubt': the length's off, but not for long: don't start the song yet
 * - 'no'
 * @returns {'yes' | 'doubt' | 'no'}
 */
function adState() {
  const video = Player.videoElement ?? YouTubeDom.mainVideo()
  const signs = YouTubeDom.advertSigns({ video, songLength: songLength?.seconds })
  if (signs.byClass) return 'yes'
  if (signs.byUi) {
    YouTubeChanges.note('advert', 'ui')
    return 'yes'
  }
  if (!signs.byLength) {
    lengthDoubt = null
    return 'no'
  }
  const key = `${songLength.itemId}|${Math.round(video.duration)}`
  if (trustedLengths.has(key)) return 'no'
  if (lengthDoubt?.key !== key) lengthDoubt = { key, since: Date.now() }
  const doubtingFor = Date.now() - lengthDoubt.since
  if (doubtingFor > AD_DOUBT_FOR) {
    // Not an advert, then: the queue had the song's length wrong. Or one
    // YouTube no longer marks in any way the Player knows.
    trustedLengths.add(key)
    YouTubeChanges.note('advert', 'length')
    return 'no'
  }
  return doubtingFor > AD_LENGTH_FOR ? 'yes' : 'doubt'
}

function isAdShowing() {
  return adState() === 'yes'
}

/**
 * An advert held back before it was known to be one (by hold, or by
 * view-flag.js) plays. It stays held until it's playing, as playing can be
 * interrupted, by YouTube or by a pause of the Player's just before: if it
 * were let go first, nothing would play it again, and the song after it
 * would never start.
 * @param {HTMLVideoElement} video
 */
function playHeldAdvert(video) {
  if (!video.ytknHeld) return
  if (video.paused) video.play().catch(() => {})
  else release(video)
}

/* Songs that stop by themselves */

/** The host paused the song (from Karaoke Controls or the Player's button) */
let pausedOnPurpose = false
/** When someone last pressed a key or clicked on the Player's own page (YouTube's keys pause it) */
let lastInputAt = 0
/**
 * Next, on the Player's own bar (and its media key): during the intro it
 * skips just that, to the song. On one screen, where anyone walking past
 * could press it, it asks first (see OneScreen.skip).
 */
function next() {
  if (Player.titleCardActive) Player.skipIntro()
  else if (ViewMode.isOneScreen()) OneScreen.skip()
  else Player.skip()
}

/**
 * The keyboard's media keys (and headphones' buttons, and Chrome's own media
 * controls) work the Player as its own buttons do. Left to YouTube, a pause
 * from one isn't anyone here pausing (it's no key press the page sees), so
 * the Player would press play again a few seconds later (see
 * resumeUnexpectedPause); and next would go to YouTube's own next video,
 * not the queue's. YouTube sets its own as each video loads, so they're set
 * again on every tick.
 * @type {Record<string, () => void>}
 */
const MEDIA_ACTIONS = {
  play: () => {
    if (isPaused()) Player.togglePlay()
  },
  pause: () => {
    if ((Player.titleCardActive || Player.videoElement) && !isPaused()) Player.togglePlay()
  },
  nexttrack: () => next(),
  previoustrack: () => Player.restart(),
}
let mediaKeysClaimed = false

/**
 * @param {boolean} on The Player's (or, off, back to YouTube's: it sets its
 *   own again with the next video)
 */
function claimMediaKeys(on) {
  if (!on && !mediaKeysClaimed) return
  mediaKeysClaimed = on
  for (const [action, handler] of Object.entries(MEDIA_ACTIONS)) {
    try {
      navigator.mediaSession?.setActionHandler(/** @type {MediaSessionAction} */ (action), on ? handler : null)
    } catch {
      // (An action this browser doesn't have)
    }
  }
}

/** Someone pressed a key or clicked just before the song paused: they paused it */
let pausedByInput = false
/** How soon before a pause a key or click counts as what paused it (ms) */
const INPUT_PAUSES_WITHIN = 1500
/** @type {{ itemId: string, since: number, pressed: boolean } | null} The song paused, not by anyone here */
let unexpectedPause = null
/** How long a song can stay paused by itself before the Player presses play (ms) */
const RESUME_AFTER = 3000

for (const type of ['keydown', 'pointerdown']) {
  document.addEventListener(type, event => {
    if (event.isTrusted) lastInputAt = Date.now()
  }, true)
}

/**
 * Once, a song stopped on the Player seconds in (just after an advert on
 * the preview) and stayed paused: not an error, so nothing skipped it, and
 * nothing pressed play. When a song the Player started is paused, and
 * nobody paused it (in Karaoke Controls, or on the Player's own page), it
 * presses play, once for each time it stops.
 * @param {boolean} onSong Is the loaded song on (not its intro or an advert)
 */
function resumeUnexpectedPause(onSong) {
  const video = Player.videoElement
  const stopped = onSong && !!video && video.paused && !video.ended && !Player.ended && !songError
    && !pausedOnPurpose && !pausedByInput && Player.startedId === Player.item?.id
  if (!stopped) {
    if (video && !video.paused) unexpectedPause = null
    return
  }
  if (unexpectedPause?.itemId !== Player.item.id) unexpectedPause = { itemId: Player.item.id, since: Date.now(), pressed: false }
  if (unexpectedPause.pressed || Date.now() - unexpectedPause.since < RESUME_AFTER) return
  unexpectedPause.pressed = true
  console.log('YTKN The song stopped by itself: playing it again', { held: !!video.ytknHeld, time: video.currentTime })
  release(video)
  video.play().catch(() => {})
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
  const oneScreen = ViewMode.isOneScreen()
  root.classList.add('ytkn-player-stage')
  root.classList.toggle('ytkn-player-active', !!container)
  root.classList.toggle('ytkn-one-screen', oneScreen)
  if (container) {
    Player.containerElement = container
    container.classList.add('ytkn-player-container')
  }
  // For the styles that lift it out of YouTube's layout (see ytkn-player.css)
  Utils.markAncestors(container, 'ytkn-around-player')

  // One screen: the song beside the drawer, when it's open (at the end of
  // the line: on the right, or the left in a right-to-left language). The
  // drawer's direction is our language's, not YouTube's page's (which
  // follows YouTube's language), and ytkn-rtl says which for the styles.
  const drawer = OneScreen.sharedWidth()
  const rtl = dir === 'rtl'
  root.classList.toggle('ytkn-rtl', rtl)
  const rectKey = `${window.innerWidth},${window.innerHeight},${!!container},${drawer},${rtl}`
  if (rectKey !== lastRect) {
    lastRect = rectKey
    root.style.setProperty('--ytkn-player-top', '0px')
    root.style.setProperty('--ytkn-player-left', `${rtl ? drawer : 0}px`)
    root.style.setProperty('--ytkn-player-width', `${window.innerWidth - drawer}px`)
    root.style.setProperty('--ytkn-player-height', `${window.innerHeight}px`)
    // YouTube sizes the video when the window resizes
    window.dispatchEvent(new Event('resize'))
  }

  // (Its buttons are one screen's, or not)
  if (Player.overlayElement && Player.overlayElement.classList.contains('ytkn-one-screen-overlay') !== oneScreen) {
    Player.overlayElement.remove()
    Player.overlayElement = null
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
  root.classList.remove('ytkn-player-active', 'ytkn-player-stage', 'ytkn-one-screen', 'ytkn-one-awake', 'ytkn-one-bar-shown', 'ytkn-rtl')
  Player.containerElement?.classList.remove('ytkn-player-container')
  Player.containerElement = null
  Utils.markAncestors(null, 'ytkn-around-player')
  Player.overlayElement?.remove()
  Player.overlayElement = null
  if (Player.titleCardActive) endIntro()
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
          <span class="ytkn-stage-loading-singer"><img alt="" referrerpolicy="no-referrer" /><span></span></span>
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
      ${ViewMode.isOneScreen() ? oneScreenToolbarHtml() : `<div class="ytkn-stage-toolbar">
        <button class="ytkn-stage-btn" ytkn-action="play" title="${t('playPause')}">${Icon('pause')}</button>
        <button class="ytkn-stage-btn" ytkn-action="next" title="${t('nextSong')}">${Icon('next')}</button>
        <button class="ytkn-stage-btn" ytkn-action="fullscreen" title="${t('fullScreen')}">${Icon('fullscreen')}</button>
        <button class="ytkn-stage-btn" ytkn-action="exit" title="${t('closePlayer')}">${Icon('close')}</button>
      </div>`}
    </div>
  `)
  overlay.classList.toggle('ytkn-one-screen-overlay', ViewMode.isOneScreen())
  document.body.append(localize(overlay))
  Player.overlayElement = overlay
  bindTips(overlay)

  overlay.querySelector('[ytkn-action=play]').addEventListener('click', () => Player.togglePlay())
  // During the intro it skips just that, to the song. On one screen, where
  // anyone walking past could press it, it asks first (see OneScreen.skip).
  overlay.querySelector('[ytkn-action=next]').addEventListener('click', next)
  overlay.querySelector('[ytkn-action=fullscreen]').addEventListener('click', () => Player.toggleFullscreen())
  overlay.querySelector('[ytkn-action=exit]')?.addEventListener('click', () => Player.close())

  // Show the toolbar and cursor only while the mouse moves (or the screen's
  // touched). On one screen, on the page too, for the drawer's toggle beside
  // the bar (it's Karaoke Controls', see buildDrawerToggle in kiosk.mjs).
  let idleTimer
  const root = document.documentElement
  const wake = () => {
    overlay.classList.add('ytkn-awake')
    root.classList.toggle('ytkn-one-awake', ViewMode.isOneScreen())
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      overlay.classList.remove('ytkn-awake')
      root.classList.remove('ytkn-one-awake')
    }, 2500)
  }
  for (const type of ['mousemove', 'pointerdown']) {
    document.addEventListener(type, () => {
      if (overlay.isConnected) wake()
    })
  }
}

/**
 * One screen's floating bar, in place of the Player's toolbar: play or
 * pause, skip (which asks first) and full screen. The drawer's toggle comes
 * after them, from Karaoke Controls (see buildDrawerToggle in kiosk.mjs),
 * which is the way in to add a song. It's always there while no song's on
 * screen, so the empty stage has a way in, and while the drawer's open.
 */
function oneScreenToolbarHtml() {
  return `
    <div class="ytkn-stage-toolbar ytkn-one-bar">
      <button class="ytkn-stage-btn" ytkn-action="play" title="${t('playPause')}">${Icon('pause')}</button>
      <button class="ytkn-stage-btn" ytkn-action="next" title="${t('nextSong')}">${Icon('next')}</button>
      <button class="ytkn-stage-btn" ytkn-action="fullscreen" title="${t('fullScreen')}">${Icon('fullscreen')}</button>
    </div>
  `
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
  // Only when it changes: a new icon under a press would lose its click
  const icon = isPaused() ? 'play' : 'pause'
  if (playButton.getAttribute('ytkn-icon') !== icon) {
    playButton.setAttribute('ytkn-icon', icon)
    playButton.innerHTML = Icon(icon)
  }

  if (!state.upNextBanner) return
  const banner = Player.overlayElement.querySelector('.ytkn-up-next')
  const video = Player.videoElement
  const remaining = video && Player.item ? songLeft() : undefined
  drawUpNext(banner, upNextHtml(queue, state, remaining))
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
  // One screen's bar stays up while there's no song to look at (and the
  // drawer's toggle with it)
  Player.overlayElement.classList.toggle('ytkn-one-bar-shown', !onSong)
  document.documentElement.classList.toggle('ytkn-one-bar-shown', !onSong && ViewMode.isOneScreen())
  updateErrorCard(current)
  updateRequestsCode(state, onSong, !!current)
  Player.overlayElement.querySelector('.ytkn-stage-waiting').classList.toggle('ytkn-hidden', onSong || !!current)
  const loading = Player.overlayElement.querySelector('.ytkn-stage-loading:not(.ytkn-stage-error)')
  loading.classList.toggle('ytkn-hidden', onSong || !current)
  if (!current) return

  const key = `${current.id}|${current.name}`
  if (loading.getAttribute('ytkn-item') === key) return
  loading.setAttribute('ytkn-item', key)
  const name = current.name ?? ''
  const roster = [Singers.EVERYONE, ...(state.singers ?? []).filter(singer => !Singers.isEveryone(singer))]
  // mqdefault, not the hqdefault YouTube preloads (see the Kiosk's preview)
  loading.querySelector('.ytkn-stage-loading-bg').src = Utils.videoImage(current.video.id, 'mqdefault')
  loading.querySelector('.ytkn-stage-loading-title').textContent = current.video.title
  // (A request nobody's been picked for: the guest who asked for it)
  const requester = Singers.requester(current)
  const face = loading.querySelector('.ytkn-stage-loading-singer img')
  face.classList.toggle('ytkn-stage-loading-guest', !!requester)
  face.src = requester?.picture ?? Singers.avatarURL(Singers.split(name)[0] ?? name, state.avatars ?? {}, roster)
  loading.querySelector('.ytkn-stage-loading-singer span').textContent = Singers.songLabel(current)
}

/**
 * Song requests' QR code (see requests.mjs), for guests to scan from their
 * seats, in the top corner: big on the empty stage, smaller while the next
 * song loads, and small on the intro's title card and, unless it's turned
 * off (requestsCodeOnSong), while a song plays. Never over a song YouTube
 * can't play (which says what's happening itself). Each of those sizes is
 * scaled by the host's choice of size (requestsCodeSize: half to twice).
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
  const scale = String(Math.min(2, Math.max(0.5, Number(state.requestsCodeSize) || 1)))
  // (On the overlay: who's up next keeps clear of it by as much)
  if (Player.overlayElement.style.getPropertyValue('--ytkn-code-scale') !== scale) {
    Player.overlayElement.style.setProperty('--ytkn-code-scale', scale)
  }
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
 * The intro's timers, on a clock that stands still while the intro's
 * paused (see toggleIntro), so the song can't start under a paused card
 */
const introClock = {
  paused: false,
  /** @type {Set<{ run: () => void, left: number, startedAt: number, timer: number }>} */
  timers: new Set(),

  /**
   * @param {number} ms
   * @param {() => void} run
   * @returns {() => void} Cancels it
   */
  after(ms, run) {
    const timer = { run, left: ms, startedAt: 0, timer: 0 }
    introClock.timers.add(timer)
    if (!introClock.paused) introClock.start(timer)
    return () => {
      clearTimeout(timer.timer)
      introClock.timers.delete(timer)
    }
  },

  /** @param {{ run: () => void, left: number, startedAt: number, timer: number }} timer */
  start(timer) {
    timer.startedAt = Date.now()
    timer.timer = setTimeout(() => {
      introClock.timers.delete(timer)
      timer.run()
    }, timer.left)
  },

  pause() {
    introClock.paused = true
    for (const timer of introClock.timers) {
      clearTimeout(timer.timer)
      timer.left = Math.max(0, timer.left - (Date.now() - timer.startedAt))
    }
  },

  resume() {
    introClock.paused = false
    for (const timer of introClock.timers) introClock.start(timer)
  },

  /** The intro's over: none of its timers will run */
  clear() {
    for (const timer of introClock.timers) clearTimeout(timer.timer)
    introClock.timers.clear()
    introClock.paused = false
  },
}

/**
 * The announcement, while the intro's on: what it says (so it can be said
 * again, if its voice couldn't pause and was stopped instead), and whether
 * that happened
 * @type {{ say: () => void, cut: boolean } | null}
 */
let introVoice = null

/**
 * Play or pause, just pressed (on the screen, a key, Karaoke Controls or a
 * media key): a circle in the middle of the song or its card, with what
 * it's done in it, growing as it fades away. YouTube's own is hidden on the
 * Player (see ytkn-player.css).
 * @param {boolean} paused
 */
function flashPlayState(paused) {
  const overlay = Player.overlayElement
  if (!overlay?.isConnected) return
  overlay.querySelector('.ytkn-play-flash')?.remove()
  const flash = Utils.stringToDOM(`<div class="ytkn-play-flash" aria-hidden="true">${Icon(paused ? 'pause' : 'play')}</div>`)
  flash.addEventListener('animationend', () => flash.remove())
  overlay.append(flash)
}

// Tapping the song itself plays or pauses it (YouTube does that): the
// circle for it too, once it has
document.addEventListener('click', event => {
  const video = Player.videoElement
  if (!video || Player.titleCardActive || !Player.overlayElement?.isConnected) return
  if (!(event.target instanceof Element) || !event.target.closest('.html5-video-player')) return
  const was = video.paused
  setTimeout(() => {
    if (Player.videoElement === video && video.paused !== was) flashPlayState(video.paused)
  }, 100)
}, true)

/** Is the song paused, or during its intro, the intro */
function isPaused() {
  return Player.titleCardActive ? introClock.paused : !!Player.videoElement?.paused
}

/**
 * Pauses the intro where it is, mid-announcement too, or carries on: its
 * card's animations, the fanfare, the voice and the countdown to the song
 */
async function toggleIntro() {
  const frame = Player.overlayElement?.querySelector('.ytkn-card-frame')
  if (!introClock.paused) {
    introClock.pause()
    frame?.classList.add('ytkn-intro-paused')
    Jingle.pause()
    publishStatus(true)
    // (A voice that can't pause is stopped: see the announcement's end, in showTitleCard)
    await Voice.pause()
    return
  }
  introClock.resume()
  frame?.classList.remove('ytkn-intro-paused')
  Jingle.resume()
  publishStatus(true)
  if (introVoice?.cut) {
    introVoice.cut = false
    introVoice.say()
  } else {
    Voice.resume()
  }
}

/**
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 */
async function showTitleCard(item, state) {
  endIntro()
  Player.titleCardActive = true
  Player.videoElement?.pause()
  publishStatus(true)

  // The last song of the night says so, if nothing's been queued since
  const queue = await Queue.load()
  if (Player.item?.id !== item.id || !Player.titleCardActive) return
  item = { ...item, last: Queue.isLastSong(queue, item) }
  // Its theme, ready (it usually is: see prepare)
  await CardThemes.prepare(state)
  if (Player.item?.id !== item.id || !Player.titleCardActive) return

  // 16:9, black around it (see .ytkn-card-box)
  const titleCardElement = Utils.stringToDOM(`<div class="ytkn-card-frame"><div class="ytkn-card-box">${titleCardHtml(item, state)}</div></div>`)
  // (under the toolbar, which stays usable)
  Player.overlayElement.querySelector('.ytkn-stage-toolbar').before(titleCardElement)
  // Tapping it pauses it, or carries on, as tapping the song does
  titleCardElement.addEventListener('click', () => Player.togglePlay())
  showIntroToolbar(true)
  Jingle.play(state.volume ?? 1)

  // Stop if the song changes (e.g. skipped) while the card is up
  const stillCurrent = () => Player.item?.id === item.id && titleCardElement.isConnected

  let started = false
  const startSong = () => {
    if (started || !stillCurrent()) return
    started = true
    hideTitleCard()
    release(Player.videoElement)
    Player.videoElement.currentTime = 0.01
    Player.videoElement.play()
  }

  // Who's up, out loud too unless that's turned off in the Kiosk, once the
  // fanfare's got going. The song starts just after: straight after the
  // voice, or once the fanfare's done without it. All on the intro's clock,
  // which stands still while it's paused.
  introClock.after(TITLE_CARD_VOICE_AT, () => {
    if (!stillCurrent()) return
    if (!state.voice) return introClock.after(TITLE_CARD_SILENT - TITLE_CARD_VOICE_AT, startSong)
    rememberTonight(item, state).then(fact => {
      // (Not while it's paused: once it carries on)
      introClock.after(0, () => {
        if (!stillCurrent()) return
        const line = Voice.announcement(item.name, item.video.title, fact, { request: !!item.request, last: item.last })
        /** In case the voice never finishes (again from the start, if it's said again) */
        let cancelLimit = () => {}
        const say = () => {
          cancelLimit()
          cancelLimit = introClock.after(TITLE_CARD_VOICE_LIMIT, startSong)
          Voice.say(line, state).then(ended => {
            if (!stillCurrent()) return
            // Paused, with a voice that can't: it's said again when the intro carries on
            if (ended === 'interrupted' && introClock.paused && introVoice) {
              introVoice.cut = true
              return
            }
            introClock.after(TITLE_CARD_PAUSE, startSong)
          })
        }
        introVoice = { say, cut: false }
        say()
      })
    })
  })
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
  endIntro()
  Player.titleCardActive = false
  Player.overlayElement?.querySelector('.ytkn-card-frame')?.remove()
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
  const next = overlay.querySelector('[ytkn-action=next]')
  if (next) setTip(next, intro ? t('skipIntro') : t('nextSong'))
}

/**
 * The intro's over, however it ended: none of its timers run, and if it was
 * paused, nothing's left paused (a paused voice would hold up every
 * announcement after it)
 */
function endIntro() {
  const wasPaused = introClock.paused
  introClock.clear()
  introVoice = null
  if (wasPaused) {
    Voice.stop()
    Jingle.stop()
  }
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
