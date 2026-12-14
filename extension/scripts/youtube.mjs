import { Queue } from './queue.mjs'
import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { State } from './state.mjs'
import { isExtensionAlive } from './storage.mjs'
import { Alert } from './modal.mjs'
import { Dom } from './dom.mjs'
import { Player } from './player.mjs'
import { LogoColourSvg } from './svg.mjs'
import { AddItemModal } from './views/add-item-modal.mjs'
import { VideoCards } from './video-cards.mjs'
import { Search } from './search.mjs'
import { Kiosk } from './views/kiosk.mjs'
import { VideoMenu } from './video-menu.mjs'
import { PageHeader } from './page-header.mjs'
import { onLanguageChange, t } from './i18n.mjs'
import { ViewMode } from './view-mode.mjs'
import { TurnedOff } from './turned-off.mjs'
import { bindTips } from './info-tip.mjs'
import { RemoteConfig } from './remote-config.mjs'
import { YouTubeDom } from './youtube-dom.mjs'
import { watchVideo } from './watch-video.mjs'
import { Sleep } from './sleep.mjs'
import { PlayerLink } from './player-link.mjs'

/** How long to wait after YouTube changes its header before looking at it, in ms */
const HEADER_DELAY = 50

/** How long after the page loads to keep looking for a header on a page that has none (an embed, a chat popout…) */
const HEADER_SEARCH_TIME = 10000

/** @returns {HTMLElement[]} The headers that haven't had the button put in yet */
function newHeaderEnds() {
  // Where the Karaoke button goes: the buttons on the right of YouTube's
  // header, or YouTube Music's (see YouTubeDom)
  return YouTubeDom.all('headerEnds').filter(end => !end.classList.contains(Dom.classes.processed))
}

/** @type {number | null} See updateLoop */
let runInterval = null
/** The extension's gone from under this page (see runDisconnect) */
let stopped = false
/** The session's asleep: no song for a long while (see sleep.mjs) */
let asleep = false
/** This tab is the Kiosk or the Player (see updateLoop) */
let inKaraokeTab = false

const karaokeTab = () => ViewMode.isKiosk() || ViewMode.isPlayer()

/**
 * Only the Kiosk and the Player run all the time, following the queue, the
 * song and each other, and not even they while the session's asleep. An
 * ordinary YouTube tab runs no timers: it puts the button in the header
 * when the header appears (see watchHeaders), and changes it when a session
 * starts or ends.
 */
function updateLoop() {
  inKaraokeTab = karaokeTab()
  const loop = !stopped && inKaraokeTab && !asleep
  if (loop && runInterval === null) runInterval = setInterval(run, Config.ON_INTERVAL)
  if (!loop && runInterval !== null) {
    clearInterval(runInterval)
    runInterval = null
  }
}

function init() {
  State.addChangeListener((newState, oldState) => {
    const nowAsleep = !!(newState.on && newState.asleep)
    if (nowAsleep !== asleep) {
      asleep = nowAsleep
      updateLoop()
      // (The Player's last status is from before it slept: it's given a
      // moment to send a new one before the Kiosk takes it to be closed)
      if (!asleep) PlayerLink.wokeAt = Date.now()
      run()
    }
    if (newState.on === oldState.on) return
    Dom.cleanup()
    run()
  })

  // Opened as the Kiosk from the extension's menu, the Kiosk closed, the
  // Player shut… (see ViewMode.onChange)
  ViewMode.onChange(() => {
    if (karaokeTab()) Sleep.opened()
    updateLoop()
    run()
  })

  // Someone's using the Kiosk or the Player, or a song's been added to the
  // queue (from any tab): wake the session, if it's asleep
  const wakeUp = () => {
    if (asleep && inKaraokeTab && !stopped) Sleep.wake()
  }
  for (const type of ['pointerdown', 'pointermove', 'keydown']) document.addEventListener(type, wakeUp, { capture: true, passive: true })
  window.addEventListener('focus', wakeUp)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wakeUp())
  Queue.addChangeListener(wakeUp)

  // Has the extension been turned off, reloaded or updated under this page?
  // The Kiosk and Player check every time they run. Ordinary YouTube checks
  // whenever something happens, rather than every so often.
  document.addEventListener('visibilitychange', checkConnected)
  document.addEventListener('pointerdown', checkConnected, true)
  document.addEventListener('yt-navigate-finish', checkConnected)
  window.addEventListener('focus', checkConnected)

  // "Add to karaoke" / "Start a karaoke session" in YouTube's ⋮ menus
  VideoMenu.init({
    isSessionOn: async () => (await State.load()).on,
    onAdd: ({ card, watchPage }) => addVideoFromMenu(card, watchPage),
    onStart: ({ card, watchPage }) => addVideoFromMenu(card, watchPage, { start: true }),
  })

  // The fixes for YouTube's changes, if they're an hour old (see remote-config.mjs)
  if (ViewMode.isKiosk()) chrome.runtime.sendMessage({ type: 'ytkn-check-fixes' }).catch(() => {})

  if (karaokeTab()) Sleep.opened()
  watchHeaders()
  // Changing page can mean a new header
  document.addEventListener('yt-navigate-finish', placeHeadersSoon)
  // (This often starts after the page has loaded)
  if (document.readyState === 'complete') setTimeout(stopSearchingForHeaders, HEADER_SEARCH_TIME)
  else window.addEventListener('load', () => setTimeout(stopSearchingForHeaders, HEADER_SEARCH_TIME), { once: true })
  updateLoop()
  run()
}

