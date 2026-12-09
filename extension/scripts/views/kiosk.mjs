import { Assets } from '../assets.mjs'
import { Config } from '../config.mjs'
import { History } from '../history.mjs'
import { PlayerLink } from '../player-link.mjs'
import { clampPitch, MAX_PITCH } from '../pitch.mjs'
import { clampLyrics, LYRICS_STEP, LyricsMemory, MAX_LYRICS } from '../lyrics.mjs'
import { Queue } from '../queue.mjs'
import { Search } from '../search.mjs'
import { Singers } from '../singers.mjs'
import { State } from '../state.mjs'
import { Icon, LogoSvg } from '../svg.mjs'
import { Utils } from '../utils.mjs'
import { Voice } from '../voice.mjs'
import { ViewMode } from '../view-mode.mjs'
import { Theme } from '../theme.mjs'
import { AddItemModal } from './add-item-modal.mjs'
import { Confirm } from '../modal.mjs'
import { TabTitle } from '../tab-title.mjs'
import { Levels, LEVEL_BARS } from '../levels.mjs'
import { bindTips, InfoButton, setTip } from '../info-tip.mjs'
import { KioskPreview } from './kiosk-preview.mjs'
import { KioskStats } from './kiosk-stats.mjs'
import { celebrate } from './kiosk-logo.mjs'
import { upNextHtml } from '../up-next.mjs'
import { StorageMethod } from '../storage.mjs'
import { formatNumber, onLanguageChange, t, tn } from '../i18n.mjs'

/**
 * The karaoke Kiosk: a full-page host view on top of YouTube.
 *
 *   [ search ]  [ queue / history / singers ]  [ now playing + controls ]
 *
 * The Kiosk never plays anything itself. The songs play on the player
 * screen (another tab or window, opened from here), which the Kiosk controls
 * through the queue, the state and PlayerLink.
 */
export const Kiosk = {
  /** @type {HTMLElement | null} */
  element: null,

  open() {
    ViewMode.setKiosk(true)
  },

  /**
   * Brings the Kiosk to the front if it's open already. If not, this tab
   * becomes the Kiosk if it's only showing YouTube's home page, or else it
   * opens in a new tab so this one can carry on as normal YouTube. The
   * background script does this (see openKiosk in background.mjs), as the
   * popup's Start karaoke does too.
   */
  async openInTab() {
    try {
      await chrome.runtime.sendMessage({ type: 'ytkn-open-kiosk' })
    } catch {
      // The extension's been reloaded under this page: use this tab
      Kiosk.open()
    }
  },

  close() {
    ViewMode.setKiosk(false)
  },

  /**
   * The extension's been turned off or reloaded under this page: take the
   * Kiosk away (Chrome has already taken its styles), staying the Kiosk for
   * when the page is reloaded
   */
  shutdown() {
    destroy()
  },

  /**
   * Called on every tick of the content script
   * @param {YTKNState} state
   */
  run(state) {
    const shouldShow = state.on && ViewMode.isKiosk()
    if (!shouldShow) {
      if (Kiosk.element) destroy()
      return
    }
    if (!Kiosk.element || !Kiosk.element.isConnected) build()
    // #ytkn-kiosk on the address before the logo goes on the tab: Chrome
    // remembers a page's icon by its address, and this keeps it off
    // youtube.com's own (in bookmarks, history and shortcuts)
    markAddress(true)
    TabTitle.keep('kiosk', t('karaokeControls'))
    updateLive()

    // The Kiosk is silent: nothing on the page behind it plays, apart from
    // the muted preview
    document.querySelectorAll('video').forEach(video => {
      video.muted = true
      if (!video.paused && video !== KioskPreview.video) video.pause()
    })
  },
}

/** @type {{ tab: 'queue' | 'history' | 'singers' | 'stats', statsScope: 'session' | 'all' | null, confirmClearHistory: boolean, editingSinger: string | null, karaokeOnly: boolean, query: string, results: YTKNVideo[] | null, loading: boolean, error: string | null, searchController: AbortController | null }} */
const ui = {
  /** @type {'search' | 'queue' | 'player'} The panel showing, when there's only room for one */
  view: 'queue',
  tab: 'queue',
  /** Is the History tab asking whether to clear it all */
  confirmClearHistory: false,
  /** Stats for this session or all time (null until picked: this session, if it has songs) */
  statsScope: null,
  editingSinger: null,
  karaokeOnly: true,
  query: '',
  results: null,
  loading: false,
  error: null,
  searchController: null,
}

/** @type {HTMLElement | null} See build() */
let placeholderElement = null

/** @type {HTMLElement | null} See build() */
let tapElement = null
/** @type {HTMLElement | null} Who's up next, over the preview, as on the Player */
let upNextElement = null
/** @type {{ full: string, width: number, html: string } | null} What fits in it, for what it'd say in full at this width */
let upNextFit = null

/** Change listener ids to remove on destroy */
let listeners = { queue: null, state: null, resize: null, levels: null }
let queueSignature = ''

