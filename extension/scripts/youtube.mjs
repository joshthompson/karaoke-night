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
import { Kiosk } from './views/kiosk.mjs'
import { VideoMenu } from './video-menu.mjs'
import { PageHeader } from './page-header.mjs'
import { onLanguageChange, t } from './i18n.mjs'
import { ViewMode } from './view-mode.mjs'
import { TurnedOff } from './turned-off.mjs'
import { bindTips } from './info-tip.mjs'

/** Where the Karaoke button goes: the buttons on the right of YouTube's header, or YouTube Music's */
const HEADER_ENDS = ['ytd-masthead #end', 'ytmusic-nav-bar #right-content']

/** @returns {HTMLElement[]} The headers that haven't had the button put in yet */
function newHeaderEnds() {
  return [...document.querySelectorAll(HEADER_ENDS.map(selector => `${selector}:not(.${Dom.classes.processed})`).join(', '))]
}

let runInterval = setInterval(async () => run(), Config.ON_INTERVAL)
let disconnectInterval;

async function init() {
  State.addChangeListener((newState, oldState) => {
    if (newState.on !== oldState.on) {
      clearInterval(runInterval)
      Dom.cleanup()

      if (newState.on) {
        runInterval = setInterval(async () => run(), Config.ON_INTERVAL)
      } else {
        run() // If it's not on, it just needs to run once
      }
    }
  })


  disconnectInterval = setInterval(async () => {
    if (await hasDisconnected()) runDisconnect()
  }, Config.ALIVE_INTERVAL)

  // "Add to karaoke" / "Start a karaoke session" in YouTube's ⋮ menus
  VideoMenu.init({
    isSessionOn: async () => (await State.load()).on,
    onAdd: ({ card, watchPage }) => addVideoFromMenu(card, watchPage),
    onStart: ({ card, watchPage }) => addVideoFromMenu(card, watchPage, { start: true }),
  })
}

// A new language picked in the popup: the header button again, in that (the
// next run puts it back). Menu items and dialogs use it the next time they open.
onLanguageChange(() => {
  document.querySelectorAll('.ytkn-page-header').forEach(header => header.remove())
  document.querySelectorAll(HEADER_ENDS.join(', ')).forEach(end => end.classList.remove(Dom.classes.processed))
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
  const video = watchPage ? Utils.currentVideo() : await VideoCards.details(card)
  if (!video) return Alert(t('couldNotReadVideo'))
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
  clearInterval(runInterval)
  clearInterval(disconnectInterval)
  const karaokeTab = ViewMode.isKiosk() || ViewMode.isPlayer()
  for (const stop of [() => VideoMenu.stop(), () => Kiosk.shutdown(), () => Player.shutdown()]) {
    try { stop() } catch (error) { console.debug('YTKN shutdown', error) }
  }
  Dom.cleanup()
  document.querySelectorAll('.ytkn-page-header, [ytkn-menu-item], dialog.ytkn-modal, .ytkn-info-tip').forEach(element => element.remove())
  if (karaokeTab) TurnedOff.show()
}

async function run() {
  if (await hasDisconnected()) return runDisconnect()

  const state = await State.load()
  Player.run()
  Kiosk.run(state)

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

  // YouTube stays as it is, apart from a button for the Kiosk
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

/**
 * True once the extension has been reloaded/updated and this content script
 * has been orphaned (see isExtensionAlive)
 */
async function hasDisconnected() {
  return !isExtensionAlive()
}

// Initalise extension
init()