/** @type {MutationObserver | null} See watchHeaders */
let headerObserver = null
/** @type {Element[]} What headerObserver's watching */
let watched = []
let headerTimer = 0

/**
 * Puts the button in the header as soon as YouTube adds the header, and
 * again whenever YouTube redraws it. Watches the whole page only until the
 * header's there, then just the header.
 */
function watchHeaders() {
  if (stopped) return
  const bars = YouTubeDom.all('headerBars')
  const targets = bars.length ? bars : [document.documentElement]
  if (targets.length === watched.length && targets.every((target, i) => target === watched[i])) return
  headerObserver ??= new MutationObserver(placeHeadersSoon)
  headerObserver.disconnect()
  targets.forEach(target => headerObserver.observe(target, { childList: true, subtree: true }))
  watched = targets
}

/** A page with no header (see HEADER_SEARCH_TIME): stop watching all of it */
function stopSearchingForHeaders() {
  if (watched[0] !== document.documentElement) return
  headerObserver?.disconnect()
  watched = []
}

/** A moment later, once: YouTube changes a lot at once. (Not on the next frame: background tabs have none.) */
function placeHeadersSoon() {
  if (headerTimer || stopped) return
  headerTimer = setTimeout(async () => {
    headerTimer = 0
    if (checkConnected()) return
    watchHeaders()
    placeHeaders(await State.load())
  }, HEADER_DELAY)
}

// A new language picked in the popup: the header button again, in that.
// Menu items and dialogs use it the next time they open.
onLanguageChange(() => {
  document.querySelectorAll('.ytkn-page-header').forEach(header => header.remove())
  YouTubeDom.all('headerEnds').forEach(end => end.classList.remove(Dom.classes.processed))
  placeHeadersSoon()
})

/** Starts a karaoke session in the Kiosk's own tab, from the header button or a video's menu */
async function startSession() {
  Kiosk.openInTab()
  await State.update({ on: true })
}

/**
 * Adding a video from its ⋮ menu: who's singing it, and so on (see
 * AddItemModal). With no session on, it's the first song of a new one.
 * @param {HTMLElement | null} card
 * @param {boolean} watchPage The menu under the video on a watch page
 * @param {{ start?: boolean }=} options start: start a session with it
 */
async function addVideoFromMenu(card, watchPage, { start = false } = {}) {
  if (!watchPage && !card?.isConnected) return Alert(t('couldNotReadVideo'))
  const blockReason = watchPage ? null : VideoCards.blockReason(card)
  if (blockReason) return Alert(blockReason)
  // (A video's own page: once YouTube's shown which it is, or else from its data)
  const video = watchPage ? await watchVideo() : await VideoCards.details(card)
  if (!video) return Alert(t('couldNotReadVideo'))
  // A card that didn't say how long its video is may be live: its data says
  // (see VideoCards.isLiveMaybe), rather than reading YouTube's words
  if (!watchPage && VideoCards.isLiveMaybe(card, video)) {
    // (Not found at all, if YouTube's unreachable: that's for the Player to find out)
    const checked = await Search.video(video.id).catch(() => null)
    if (checked && !checked.length) return Alert(t('liveNotSupported'))
    if (checked?.[0]?.duration) video.duration = checked[0].duration
  }
  if (!start) return AddItemModal(video, listItem => Queue.add(listItem))
  AddItemModal(video, async listItem => {
    await Queue.add(listItem, { first: true })
    await startSession()
  }, { submitLabel: t('startKaraoke') })
}