function build() {
  document.querySelector('.ytkn-kiosk')?.remove()
  document.documentElement.classList.add('ytkn-kiosk-open')

  const element = Utils.stringToDOM(`
    <div class="ytkn-kiosk" ytkn-view="${ui.view}">
      <nav class="ytkn-kiosk-rail">
        <button type="button" class="ytkn-kiosk-logo" ytkn-action="logo" title="${t('extName')}">${LogoSvg('#fff')}</button>
        <!-- Only on narrow screens, which show one panel at a time -->
        <div class="ytkn-kiosk-views" role="tablist">
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="search">${Icon('search')}<span>${t('kioskViewSearch')}</span></button>
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="queue">${Icon('queue')}<span>${t('kioskViewQueue')}</span></button>
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="player">${Icon('play')}<span>${t('kioskViewPlaying')}</span></button>
        </div>
        <div class="ytkn-kiosk-rail-spacer"></div>
        <div class="ytkn-kiosk-actions">
          <button class="ytkn-kiosk-rail-btn" ytkn-action="help" title="${t('popupSetupTitle')}">${Icon('help')}<span>${t('kioskHelp')}</span></button>
          <button class="ytkn-kiosk-rail-btn" ytkn-action="theme"></button>
          <button class="ytkn-kiosk-rail-btn" ytkn-action="end-session" title="${t('kioskEndTitle')}">${Icon('stop')}<span>${t('kioskEnd')}</span></button>
          <button class="ytkn-kiosk-rail-btn" ytkn-action="exit" title="${t('kioskExitTitle')}">${Icon('exit')}<span>${t('kioskExit')}</span></button>
        </div>
      </nav>

      <section class="ytkn-kiosk-panel ytkn-kiosk-search">
        <form class="ytkn-kiosk-search-bar">
          ${Icon('search')}
          <input type="search" name="query" placeholder="${t('kioskSearchPlaceholder')}" autocomplete="off" />
          <button type="button" class="ytkn-kiosk-chip" ytkn-action="karaoke-only" aria-pressed="true" title="${t('kioskKaraokeOnlyTitle')}">${t('kioskKaraokeOnly')}</button>
        </form>
        <div class="ytkn-kiosk-scroll ytkn-kiosk-results"></div>
      </section>

      <section class="ytkn-kiosk-panel ytkn-kiosk-queue">
        <div class="ytkn-kiosk-tabs" role="tablist">
          <button class="ytkn-kiosk-tab" role="tab" ytkn-tab="queue">${t('kioskTabQueue')}</button>
          <button class="ytkn-kiosk-tab" role="tab" ytkn-tab="history">${t('kioskTabHistory')}</button>
          <button class="ytkn-kiosk-tab" role="tab" ytkn-tab="singers">${t('kioskTabSingers')}</button>
          <button class="ytkn-kiosk-tab" role="tab" ytkn-tab="stats">${t('kioskTabStats')}</button>
        </div>
        <div class="ytkn-kiosk-scroll ytkn-kiosk-list"></div>
      </section>

      <section class="ytkn-kiosk-panel ytkn-kiosk-player">
        <div class="ytkn-kiosk-preview">
          <div class="ytkn-kiosk-preview-slot"></div>
        </div>
        <div class="ytkn-kiosk-now">
          <div class="ytkn-kiosk-now-title"></div>
          <div class="ytkn-kiosk-now-singer"></div>
        </div>
        <div class="ytkn-kiosk-progress">
          <span class="ytkn-kiosk-time" ytkn-time="current">0:00</span>
          <input type="range" min="0" max="100" step="0.1" value="0" ytkn-action="seek" aria-label="${t('seek')}" />
          <span class="ytkn-kiosk-time" ytkn-time="total">0:00</span>
        </div>
        <div class="ytkn-kiosk-controls">
          <button class="ytkn-kiosk-control" ytkn-action="restart" title="${t('restartSong')}">${Icon('restart')}</button>
          <button class="ytkn-kiosk-control ytkn-kiosk-control-main" ytkn-action="play" title="${t('playPause')}">${Icon('play')}</button>
          <button class="ytkn-kiosk-control" ytkn-action="next" title="${t('nextSong')}">${Icon('next')}</button>
          <button class="ytkn-kiosk-control" ytkn-action="stage" title="${t('openPlayerTitle')}">${Icon('fullscreen')}</button>
        </div>
        <div class="ytkn-kiosk-settings">
          <div class="ytkn-kiosk-setting">
            ${InfoButton(t('speedInfo'))}
            <span>${t('speed')}</span>
            <div class="ytkn-kiosk-stepper">
              <button ytkn-action="slower" title="${t('slower')}">${Icon('remove')}</button>
              <output ytkn-speed>${Utils.speedString(1)}</output>
              <button ytkn-action="faster" title="${t('faster')}">${Icon('add')}</button>
            </div>
          </div>
          <div class="ytkn-kiosk-setting">
            ${InfoButton(t('keyInfo'))}
            <span>
              ${t('key')}
              <small ytkn-key-problem class="ytkn-hidden"></small>
            </span>
            <div class="ytkn-kiosk-stepper">
              <button ytkn-action="key-down" title="${t('lowerKey')}">${Icon('remove')}</button>
              <output ytkn-key>0</output>
              <button ytkn-action="key-up" title="${t('higherKey')}">${Icon('add')}</button>
            </div>
          </div>
          <div class="ytkn-kiosk-setting">
            ${InfoButton(t('lyricsTitle'))}
            <span>
              ${t('lyrics')}
              <small ytkn-lyrics-problem class="ytkn-hidden"></small>
            </span>
            <div class="ytkn-kiosk-stepper">
              <button ytkn-action="lyrics-earlier" title="${t('lyricsEarlier')}">${Icon('remove')}</button>
              <output ytkn-lyrics>0</output>
              <button ytkn-action="lyrics-later" title="${t('lyricsLater')}">${Icon('add')}</button>
            </div>
          </div>
          <label class="ytkn-kiosk-setting">
            <span>${t('volume')}</span>
            ${Icon('volume')}
            <input type="range" min="0" max="1" step="0.01" ytkn-action="volume" aria-label="${t('volume')}" />
          </label>
          <label class="ytkn-kiosk-setting">
            <span class="ytkn-kiosk-setting-name">
              <span>${t('settingUpNext')}</span>
              ${InfoButton(t('settingUpNextInfo'), { inline: true })}
            </span>
            <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="upNextBanner" />
          </label>
          <div class="ytkn-kiosk-setting ytkn-kiosk-intro">
            <span class="ytkn-kiosk-setting-name">
              <span id="ytkn-intro-label">${t('settingIntro')}</span>
              ${InfoButton(t('settingIntroInfo'), { inline: true })}
            </span>
            <div class="ytkn-kiosk-segmented" role="radiogroup" aria-labelledby="ytkn-intro-label">
              ${INTRO_MODES.map(mode => `<button type="button" role="radio" ytkn-intro="${mode.value}" title="${t(mode.title)}">${t(mode.label)}</button>`).join('')}
            </div>
          </div>
          <div class="ytkn-kiosk-setting ytkn-kiosk-suboption ytkn-kiosk-voice" ytkn-voice-option>
            <span>${t('settingVoice')}</span>
            <div class="ytkn-kiosk-select">
              <select ytkn-action="voice-name" aria-label="${t('settingVoice')}">
                <option value="">${t('voiceAutomatic')}</option>
              </select>
              ${Icon('down')}
            </div>
            <button type="button" ytkn-action="test-voice" title="${t('voiceTestTitle')}">${t('voiceTest')}</button>
          </div>
        </div>
      </section>
    </div>
  `)
  document.body.append(element)
  Kiosk.element = element
  bindTips(element)
  listeners.levels = Levels.listen(showLevels)

  // Messages over the preview. It lives outside the Kiosk so it can sit
  // above the pinned YouTube player.
  placeholderElement?.remove()
  placeholderElement = Utils.stringToDOM(`<div class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-placeholder"></div>`)
  document.body.append(placeholderElement)
  // Catches taps on the preview (to play or pause) above the pinned player,
  // so they can't reach the Kiosk's own muted copy of the song
  tapElement?.remove()
  tapElement = Utils.stringToDOM(`<button class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-tap ytkn-hidden" title="${t('playPause')}" aria-label="${t('playPause')}"></button>`)
  document.body.append(tapElement)
  upNextElement?.remove()
  upNextElement = Utils.stringToDOM(`<div class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-up-next ytkn-hidden" aria-hidden="true"><div class="ytkn-up-next"></div></div>`)
  document.body.append(upNextElement)
  bindTips(tapElement)
  tapElement.addEventListener('click', () => tapPreview())
  const slot = element.querySelector('.ytkn-kiosk-preview-slot')
  element.querySelector('.ytkn-kiosk-player').addEventListener('scroll', () => KioskPreview.position(slot))
  // Removed in destroy(): one left behind measures the old, removed slot, and
  // the two keep resizing the preview back and forth
  listeners.resize = () => KioskPreview.position(slot)
  window.addEventListener('resize', listeners.resize)

  bindRail(element)
  bindSearch(element)
  bindTabs(element)
  bindPlayer(element)

  PlayerLink.load()
  listeners.queue = Queue.addChangeListener(() => updateLive(true))
  listeners.state = State.addChangeListener(() => {
    renderSettings()
    if (ui.tab === 'singers') renderList()
  })
  colourScheme.addEventListener('change', renderSettings)

  queueSignature = ''
  renderTabs()
  renderList()
  renderSettings()
  if (ui.results === null) runSearch(Config.INITIAL_SEARCH, { initial: true })
  else renderResults()
}

/**
 * Puts #ytkn-kiosk on the page's address, or takes it off
 * @param {boolean} on
 */
function markAddress(on) {
  const hash = `#${Config.KIOSK_HASH}`
  if ((window.location.hash === hash) === on) return
  history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}${on ? hash : ''}`)
}

function destroy() {
  TabTitle.release('kiosk')
  // (after YouTube's icon is back)
  if (Kiosk.element) markAddress(false)
  Kiosk.element?.remove()
  Kiosk.element = null
  document.documentElement.classList.remove('ytkn-kiosk-open')
  if (listeners.queue !== null) Queue.removeChangeListener(listeners.queue)
  if (listeners.state !== null) State.removeChangeListener(listeners.state)
  if (listeners.resize !== null) window.removeEventListener('resize', listeners.resize)
  listeners.levels?.()
  listeners = { queue: null, state: null, resize: null, levels: null }
  colourScheme.removeEventListener('change', renderSettings)
  KioskPreview.release()
  placeholderElement?.remove()
  placeholderElement = null
  tapElement?.remove()
  tapElement = null
  upNextElement?.remove()
  upNextElement = null
}

// Asked (by the background script, see openKiosk in background.mjs) whether
// a Kiosk is open, so it can switch to it rather than open another
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== StorageMethod || !changes[Config.KIOSK_PING_STORAGE_KEY] || !Kiosk.element) return
  chrome.runtime.sendMessage({ type: 'ytkn-kiosk-here' }).catch(() => {})
})

// With no Kiosk open, a tab that's just showing YouTube's home page becomes
// the Kiosk, rather than a new tab opening and this one being left behind.
// Not a search, a video or anything else someone might want to come back to,
// and not the Player (which opens on the home page too).
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'ytkn-become-kiosk') return
  const home = window.location.hostname === 'www.youtube.com' && window.location.pathname === '/'
    && !ViewMode.isPlayer() && !ViewMode.isKiosk()
  if (home) Kiosk.open()
  sendResponse(home)
})

// A new language picked in the popup: build it all again in that (the next
// tick does, keeping the tab, search and results as they were)
onLanguageChange(() => {
  if (Kiosk.element) destroy()
})

/** The system's light / dark preference, used until the host picks one */
const colourScheme = Theme.colourScheme

// Show what the Player is doing as soon as it reports back
PlayerLink.onStatus(() => {
  if (Kiosk.element) updateLive(true)
})

/**
 * @param {YTKNState} state
 * @returns {'light' | 'dark'}
 */
function resolvedTheme(state) {
  return Theme.resolve(state)
}

/* Rail */

/** Narrow enough for one column, which shows one panel at a time (see ytkn-kiosk.css) */
const oneColumn = window.matchMedia('(max-width: 720px)')

/**
 * Shows a panel, when there's only room for one
 * @param {HTMLElement} element The Kiosk
 * @param {'search' | 'queue' | 'player'} view
 */
function showView(element, view) {
  ui.view = view
  element.setAttribute('ytkn-view', view)
  element.querySelectorAll('[ytkn-view]').forEach(button => {
    if (button !== element) button.setAttribute('aria-selected', String(button.getAttribute('ytkn-view') === view))
  })
  // Move the preview with the player panel (or out of sight without it)
  updateLive(true)
}

function bindRail(element) {
  element.querySelectorAll('.ytkn-kiosk-views [ytkn-view]').forEach(button => {
    button.addEventListener('click', () => showView(element, button.getAttribute('ytkn-view')))
  })
  showView(element, ui.view)

  element.querySelector('[ytkn-action=exit]').addEventListener('click', () => Kiosk.close())
  // The setup guide, in a tab of its own (an extension page, which only the
  // background script can open from here)
  const logo = element.querySelector('[ytkn-action=logo]')
  logo.addEventListener('click', () => celebrate(logo))
  element.querySelector('[ytkn-action=help]').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'ytkn-open-setup' }).catch(() => {})
  })
  element.querySelector('[ytkn-action=theme]').addEventListener('click', async () => {
    const state = await State.load()
    State.update({ theme: resolvedTheme(state) === 'dark' ? 'light' : 'dark' })
  })
  // The Player sees the session's over and closes its window (see Player.run)
  element.querySelector('[ytkn-action=end-session]').addEventListener('click', async () => {
    if (!(await confirmEnd())) return
    Kiosk.close()
    await State.update({ on: false })
  })
}

/**
 * Asks first if a song's playing or there's anything in the queue
 * @returns {Promise<boolean>} Whether to end the session
 */
async function confirmEnd() {
  const queue = await Queue.load()
  const status = PlayerLink.live()
  const playing = !!status && status.itemId === queue.items[0]?.id && !status.paused
  if (!playing && !queue.items.length) return true
  return Confirm({
    title: t('kioskEndConfirmTitle'),
    text: `${playing ? t('kioskEndPlaying') : t('kioskEndQueued')} ${t('kioskEndKept')}`,
    confirm: t('kioskEndTitle'),
    theme: Kiosk.element?.getAttribute('ytkn-theme') ?? 'dark',
  })
}

/* Search (left panel) */

function bindSearch(element) {
  const form = element.querySelector('.ytkn-kiosk-search-bar')
  const input = form.querySelector('input')
  const chip = form.querySelector('[ytkn-action=karaoke-only]')
  let debounce

  form.addEventListener('submit', event => {
    event.preventDefault()
    clearTimeout(debounce)
    runSearch(input.value)
  })
  input.addEventListener('input', () => {
    clearTimeout(debounce)
    debounce = setTimeout(() => runSearch(input.value), 500)
  })
  chip.addEventListener('click', () => {
    ui.karaokeOnly = !ui.karaokeOnly
    chip.setAttribute('aria-pressed', String(ui.karaokeOnly))
    // Search again with the new setting (what's typed, even if not searched yet)
    clearTimeout(debounce)
    if (input.value.trim()) runSearch(input.value, { force: true })
  })

  element.querySelector('.ytkn-kiosk-results').addEventListener('click', event => {
    const row = event.target.closest('[ytkn-result]')
    if (!row) return
    const source = row.getAttribute('ytkn-source')
    const index = Number(row.getAttribute('ytkn-result'))
    const video = source === 'again' ? recentSongs[index] : ui.results?.[index]
    if (video) addToQueue(video, row)
  })
}

/**
 * @param {string} query
 * @param {{ initial?: boolean, force?: boolean }=} options Force searches again even for the same query
 */
async function runSearch(query, { initial = false, force = false } = {}) {
  query = query.trim()
  if (!initial && !force && query === ui.query && ui.results && !ui.loading) return
  if (!initial) ui.query = query
  ui.searchController?.abort()

  if (!query) {
    ui.query = ''
    return runSearch(Config.INITIAL_SEARCH, { initial: true })
  }

  const controller = new AbortController()
  ui.searchController = controller
  ui.loading = true
  ui.error = null
  renderResults()

  try {
    const results = await Search.videos(query, { karaokeOnly: ui.karaokeOnly || initial, signal: controller.signal })
    if (controller.signal.aborted) return
    ui.results = results
    // A link to a video that isn't there
    if (!results.length && Search.linkedVideoId(query)) ui.error = t('couldNotReadVideo')
  } catch (error) {
    if (controller.signal.aborted) return
    ui.results = []
    ui.error = t('searchFailed')
    console.log('YTKN Search error', error)
  }
  ui.loading = false
  renderResults()
}

/** @type {YTKNVideo[]} Songs from the history, for "Sing again" */
let recentSongs = []

async function renderResults() {
  const container = Kiosk.element?.querySelector('.ytkn-kiosk-results')
  if (!container) return

  if (ui.loading) {
    container.innerHTML = `<div class="ytkn-kiosk-empty">${t('searching')}</div>`
    return
  }

  const resultsHtml = (ui.results ?? []).map((video, i) => resultRow(video, i, 'search')).join('')
  let html = ''

  if (!ui.query) {
    // Before searching: songs sung earlier, then popular karaoke
    const history = await History.load()
    const seen = new Set()
    recentSongs = [...history.items]
      .sort((a, b) => b.when - a.when)
      .map(entry => entry.item?.video)
      .filter(video => video && !seen.has(video.id) && seen.add(video.id))
      .slice(0, 5)
    if (recentSongs.length) {
      html += `<h3 class="ytkn-kiosk-heading">${t('singAgain')}</h3>`
      html += recentSongs.map((video, i) => resultRow(video, i, 'again')).join('')
    }
    html += `<h3 class="ytkn-kiosk-heading">${t('popularKaraoke')}</h3>`
  } else {
    html += `<h3 class="ytkn-kiosk-heading">${t('searchResults')}</h3>`
  }

  if (ui.error) html += `<div class="ytkn-kiosk-empty">${ui.error}</div>`
  else if (!resultsHtml) html += `<div class="ytkn-kiosk-empty">${t('noSongsFound')}</div>`
  else html += resultsHtml

  container.innerHTML = html
}

/**
 * @param {YTKNVideo} video
 * @param {number} index
 * @param {'search' | 'again'} source
 */
function resultRow(video, index, source) {
  return `
    <button class="ytkn-kiosk-row ytkn-kiosk-result" ytkn-result="${index}" ytkn-source="${source}" title="${t('addToQueue')}">
      <span class="ytkn-kiosk-thumb">
        <img src="${Utils.videoImage(video.id, 'mqdefault')}" alt="" loading="lazy" />
        ${video.duration ? `<span class="ytkn-kiosk-thumb-badge">${Utils.clockString(video.duration)}</span>` : ''}
      </span>
      <span class="ytkn-kiosk-row-text">
        <span class="ytkn-kiosk-row-title">${Utils.safeText(video.title)}</span>
        ${video.channel ? `<span class="ytkn-kiosk-row-sub">${Utils.safeText(video.channel)}</span>` : ''}
      </span>
      <span class="ytkn-kiosk-row-add">${Icon('add')}</span>
    </button>
  `
}

/**
 * @param {YTKNVideo} video
 * @param {HTMLElement=} row
 */
function addToQueue(video, row) {
  AddItemModal(video, async item => {
    await Queue.add(item)
    // With one panel at a time, show where it went
    if (oneColumn.matches && Kiosk.element) {
      if (ui.tab !== 'queue') {
        ui.tab = 'queue'
        ui.confirmClearHistory = false
        queueSignature = ''
        renderTabs()
        renderList()
      }
      showView(Kiosk.element, 'queue')
      return
    }
    if (row?.isConnected) {
      row.classList.add('ytkn-kiosk-added')
      setTimeout(() => row.classList.remove('ytkn-kiosk-added'), 1500)
    }
  })
}

/* Queue / history (middle panel) */

function bindTabs(element) {
  element.querySelectorAll('[ytkn-tab]').forEach(tab => tab.addEventListener('click', () => {
    ui.tab = tab.getAttribute('ytkn-tab')
    ui.confirmClearHistory = false
    queueSignature = ''
    renderTabs()
    renderList()
  }))

  const list = element.querySelector('.ytkn-kiosk-list')
  KioskStats.bindTips(list)
  list.addEventListener('click', async event => {
    const button = event.target.closest('[ytkn-list-action]')
    if (!button) return
    const action = button.getAttribute('ytkn-list-action')
    const index = Number(button.getAttribute('ytkn-index'))

    if (action === 'up') await Queue.moveItem(index, -1)
    if (action === 'down') await Queue.moveItem(index, 1)
    if (action === 'remove') await Queue.removeItem(index)
    if (action === 'play-next') await Queue.moveTo(index, 1)
    if (action === 'redistribute') await Queue.redistribute()
    if (action === 'ask-clear-history' || action === 'cancel-clear-history') {
      ui.confirmClearHistory = action === 'ask-clear-history'
      await renderList(true)
    }
    if (action === 'clear-history') {
      ui.confirmClearHistory = false
      await History.clear()
      await renderList(true)
    }
    if (action === 'stats-scope') {
      ui.statsScope = /** @type {'session' | 'all'} */ (button.getAttribute('ytkn-scope'))
      await renderList(true)
    }
    if (action === 'rename-singer') {
      ui.editingSinger = renderedSingers[index] ?? null
      await renderList(true)
      const input = list.querySelector('[ytkn-rename-form] input')
      input?.focus()
      input?.select()
    }
    if (action === 'remove-singer' && renderedSingers[index]) await Singers.remove(renderedSingers[index])
    if (action === 'new-avatar' && renderedSingers[index]) await Singers.newAvatar(renderedSingers[index])
    if (action === 'add-singer' && renderedOthers[index]) await Singers.add(renderedOthers[index])
    if (action === 'reset-sung') {
      const name = (button.getAttribute('ytkn-list') === 'others' ? renderedOthers : renderedSingers)[index]
      if (name) await Singers.resetSung(name)
    }
    if (action === 'clear') {
      if (button.getAttribute('ytkn-confirm')) {
        const queue = await Queue.load()
        // Keep the song that's playing
        await Queue.save({ ...queue, items: playingId() ? queue.items.slice(0, 1) : [] })
      } else {
        button.setAttribute('ytkn-confirm', 'true')
        button.textContent = t('queueClearConfirm')
        setTimeout(() => {
          if (!button.isConnected) return
          button.removeAttribute('ytkn-confirm')
          button.textContent = t('queueClear')
        }, 3000)
      }
    }
    if (action === 'requeue') {
      const history = await History.load()
      const entry = sortedHistory(history)[index]
      if (entry) await Queue.add({ name: entry.item.name, speed: entry.item.speed, pitch: entry.item.pitch, lyrics: entry.item.lyrics, video: entry.item.video })
    }
    if (action === 'remove-history') {
      const history = await History.load()
      const entry = sortedHistory(history)[index]
      if (entry) {
        await History.remove(...entry.repeats)
        await renderList(true)
      }
    }
  })

  // Singers tab: add and rename forms
  list.addEventListener('submit', async event => {
    event.preventDefault()
    const form = event.target
    const input = form.querySelector('input')
    if (form.hasAttribute('ytkn-singer-form')) {
      if (input.value.trim()) await Singers.add(input.value)
      // Wait for the new list, then keep typing in its (new) input
      await renderList(true)
      list.querySelector('[ytkn-singer-form] input')?.focus()
    }
    if (form.hasAttribute('ytkn-rename-form')) await finishRename(input.value)
  })
  list.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target.closest('[ytkn-rename-form]')) {
      ui.editingSinger = null
      renderList(true)
    }
  })
  list.addEventListener('focusout', event => {
    const form = event.target.closest?.('[ytkn-rename-form]')
    if (form && !form.contains(event.relatedTarget)) finishRename(form.querySelector('input').value)
  })

  // Drag and drop to reorder the up next list
  let dragIndex = null
  list.addEventListener('dragstart', event => {
    const row = event.target.closest('[ytkn-drag-index]')
    if (!row) return
    dragIndex = Number(row.getAttribute('ytkn-drag-index'))
    row.classList.add('ytkn-kiosk-dragging')
    event.dataTransfer.effectAllowed = 'move'
  })
  list.addEventListener('dragover', event => {
    const row = event.target.closest('[ytkn-drag-index]')
    if (dragIndex === null || !row) return
    event.preventDefault()
    list.querySelectorAll('.ytkn-kiosk-drop-before, .ytkn-kiosk-drop-after')
      .forEach(el => el.classList.remove('ytkn-kiosk-drop-before', 'ytkn-kiosk-drop-after'))
    const box = row.getBoundingClientRect()
    row.classList.add(event.clientY < box.top + box.height / 2 ? 'ytkn-kiosk-drop-before' : 'ytkn-kiosk-drop-after')
  })
  list.addEventListener('drop', async event => {
    const row = event.target.closest('[ytkn-drag-index]')
    if (dragIndex === null || !row) return
    event.preventDefault()
    const box = row.getBoundingClientRect()
    let to = Number(row.getAttribute('ytkn-drag-index'))
    if (event.clientY >= box.top + box.height / 2) to += 1
    if (to > dragIndex) to -= 1
    const from = dragIndex
    dragIndex = null
    if (to !== from) await Queue.moveTo(from, to)
    else renderList(true)
  })
  list.addEventListener('dragend', () => {
    dragIndex = null
    list.querySelectorAll('.ytkn-kiosk-dragging, .ytkn-kiosk-drop-before, .ytkn-kiosk-drop-after')
      .forEach(el => el.classList.remove('ytkn-kiosk-dragging', 'ytkn-kiosk-drop-before', 'ytkn-kiosk-drop-after'))
  })
}

function renderTabs() {
  Kiosk.element?.querySelectorAll('[ytkn-tab]').forEach(tab => {
    tab.setAttribute('aria-selected', String(tab.getAttribute('ytkn-tab') === ui.tab))
  })
}

/**
 * @param {YTKNHistory} history
 */
function sortedHistory(history) {
  return History.collapse([...history.items].filter(entry => entry.item?.video).sort((a, b) => b.when - a.when))
}

/**
 * @param {boolean=} force Re-render even if nothing visible changed
 */
async function renderList(force = false) {
  const list = Kiosk.element?.querySelector('.ytkn-kiosk-list')
  if (!list) return

  if (ui.tab === 'singers') return renderSingers(list, force)
  if (ui.tab === 'stats') return renderStats(list, force)

  if (ui.tab === 'history') {
    const history = await History.load()
    const entries = sortedHistory(history)
    const signature = 'history:' + entries.map(e => e.when).join(',') + `|${ui.confirmClearHistory}`
    if (!force && signature === queueSignature) return
    queueSignature = signature

    if (entries.length === 0) {
      ui.confirmClearHistory = false
      list.innerHTML = `<div class="ytkn-kiosk-empty">${t('historyEmpty')}</div>`
      return
    }

    // Clearing asks first: it can't be undone, and the stats and sung counts go with it
    const header = ui.confirmClearHistory
      ? `
        <div class="ytkn-kiosk-confirm" role="alert">
          <strong>${t('historyClearConfirmTitle')}</strong>
          <span>${t('historyClearConfirmText')}</span>
          <span class="ytkn-kiosk-confirm-actions">
            <button class="ytkn-kiosk-text-btn" ytkn-list-action="cancel-clear-history">${t('cancel')}</button>
            <button class="ytkn-kiosk-danger-btn" ytkn-list-action="clear-history">${t('historyClear')}</button>
          </span>
        </div>`
      : `
        <div class="ytkn-kiosk-list-header">
          <h3 class="ytkn-kiosk-heading">${t('historySung')} <span class="ytkn-kiosk-count">${formatNumber(entries.length)}</span></h3>
          <button class="ytkn-kiosk-text-btn" ytkn-list-action="ask-clear-history">${t('historyClear')}</button>
        </div>`

    list.innerHTML = header + entries.map((entry, i) => `
        <div class="ytkn-kiosk-row">
          ${thumb(entry.item.video)}
          <span class="ytkn-kiosk-row-text">
            <span class="ytkn-kiosk-row-title">${Utils.safeText(entry.item.video.title)}</span>
            <span class="ytkn-kiosk-row-sub">${Icon('person')} ${Utils.safeText(Singers.label(entry.item.name))} · ${Utils.timeAgoString(entry.when)}</span>
          </span>
          <span class="ytkn-kiosk-row-actions ytkn-kiosk-row-actions-visible">
            <button class="ytkn-kiosk-icon-btn" ytkn-list-action="requeue" ytkn-index="${i}" title="${t('historyQueueAgain')}">${Icon('add')}</button>
            <button class="ytkn-kiosk-icon-btn" ytkn-list-action="remove-history" ytkn-index="${i}" title="${t('historyRemove')}">${Icon('close')}</button>
          </span>
        </div>
      `).join('')
    if (ui.confirmClearHistory) list.querySelector('[ytkn-list-action=cancel-clear-history]')?.focus()
    return
  }

  const queue = await Queue.load()
  // Ignore saves that only change the playback position
  const signature = 'queue:' + queue.items.map(item => `${item.id}|${item.name}|${item.speed}|${item.pitch}|${item.lyrics}`).join(',') + `|${playingId()}`
  if (!force && signature === queueSignature) return
  queueSignature = signature

  if (queue.items.length === 0) {
    list.innerHTML = `<div class="ytkn-kiosk-empty">
      <strong>${t('queueEmptyTitle')}</strong>
      ${t('queueEmptyText')}
    </div>`
    return
  }

  const counts = new Map()
  queue.items.forEach(item => counts.set(item.name, (counts.get(item.name) ?? 0) + 1))
  const [first, ...upNext] = queue.items

  list.innerHTML = `
    ${queueRow(first, 0, counts, true)}
    <div class="ytkn-kiosk-list-header">
      <h3 class="ytkn-kiosk-heading">${t('upNext')} <span class="ytkn-kiosk-count">${formatNumber(upNext.length)}</span></h3>
      ${upNext.length ? `<button class="ytkn-kiosk-text-btn" ytkn-list-action="clear">${t('queueClear')}</button>` : ''}
    </div>
    ${upNext.length === 0
      ? `<div class="ytkn-kiosk-empty">${t('queueNothingElse')}</div>`
      : upNext.map((item, i) => queueRow(item, i + 1, counts, false, upNext.length)).join('')}
    ${mixFooter(queue.items)}
  `
  updateWaitTimes()
}

/**
 * The "Mix up singers" button under the queue, disabled when it wouldn't
 * change anything
 * @param {YTKNQueueItem[]} items
 */
function mixFooter(items) {
  const canMix = Queue.canMix(items)
  const hint = canMix
    ? t('mixHint')
    : items.length < 3
      ? t('mixHintTooFew')
      : t('mixHintAlready')
  return `
    <div class="ytkn-kiosk-list-footer">
      <button class="ytkn-kiosk-mix-btn" ytkn-list-action="redistribute" ${canMix ? '' : 'disabled'}>
        <img src="${Assets.WAND}" alt="" /> ${t('mixUpSingers')}
      </button>
      <span class="ytkn-kiosk-hint">${hint}</span>
    </div>
  `
}

/* Stats (middle panel tab) */

/**
 * @param {HTMLElement} list
 * @param {boolean} force
 */
async function renderStats(list, force) {
  const [history, singers, avatars] = await Promise.all([History.load(), Singers.list(), Singers.avatars()])
  // New songs, or a new minute for "so far"
  const signature = 'stats:' + JSON.stringify([history.updatedAt, history.items.length, ui.statsScope, avatars, Math.floor(Date.now() / 60000)])
  if (!force && signature === queueSignature) return
  queueSignature = signature
  renderedSingers = singers

  const { html, scope } = KioskStats.render({ history, avatars, roster: singers, scope: ui.statsScope })
  const scrollTop = list.scrollTop
  list.innerHTML = `<div class="ytkn-stats" ytkn-scope="${scope}">${html}</div>`
  if (!force) list.scrollTop = scrollTop
}

/* Singers (middle panel tab) */

/** @type {string[]} Roster as last rendered, so actions can refer to rows by index */
let renderedSingers = []
/** @type {string[]} Singers with queued songs who aren't on the roster */
let renderedOthers = []

/**
 * @param {HTMLElement} list
 * @param {boolean} force
 */
async function renderSingers(list, force) {
  // Don't wipe out what the host is typing (checked again after loading, as
  // they may have started typing meanwhile)
  const typing = () => list.contains(document.activeElement) && document.activeElement.matches('input')
  if (!force && typing()) return

  const [singers, queue, history, avatars, sungResets] = await Promise.all([
    Singers.list(), Queue.load(), History.load(), Singers.avatars(), Singers.sungResets(),
  ])
  if (!force && typing()) return
  if (Singers.missingAvatars(singers, avatars).length) {
    // Its state change renders the list again
    Singers.ensureAvatars()
    return
  }
  const stats = Singers.stats(queue, history, sungResets)
  const singingNow = new Set(Singers.split(queue.items[0]?.name).map(name => name.toLowerCase()))
  const onRoster = new Set(singers.map(name => name.toLowerCase()))
  const others = [...new Set(queue.items.flatMap(item => Singers.split(item.name)))]
    .filter(name => !onRoster.has(name.toLowerCase()))

  const signature = 'singers:' + JSON.stringify([singers, others, [...stats], [...singingNow], ui.editingSinger, avatars])
  if (!force && signature === queueSignature) return
  queueSignature = signature
  renderedSingers = singers
  renderedOthers = others

  const statsText = name => {
    const { queued = 0, sung = 0 } = stats.get(name.toLowerCase()) ?? {}
    const parts = []
    if (singingNow.has(name.toLowerCase())) parts.push(`<span class="ytkn-kiosk-singer-now">${t('singerUpNow')}</span>`)
    parts.push(queued ? tn('singerQueued', queued) : t('nothingQueued'))
    if (sung) parts.push(tn('singerSung', sung))
    return parts.join(' · ')
  }

  /** Clear button for someone's "sung" count, if they've sung anything */
  const resetSungButton = (name, list, i) => stats.get(name.toLowerCase())?.sung
    ? `<button class="ytkn-kiosk-icon-btn" ytkn-list-action="reset-sung" ytkn-list="${list}" ytkn-index="${i}" title="${t('singerResetSung', Utils.safeText(Singers.label(name)))}">${Icon('restart')}</button>`
    : ''

  const row = (name, i) => ui.editingSinger === name
    ? `
      <form class="ytkn-kiosk-row ytkn-kiosk-singer-row" ytkn-rename-form>
        ${avatar(name, avatars)}
        <input class="ytkn-kiosk-input" name="name" value="${Utils.safeText(name)}" aria-label="${t('singerName')}" autocomplete="off" />
        <button type="submit" class="ytkn-kiosk-icon-btn" title="${t('save')}">${Icon('check')}</button>
      </form>`
    : Singers.isEveryone(name)
      // Always there: no new animal, renaming or removing
      ? `
      <div class="ytkn-kiosk-row ytkn-kiosk-singer-row">
        ${avatar(name, avatars)}
        <span class="ytkn-kiosk-row-text">
          <span class="ytkn-kiosk-row-title">${Utils.safeText(Singers.label(name))}</span>
          <span class="ytkn-kiosk-row-sub">${statsText(name)}</span>
        </span>
        <span class="ytkn-kiosk-row-actions ytkn-kiosk-row-actions-visible">
          ${resetSungButton(name, 'singers', i)}
        </span>
      </div>`
      : `
      <div class="ytkn-kiosk-row ytkn-kiosk-singer-row">
        <button class="ytkn-kiosk-avatar-btn" ytkn-list-action="new-avatar" ytkn-index="${i}" title="${t('singerNewAnimal', Utils.safeText(name))}">
          ${avatar(name, avatars)}
        </button>
        <span class="ytkn-kiosk-row-text">
          <span class="ytkn-kiosk-row-title">${Utils.safeText(name)}</span>
          <span class="ytkn-kiosk-row-sub">${statsText(name)}</span>
        </span>
        <span class="ytkn-kiosk-row-actions ytkn-kiosk-row-actions-visible">
          ${resetSungButton(name, 'singers', i)}
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="rename-singer" ytkn-index="${i}" title="${t('singerRename')}">${Icon('edit')}</button>
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="remove-singer" ytkn-index="${i}" title="${t('singerRemove')}">${Icon('close')}</button>
        </span>
      </div>`

  list.innerHTML = `
    <form class="ytkn-kiosk-singer-add" ytkn-singer-form>
      <input class="ytkn-kiosk-input" name="singer" placeholder="${t('singerAddPlaceholder')}" autocomplete="off" aria-label="${t('singerAddLabel')}" />
      <button type="submit" class="ytkn-kiosk-mix-btn">${Icon('add')} ${t('singerAdd')}</button>
    </form>
    <div class="ytkn-kiosk-list-header">
      <h3 class="ytkn-kiosk-heading">${t('singersTonight')} <span class="ytkn-kiosk-count">${formatNumber(singers.length - 1)}</span></h3>
    </div>
    ${singers.map(row).join('')}
    ${singers.length > 1 ? '' : `<div class="ytkn-kiosk-empty">${t('singersEmpty')}</div>`}
    ${others.length ? `
      <div class="ytkn-kiosk-list-header">
        <h3 class="ytkn-kiosk-heading">${t('singersAlsoInQueue')}</h3>
      </div>
      ${others.map((name, i) => `
        <div class="ytkn-kiosk-row ytkn-kiosk-singer-row">
          ${avatar(name, avatars)}
          <span class="ytkn-kiosk-row-text">
            <span class="ytkn-kiosk-row-title">${Utils.safeText(name)}</span>
            <span class="ytkn-kiosk-row-sub">${statsText(name)}</span>
          </span>
          <span class="ytkn-kiosk-row-actions ytkn-kiosk-row-actions-visible">
            ${resetSungButton(name, 'others', i)}
            <button class="ytkn-kiosk-icon-btn" ytkn-list-action="add-singer" ytkn-index="${i}" title="${t('singerAddToSingers')}">${Icon('add')}</button>
          </span>
        </div>
      `).join('')}
    ` : ''}
    <div class="ytkn-kiosk-list-footer">
      <span class="ytkn-kiosk-hint">${t('singersHint')}</span>
    </div>
  `
}

/**
 * @param {string} newName
 */
async function finishRename(newName) {
  const oldName = ui.editingSinger
  if (!oldName) return
  ui.editingSinger = null
  if (newName.trim()) await Singers.rename(oldName, newName)
  await renderList(true)
}

/**
 * The singer's pixel art animal
 * @param {string} name
 * @param {Record<string, number>} avatars
 */
function avatar(name, avatars) {
  return `<img class="ytkn-kiosk-avatar" src="${Singers.avatarURL(name, avatars, renderedSingers)}" alt="" />`
}

/**
 * @param {YTKNVideo} video
 * @param {string=} label Text over the thumbnail
 */
function thumb(video, label = '') {
  return `
    <span class="ytkn-kiosk-thumb">
      <img src="${Utils.videoImage(video.id, 'mqdefault')}" alt="" loading="lazy" />
      ${label ? `<span class="ytkn-kiosk-thumb-label">${label}</span>` : ''}
    </span>
  `
}

/**
 * @param {YTKNQueueItem} item
 * @param {number} index
 * @param {Map<string, number>} counts
 * @param {boolean} isFirst
 * @param {number=} upNextCount
 */
function queueRow(item, index, counts, isFirst, upNextCount = 0) {
  const count = counts.get(item.name) ?? 1
  return `
    <div class="ytkn-kiosk-row ${isFirst ? 'ytkn-kiosk-row-now' : ''}" ${isFirst ? '' : `draggable="true" ytkn-drag-index="${index}"`}>
      ${isFirst ? '' : `<span class="ytkn-kiosk-drag" title="${t('dragToReorder')}">${Icon('drag')}</span>`}
      ${thumb(item.video, isFirst ? '' : formatNumber(index))}
      <span class="ytkn-kiosk-row-text">
        <span class="ytkn-kiosk-row-title">${Utils.safeText(item.video.title)}</span>
        <span class="ytkn-kiosk-row-sub">
          ${Icon('person')}
          <span class="ytkn-kiosk-singer">${Utils.safeText(Singers.label(item.name))}</span>
          ${count > 1 ? `· ${tn('inQueueCount', count)}` : ''}
          ${item.speed && item.speed !== 1 ? `· ${Utils.speedString(item.speed)}` : ''}
          ${item.pitch ? `· ${t('keyChange', Utils.keyString(item.pitch))}` : ''}
          ${clampLyrics(item.lyrics) ? `· ${t('lyricsChange', Utils.lyricsString(item.lyrics))}` : ''}
        </span>
      </span>
      <span class="ytkn-kiosk-row-meta">
        <span class="ytkn-kiosk-wait ${isFirst ? 'ytkn-kiosk-wait-now' : ''}" ytkn-wait="${index}">${isFirst ? nowLabel(item) : ''}</span>
        <span class="ytkn-kiosk-row-actions">
          ${isFirst ? '' : `
            ${index > 1 ? `<button class="ytkn-kiosk-icon-btn" ytkn-list-action="play-next" ytkn-index="${index}" title="${t('playNext')}">${Icon('next')}</button>` : ''}
            <button class="ytkn-kiosk-icon-btn" ytkn-list-action="up" ytkn-index="${index}" title="${t('moveUp')}" ${index <= 1 ? 'disabled' : ''}>${Icon('up')}</button>
            <button class="ytkn-kiosk-icon-btn" ytkn-list-action="down" ytkn-index="${index}" title="${t('moveDown')}" ${index >= upNextCount ? 'disabled' : ''}>${Icon('down')}</button>
          `}
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="remove" ytkn-index="${index}" title="${isFirst ? t('skip') : t('remove')}">${Icon('close')}</button>
        </span>
      </span>
    </div>
  `
}

async function updateWaitTimes() {
  const list = Kiosk.element?.querySelector('.ytkn-kiosk-list')
  if (!list || ui.tab !== 'queue') return
  const queue = await Queue.load()
  const status = PlayerLink.live()
  const remaining = status?.itemId && status.itemId === queue.items[0]?.id && status.duration
    ? (status.duration - status.time - Config.VIDEO_END_BUFFER) / (status.rate || 1)
    : undefined
  const waits = Queue.waitTimes(queue, remaining)
  list.querySelectorAll('[ytkn-wait]').forEach(element => {
    const index = Number(element.getAttribute('ytkn-wait'))
    if (index === 0) {
      const label = nowLabel(queue.items[0])
      // (the equaliser stays as it is, rather than starting again)
      const showing = element.querySelector('.ytkn-eq')?.getAttribute('ytkn-eq') ?? element.textContent
      if (showing !== (label.startsWith('<') ? queue.items[0].id : label)) element.innerHTML = label
    } else if (waits[index] !== undefined) {
      element.textContent = Utils.minutesString(waits[index])
    }
  })
}

/**
 * What the first song in the queue says on the right: an equaliser while
 * it's playing (dancing to the Player's sound, see showLevels), "Now" while
 * it's paused and "First up" until the Player's started it
 * @param {YTKNQueueItem | undefined} item
 * @returns {string} HTML
 */
function nowLabel(item) {
  const status = PlayerLink.live()
  if (!item || status?.itemId !== item.id) return Utils.safeText(t('queueFirstUp'))
  if (status.paused || status.titleCard || status.ad) return Utils.safeText(t('queueNow'))
  const title = Utils.safeText(t('queueNow'))
  return `<span class="ytkn-eq" ytkn-eq="${Utils.safeText(item.id)}" role="img" aria-label="${title}" title="${title}">${'<i></i>'.repeat(LEVEL_BARS)}</span>`
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let levelsTimeout
/**
 * The Player's sound levels, as they come: the equaliser follows them. If
 * they stop coming (the Player can't measure them) it just dances.
 * @param {import('../levels.mjs').YTKNLevels} levels
 */
function showLevels({ itemId, bars }) {
  const eq = Kiosk.element?.querySelector(`.ytkn-eq[ytkn-eq="${CSS.escape(itemId)}"]`)
  if (!(eq instanceof HTMLElement)) return
  eq.classList.add('ytkn-eq-live')
  eq.querySelectorAll('i').forEach((bar, i) => {
    bar.style.setProperty('--ytkn-eq-level', String(Math.max(0.12, Math.min(1, Number(bars[i]) || 0))))
  })
  clearTimeout(levelsTimeout)
  levelsTimeout = setTimeout(() => eq.classList.remove('ytkn-eq-live'), 500)
}

/* Preview and controls (right panel) */

/** The queue item playing on the Player, if one is open */
function playingId() {
  return PlayerLink.live()?.itemId ?? null
}

/**
 * Opens the Player in its own window, ready to drag to the TV or
 * projector. If it's already open, just brings it to the front.
 */
async function openPlayer() {
  if (PlayerLink.live()) {
    // An empty URL finds the window without reloading it
    window.open('', Config.PLAYER_WINDOW_NAME)?.focus()
    return
  }
  // Opened on YouTube's home page, not the first song's: the Player then
  // goes to the song itself once it's loaded and ready to hold it for the
  // intro. Opened straight on the song, YouTube starts playing it while
  // the page is still too busy loading for the Player to stop it in time.
  // If the window is still around from before (showing YouTube after
  // leaving karaoke), this reuses it, so bring it to the front
  window.open(
    `https://www.youtube.com/#${Config.PLAYER_HASH}`,
    Config.PLAYER_WINDOW_NAME,
    'popup,width=1280,height=720',
  )?.focus()
}