/**
 * The extension's been turned off, reloaded or updated under this page, and
 * Chrome has taken its styles away. Ordinary YouTube goes back to how it was;
 * the Kiosk and Player say what's happened (see TurnedOff), and reload
 * themselves when the extension's back.
 */
function runDisconnect() {
  if (stopped) return
  stopped = true
  updateLoop()
  headerObserver?.disconnect()
  clearTimeout(headerTimer)
  const karaokeTab = ViewMode.isKiosk() || ViewMode.isPlayer()
  for (const stop of [() => VideoMenu.stop(), () => Kiosk.shutdown(), () => Player.shutdown()]) {
    try { stop() } catch (error) { console.debug('YTKN shutdown', error) }
  }
  Dom.cleanup()
  document.querySelectorAll('.ytkn-page-header, [ytkn-menu-item], dialog.ytkn-modal, .ytkn-info-tip, .ytkn-one-notices').forEach(element => element.remove())
  if (karaokeTab) TurnedOff.show()
}

/**
 * Shuts down if the extension's gone (see runDisconnect)
 * @returns {boolean} Whether it has
 */
function checkConnected() {
  if (!stopped && !isExtensionAlive()) runDisconnect()
  return stopped
}

async function run() {
  if (checkConnected()) return
  const state = await State.load()
  if (stopped) return
  Player.run()
  Kiosk.run(state)
  placeHeaders(state)
  if (karaokeTab()) Sleep.check(state)
}

/**
 * The Karaoke button in each header that hasn't got one: Start karaoke, or
 * with a session on, open the Kiosk. YouTube stays as it is apart from that.
 * @param {YTKNState} state
 */
function placeHeaders(state) {
  if (stopped) return
  if (!state.on) {
    newHeaderEnds().forEach(headerEndElement => {
      headerEndElement.classList.add(Dom.classes.processed)
      addHeader(headerEndElement, `<div class="ytkn-page-header ytkn-state-off">
        <button class="ytkn-btn ytkn-btn-white" ytkn-action="start-session" title="${t('startKaraoke')}">
          ${LogoColourSvg()}
          <span>${t('headerKaraoke')}</span>
        </button>
      </div>`)
      headerEndElement.querySelector('[ytkn-action=start-session]').addEventListener('click', () => startSession())
    })
    return
  }

  newHeaderEnds().forEach(headerEndElement => {
    headerEndElement.classList.add(Dom.classes.processed)
    headerEndElement.querySelector('.ytkn-state-off')?.remove()
    addHeader(headerEndElement, `<div class="ytkn-page-header">
      <button class="ytkn-btn ytkn-btn-white" ytkn-action="open-kiosk" title="${t('openKaraokeControls')}">
        ${LogoColourSvg()}
        <span>${t('headerKaraoke')}</span>
      </button>
    </div>`)
    headerEndElement.querySelector('[ytkn-action=open-kiosk]').addEventListener('click', () => Kiosk.openInTab())
  })
}

/**
 * Puts our button at the start of YouTube's header buttons, shrinking it to
 * just the icon whenever it would run into the search box
 * @param {HTMLElement} headerEndElement The buttons on the right of the header (see HEADER_ENDS)
 * @param {string} html
 */
function addHeader(headerEndElement, html) {
  const header = Utils.stringToDOM(html)
  headerEndElement.prepend(header)
  bindTips(header)
  PageHeader.watch(header)
}

// Initialise the extension, with the fixes from the website, if there are
// any, before anything looks at YouTube's page (see remote-config.mjs)
await RemoteConfig.load()
const first = await State.load()
asleep = !!(first.on && first.asleep)
init()