function bindPlayer(element) {
  element.querySelector('[ytkn-action=play]').addEventListener('click', async () => {
    if (PlayerLink.live()) togglePlay()
    else openPlayer()
  })
  element.querySelector('[ytkn-action=restart]').addEventListener('click', async () => {
    PlayerLink.send('restart')
    // With the intro on, the song waits for its title card again
    expect({ time: 0, paused: !!(await State.load()).titleCards })
  })
  element.querySelector('[ytkn-action=next]').addEventListener('click', () => Queue.removeItem(0))
  element.querySelector('[ytkn-action=stage]').addEventListener('click', () => openPlayer())
  element.querySelector('[ytkn-action=slower]').addEventListener('click', () => changeSpeed(-0.05))
  element.querySelector('[ytkn-action=faster]').addEventListener('click', () => changeSpeed(0.05))
  element.querySelector('[ytkn-action=key-down]').addEventListener('click', () => changePitch(-1))
  element.querySelector('[ytkn-action=key-up]').addEventListener('click', () => changePitch(1))
  element.querySelector('[ytkn-action=lyrics-earlier]').addEventListener('click', () => changeLyrics(-LYRICS_STEP))
  element.querySelector('[ytkn-action=lyrics-later]').addEventListener('click', () => changeLyrics(LYRICS_STEP))

  // With the Player open, moves the song; with it closed, where the song
  // starts when it opens (see waitingSong)
  const seek = element.querySelector('[ytkn-action=seek]')
  const seekDuration = () => waitingSong?.duration ?? PlayerLink.live()?.duration
  seek.addEventListener('input', () => {
    seek.setAttribute('ytkn-seeking', 'true')
    const duration = seekDuration()
    if (duration) {
      element.querySelector('[ytkn-time=current]').textContent = Utils.clockString(duration * seek.value / 100)
    }
    seek.style.setProperty('--ytkn-progress', `${seek.value}%`)
  })
  seek.addEventListener('change', async () => {
    seek.removeAttribute('ytkn-seeking')
    const duration = seekDuration()
    if (!duration) return
    const time = duration * seek.value / 100
    if (waitingSong) {
      waitingSong.time = time
      await PlayerLink.savePosition(waitingSong.itemId, time)
      return
    }
    PlayerLink.send('seek', time)
    expect({ time })
  })

  element.querySelector('[ytkn-action=volume]').addEventListener('input', event => {
    State.update({ volume: parseFloat(event.target.value) })
  })

  element.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    State.update({ [input.getAttribute('ytkn-setting')]: input.checked })
  }))
  bindVoice(element)

  // With no Player open, pressing anywhere on the preview opens one
  placeholderElement.addEventListener('click', event => {
    if (event.target.closest('[ytkn-action=start]') || !PlayerLink.live()) openPlayer()
  })
}

/**
 * What the Kiosk has just asked the Player to do. It's shown
 * straight away, until the Player reports doing it (or a moment passes).
 * @type {{ paused?: boolean, time?: number, sentAt: number } | null}
 */
let expected = null

/** How long to show what was asked for if the Player doesn't report it */
const EXPECT_FOR = 1500

/**
 * @param {{ paused?: boolean, time?: number }} change
 */
function expect(change) {
  const sentAt = Date.now()
  // Keep a change that's still on its way, unless this one replaces it
  const previous = expected && sentAt - expected.sentAt < EXPECT_FOR ? expected : {}
  expected = { ...previous, ...change, sentAt }
  if (change.time !== undefined) KioskPreview.lastSeek = 0
  updateLive(true)
}

/**
 * The Player's status, with anything the Kiosk has asked for that
 * it hasn't reported yet
 * @returns {YTKNPlayerStatus | null}
 */
function liveStatus() {
  const status = PlayerLink.live()
  if (!status || !expected) return status
  if (Date.now() - expected.sentAt > EXPECT_FOR) {
    expected = null
    return status
  }
  const reported = status.at > expected.sentAt
  const merged = { ...status }
  if (expected.paused !== undefined) {
    if (reported && status.paused === expected.paused) delete expected.paused
    else merged.paused = expected.paused
  }
  if (expected.time !== undefined) {
    if (reported && Math.abs(status.time - expected.time) < 1) {
      delete expected.time
    } else {
      merged.time = expected.time
      merged.at = expected.sentAt
    }
  }
  if (expected.paused === undefined && expected.time === undefined) expected = null
  return merged
}

function togglePlay() {
  const status = liveStatus()
  if (!status) return
  PlayerLink.send('toggle-play')
  expect({ paused: !status.paused })
  flashPreview(status.paused ? 'play' : 'pause')
}

function tapPreview() {
  const playButton = Kiosk.element?.querySelector('[ytkn-action=play]')
  if (!PlayerLink.live()) return openPlayer()
  if (!playButton || playButton.disabled) return
  togglePlay()
}

/**
 * A play or pause icon that pops up over the preview and fades
 * @param {'play' | 'pause'} icon
 */
function flashPreview(icon) {
  const flash = Utils.stringToDOM(`
    <div class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-flash"><span>${Icon(icon)}</span></div>
  `)
  document.body.append(flash)
  flash.querySelector('span').animate(
    [{ opacity: 1, transform: 'scale(0.8)' }, { opacity: 0, transform: 'scale(1.3)' }],
    { duration: 600, easing: 'ease-out' },
  ).finished.finally(() => flash.remove())
}

/**
 * The Player picks up the new speed from the queue
 * @param {number} change
 */
async function changeSpeed(change) {
  const queue = await Queue.load()
  const current = queue.items[0]
  if (!current) return
  const speed = (parseFloat(current.speed) || 1) + change
  current.speed = Math.round(Math.min(Config.MAX_SPEED, Math.max(Config.MIN_SPEED, speed)) * 100) / 100
  await Queue.save(queue)
}

/**
 * The Player picks up the new key from the queue
 * @param {number} change Semitones
 */
async function changePitch(change) {
  const queue = await Queue.load()
  const current = queue.items[0]
  if (!current) return
  current.pitch = clampPitch((current.pitch ?? 0) + change)
  await Queue.save(queue)
}

/**
 * The Player picks up the new lyrics timing from the queue. It's remembered
 * for the video, for the next time it's queued.
 * @param {number} change Seconds
 */
async function changeLyrics(change) {
  const queue = await Queue.load()
  const current = queue.items[0]
  if (!current) return
  current.lyrics = clampLyrics((current.lyrics ?? 0) + change)
  await Queue.save(queue)
  await LyricsMemory.set(current.video.id, current.lyrics)
}

/**
 * The intro before each song: nothing, the title card, or the title card
 * read out. Each is a pair of settings (titleCards and voice). The label and
 * title are message keys.
 */
const INTRO_MODES = [
  { value: 'off', label: 'introOff', title: 'introOffTitle', state: { titleCards: false } },
  { value: 'card', label: 'introCard', title: 'introCardTitle', state: { titleCards: true, voice: false } },
  { value: 'voice', label: 'introVoice', title: 'introVoiceTitle', state: { titleCards: true, voice: true } },
]

/**
 * @param {YTKNState} state
 * @returns {'off' | 'card' | 'voice'}
 */
function introMode(state) {
  if (!state.titleCards) return 'off'
  return state.voice ? 'voice' : 'card'
}

/**
 * The intro's choices, and its voice. Test speaks straight away, with or
 * without a Player: the voice comes from Chrome's text-to-speech (see
 * voice.mjs), not from this tab, so it sounds just as it will for real.
 * @param {HTMLElement} element
 */
async function bindVoice(element) {
  element.querySelectorAll('[ytkn-intro]').forEach(button => button.addEventListener('click', () => {
    State.update(INTRO_MODES.find(mode => mode.value === button.getAttribute('ytkn-intro')).state)
  }))

  const select = element.querySelector('[ytkn-action=voice-name]')
  select.addEventListener('change', () => State.update({ voiceName: select.value }))
  element.querySelector('[ytkn-action=test-voice]').addEventListener('click', async () => {
    const [state, queue] = await Promise.all([State.load(), Queue.load()])
    Voice.stop()
    Voice.say(Voice.announcement(queue.items[0]?.name, queue.items[0]?.video.title), state)
  })

  // Chrome can take a moment to load its voices, so try again for a while
  for (let tries = 0; tries < 10 && select.isConnected; tries++) {
    const voices = await Voice.list()
    if (voices.length) {
      const best = Voice.best(voices)
      select.replaceChildren(
        new Option(t('voiceAutomaticWith', Voice.label(best)), ''),
        ...voices.map(voice => new Option(Voice.label(voice), voice.name)),
      )
      // Chosen before, but Chrome doesn't have it any more: Automatic is used
      const state = await State.load()
      select.value = voices.some(voice => voice.name === state.voiceName) ? state.voiceName : ''
      return
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
}

async function renderSettings() {
  const element = Kiosk.element
  if (!element) return
  const state = await State.load()

  const theme = resolvedTheme(state)
  element.setAttribute('ytkn-theme', theme)
  const themeButton = element.querySelector('[ytkn-action=theme]')
  themeButton.innerHTML = theme === 'dark' ? `${Icon('sun')}<span>${t('themeLight')}</span>` : `${Icon('moon')}<span>${t('themeDark')}</span>`
  setTip(themeButton, theme === 'dark' ? t('themeLightTitle') : t('themeDarkTitle'))

  element.querySelectorAll('[ytkn-setting]').forEach(input => {
    input.checked = !!state[input.getAttribute('ytkn-setting')]
  })
  const intro = introMode(state)
  element.querySelectorAll('[ytkn-intro]').forEach(button => {
    button.setAttribute('aria-checked', String(button.getAttribute('ytkn-intro') === intro))
  })
  // Which voice only matters when there is one
  element.querySelector('[ytkn-voice-option]').classList.toggle('ytkn-hidden', intro !== 'voice')
  const voiceSelect = element.querySelector('[ytkn-action=voice-name]')
  if (document.activeElement !== voiceSelect) voiceSelect.value = state.voiceName ?? ''
  const volume = element.querySelector('[ytkn-action=volume]')
  if (document.activeElement !== volume) volume.value = String(state.volume ?? 1)
}

let lastLiveUpdate = 0
/**
 * The song that will play when the Player's opened, while it's closed, and
 * where it'll start (PlayerLink.loadPosition: where it was, or where it's
 * been moved to)
 * @type {{ itemId: string, duration: number, time: number } | null}
 */
let waitingSong = null

/**
 * Where the muted preview should be: following the Player, or paused at
 * the start of the next song when there isn't one
 * @param {YTKNQueueItem | undefined} current
 * @param {YTKNPlayerStatus | null} status
 * @param {boolean} loaded Is the Player on the current song
 * @param {boolean} ad
 * @returns {import('./kiosk-preview.mjs').YTKNPreviewTarget | null}
 */
function previewTarget(current, status, loaded, ad) {
  if (!current) return null
  if (!loaded || ad) return { videoId: current.video.id, time: loaded ? status.time : 0, paused: true, rate: 1 }
  // Hold the preview still while the Player loads more of the song
  const paused = status.paused || status.titleCard || status.buffering
  const elapsed = paused ? 0 : (Date.now() - status.at) / 1000 * (status.rate || 1)
  return { videoId: current.video.id, time: status.time + elapsed, paused, rate: status.rate || 1 }
}

/** Updates the parts of the Kiosk that change while a song plays */
/**
 * @param {boolean=} now Something changed, so don't wait for the next regular update
 */
async function updateLive(now = false) {
  if (!now && Date.now() - lastLiveUpdate < 250) return
  lastLiveUpdate = Date.now()
  const element = Kiosk.element
  if (!element) return

  const queue = await Queue.load()
  const current = queue.items[0]
  const status = liveStatus()
  const loaded = !!status?.itemId && status.itemId === current?.id
  const ad = !!status?.ad

  // A muted copy of what's on the Player
  const showingVideo = KioskPreview.sync(
    element.querySelector('.ytkn-kiosk-preview-slot'),
    previewTarget(current, status, loaded, ad),
  )
  placeholderElement.setAttribute('ytkn-theme', element.getAttribute('ytkn-theme'))

  // Messages over (or instead of) the preview
  const placeholder = placeholderElement
  const background = current && !showingVideo
    ? `<img class="ytkn-kiosk-preview-bg" src="${Utils.videoImage(current.video.id)}" alt="" />`
    : ''
  let message = ''
  let pill = false
  let loading = false
  if (!status) {
    message = `
      <span>${current ? t('previewReady') : t('previewAddSongs')}</span>
      <button class="ytkn-kiosk-start" ytkn-action="start">${Icon('fullscreen')} ${t('openPlayer')}</button>`
  } else if (!current) {
    message = `${LogoSvg()}<span>${t('previewQueueEmpty')}</span>`
  } else if (ad) {
    message = `<span>${t('previewAdvert')}</span>`
  } else if (!loaded) {
    message = `<span class="ytkn-kiosk-spinner"></span><span>${t('previewLoading', Utils.safeText(current.video.title))}</span>`
  } else if (status.titleCard) {
    message = `<span>${t('previewIntro')}</span>`
  } else if (status.paused) {
    message = `<span>${Icon('pause')} ${t('previewPaused')}</span>`
    pill = true
  } else if (status.buffering) {
    message = `<span class="ytkn-kiosk-spinner" title="${t('previewBuffering')}"></span>`
    loading = true
  } else if (!showingVideo) {
    message = `<span>${t('previewPlaying')}</span>`
  }
  const placeholderHtml = message || background
    ? `${background}<div class="ytkn-kiosk-preview-message ${pill ? 'ytkn-kiosk-preview-pill' : ''}">${message}</div>`
    : ''
  if (placeholder.getAttribute('ytkn-html') !== placeholderHtml) {
    placeholder.setAttribute('ytkn-html', placeholderHtml)
    placeholder.innerHTML = placeholderHtml
  }
  placeholder.classList.toggle('ytkn-hidden', !placeholderHtml)
  placeholder.classList.toggle('ytkn-kiosk-preview-opens-player', !status)
  placeholder.classList.toggle('ytkn-kiosk-preview-over-video', showingVideo && !pill && !loading)
  placeholder.classList.toggle('ytkn-kiosk-preview-loading', loading)

  // Who's up next, as the Player shows it, while the song's on show
  const state = await State.load()
  const upNextShown = !!state.upNextBanner && showingVideo && (!message || pill || loading) && !!upNextElement
  upNextElement?.classList.toggle('ytkn-hidden', !upNextShown)
  if (upNextShown) {
    const remaining = loaded && status.duration
      ? (status.duration - status.time - Config.VIDEO_END_BUFFER) / (status.rate || 1)
      : undefined
    const banner = upNextElement.querySelector('.ytkn-up-next')
    // Three singers if their names fit across the preview, or else two
    const full = upNextHtml(queue, state, remaining, 3)
    const width = upNextElement.clientWidth
    if (upNextFit?.full !== full || upNextFit.width !== width) {
      banner.innerHTML = full
      const cut = [...banner.querySelectorAll('.ytkn-up-next-name')].some(name => name.scrollWidth > name.clientWidth + 1)
      upNextFit = { full, width, html: cut ? upNextHtml(queue, state, remaining, 2) : full }
    }
    if (banner.innerHTML !== upNextFit.html) banner.innerHTML = upNextFit.html
  }

  // Now playing
  element.querySelector('.ytkn-kiosk-now-title').textContent = current ? current.video.title : t('nothingQueued')
  const singerHtml = current
    ? `${Icon('person')} ${Utils.safeText(Singers.label(current.name))}`
    : ''
  const singerElement = element.querySelector('.ytkn-kiosk-now-singer')
  if (singerElement.getAttribute('ytkn-html') !== singerHtml) {
    singerElement.setAttribute('ytkn-html', singerHtml)
    singerElement.innerHTML = singerHtml
  }

  // Progress
  const seek = element.querySelector('[ytkn-action=seek]')
  const hasVideo = loaded && !!status.duration && !ad
  // No Player: where the song will start when it opens, in grey
  const waitingDuration = !status && current?.video.duration ? current.video.duration : 0
  if (!waitingDuration) waitingSong = null
  else if (waitingSong?.itemId !== current.id) {
    const time = await PlayerLink.loadPosition(current.id)
    waitingSong = { itemId: current.id, duration: waitingDuration, time: Math.min(time, waitingDuration) }
  }
  seek.disabled = !hasVideo && !waitingSong
  seek.classList.toggle('ytkn-kiosk-seek-waiting', !hasVideo && !!waitingSong)
  if (!seek.hasAttribute('ytkn-seeking')) {
    const [time, duration] = hasVideo ? [status.time, status.duration] : waitingSong ? [waitingSong.time, waitingSong.duration] : [0, 0]
    seek.value = duration ? String(time / duration * 100) : '0'
    element.querySelector('[ytkn-time=current]').textContent = Utils.clockString(time)
  }
  element.querySelector('[ytkn-time=total]').textContent = Utils.clockString(
    hasVideo ? status.duration : (current?.video.duration ?? 0),
  )
  seek.style.setProperty('--ytkn-progress', `${seek.value}%`)

  // Controls
  const playButton = element.querySelector('[ytkn-action=play]')
  const playIcon = loaded && !status.paused ? Icon('pause') : Icon('play')
  if (playButton.innerHTML !== playIcon) playButton.innerHTML = playIcon
  playButton.disabled = !!status && (!loaded || ad || status.titleCard)
  setTip(playButton, status ? t('playPause') : t('openPlayerShort'))
  // Tapping the preview plays or pauses, like the play button
  tapElement.classList.toggle('ytkn-hidden', !status || playButton.disabled)
  element.querySelector('[ytkn-action=restart]').disabled = !loaded || ad || status.titleCard
  element.querySelector('[ytkn-action=next]').disabled = !current
  const speed = parseFloat(current?.speed) || 1
  element.querySelector('[ytkn-speed]').textContent = Utils.speedString(speed)
  element.querySelector('[ytkn-action=slower]').disabled = !current || speed <= Config.MIN_SPEED
  element.querySelector('[ytkn-action=faster]').disabled = !current || speed >= Config.MAX_SPEED
  const pitch = current?.pitch ?? 0
  element.querySelector('[ytkn-key]').textContent = Utils.keyString(pitch)
  element.querySelector('[ytkn-action=key-down]').disabled = !current || pitch <= -MAX_PITCH
  element.querySelector('[ytkn-action=key-up]').disabled = !current || pitch >= MAX_PITCH
  const keyProblem = loaded ? status.keyProblem : null
  const keyProblemElement = element.querySelector('[ytkn-key-problem]')
  keyProblemElement.textContent = keyProblem === 'needs-click'
    ? t('keyNeedsClick')
    : t('keyUnavailable')
  keyProblemElement.classList.toggle('ytkn-hidden', !keyProblem)
  const lyrics = clampLyrics(current?.lyrics)
  element.querySelector('[ytkn-lyrics]').textContent = Utils.lyricsString(lyrics)
  element.querySelector('[ytkn-action=lyrics-earlier]').disabled = !current || lyrics <= -MAX_LYRICS
  element.querySelector('[ytkn-action=lyrics-later]').disabled = !current || lyrics >= MAX_LYRICS
  const lyricsProblem = loaded ? status.lyricsProblem : null
  const lyricsProblemElement = element.querySelector('[ytkn-lyrics-problem]')
  lyricsProblemElement.textContent = lyricsProblem === 'needs-click'
    ? t('lyricsNeedsClick')
    : t('lyricsUnavailable')
  lyricsProblemElement.classList.toggle('ytkn-hidden', !lyricsProblem)

  await renderList()
  updateWaitTimes()
}
