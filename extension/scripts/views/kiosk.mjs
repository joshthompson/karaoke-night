import { Assets } from '../assets.mjs'
import { Config } from '../config.mjs'
import { History } from '../history.mjs'
import { PlayerLink } from '../player-link.mjs'
import { clampPitch, MAX_PITCH } from '../pitch.mjs'
import { clampLyrics, LYRICS_STEP, LyricsMemory, MAX_LYRICS } from '../lyrics.mjs'
import { Queue } from '../queue.mjs'
import { Search, YouTubeCheckError } from '../search.mjs'
import { Session } from '../session.mjs'
import { popularQuery } from '../search-words.mjs'
import { Singers } from '../singers.mjs'
import { State } from '../state.mjs'
import { Icon, LogoColourSvg } from '../svg.mjs'
import { Utils } from '../utils.mjs'
import { ViewMode } from '../view-mode.mjs'
import { Theme } from '../theme.mjs'
import { titleCardHtml } from '../title-card.mjs'
import { CardThemes } from '../card-themes.mjs'
import { SettingsModal } from './settings-modal.mjs'
import { AboutModal } from './about-modal.mjs'
import { AddPlaylistModal } from './add-playlist-modal.mjs'
import { Playlists } from '../playlists.mjs'
import { MAKING_STEPS, Requests } from '../requests.mjs'
import { AddItemModal } from './add-item-modal.mjs'
import { Confirm } from '../modal.mjs'
import { TabTitle } from '../tab-title.mjs'
import { Levels, LEVEL_BARS } from '../levels.mjs'
import { bindTips, InfoButton, setTip } from '../info-tip.mjs'
import { KioskPreview } from './kiosk-preview.mjs'
import { YouTubeChanges } from '../youtube-changes.mjs'
import { KioskStats } from './kiosk-stats.mjs'
import { Stats } from '../stats.mjs'
import { NightAwards } from '../night-awards.mjs'
import { celebrate } from './kiosk-logo.mjs'
import { upNextHtml } from '../up-next.mjs'
import { StorageMethod } from '../storage.mjs'
import { OneScreen } from '../one-screen.mjs'
import { formatAgo, formatNumber, lang, localize, onLanguageChange, t, tn } from '../i18n.mjs'
import { pictureKey } from '../youtube-data.mjs'

/**
 * The karaoke Kiosk: a full-page host view on top of YouTube.
 *
 *   [ search ]  [ queue / history / singers ]  [ now playing + controls ]
 *
 * The Kiosk never plays anything itself. The songs play on the player
 * screen (another tab or window, opened from here), which the Kiosk controls
 * through the queue, the state and PlayerLink.
 *
 * On one screen (see one-screen.mjs), the Kiosk is a drawer at the side of
 * the Player's own tab instead, one panel at a time, without the preview:
 * the song's right there beside it.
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
    const oneScreen = ViewMode.isOneScreen()
    const shouldShow = state.on && (ViewMode.isKiosk() || oneScreen)
    if (!shouldShow) {
      if (!Kiosk.element) return
      const drawer = isDrawer()
      destroy()
      // The night's been ended somewhere else (the popup, say): home too.
      // (On one screen the Player does that, after tonight's awards.)
      if (!state.on && !drawer) leaveForYouTubeHome()
      return
    }
    // Changed between the Kiosk and one screen's drawer: built again as the other
    if (Kiosk.element && isDrawer() !== oneScreen) destroy()
    if (!Kiosk.element || !Kiosk.element.isConnected) {
      build()
      askAboutSession()
    }
    // One screen's drawer is in the Player's tab: the Player has its address,
    // its title, and its sound
    if (oneScreen) {
      updateLive()
      return
    }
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

/** @typedef {'requests' | 'again' | 'playlists' | 'popular'} YTKNSearchList A list on the search panel's Home */
/** @typedef {YTKNSearchKind | 'playlists'} YTKNSearchFor What the search finds: a kind of video, or playlists */

/** @type {{ tab: 'queue' | 'history' | 'singers' | 'stats', statsScope: 'session' | 'all' | null, confirmClearHistory: boolean, editingSinger: string | null, kind: YTKNSearchFor, query: string, results: YTKNVideo[] | null, loading: boolean, error: string | null, searchController: AbortController | null }} */
const ui = {
  /** @type {'search' | 'queue' | 'player'} The panel showing, when there's only room for one */
  view: 'queue',
  tab: 'queue',
  /** Is the History tab asking whether to clear it all */
  confirmClearHistory: false,
  /** @type {number | null} The night open in the History tab, by when its first song was sung */
  historySession: null,
  /** Stats for this session or all time (null until picked: this session, if it has songs) */
  statsScope: null,
  editingSinger: null,
  kind: 'karaoke',
  query: '',
  results: null,
  /** @type {import('../search.mjs').YTKNPlaylistInfo[] | null} What a search for playlists found (null when the search was for videos) */
  playlistResults: null,
  /** @type {string | null} A token for more results (see Search.more) */
  more: null,
  /** @type {YTKNSearchList | null} The list open in full, in place of Home (before searching) */
  list: null,
  /** Fetching more of a list */
  loadingMore: false,
  /**
   * YouTube stopped the last search to check it's a person searching (see
   * YouTubeCheckError): searching as it's typed waits until a search works
   */
  checking: false,
  loading: false,
  error: null,
  searchController: null,
  /**
   * The playlist open in the search panel (from Playlists, or a search for
   * playlists), in place of Home or the search's results
   * @type {{ id: string, info: import('../search.mjs').YTKNPlaylistInfo | null, videos: YTKNVideo[], more: string | null, loading: boolean, error: string | null } | null}
   */
  playlist: null,
}

/**
 * The search's dropdown: what kind of video to look for. Any video first, as
 * the broadest, though karaoke is the default (ui.kind).
 */
const SEARCH_KINDS = [
  { value: 'any', label: 'kioskSearchAny' },
  { value: 'karaoke', label: 'kioskSearchKaraoke' },
  { value: 'lyrics', label: 'kioskSearchLyrics' },
  { value: 'instrumental', label: 'kioskSearchInstrumental' },
]

/** @type {HTMLElement | null} See build() */
let placeholderElement = null

/** @type {HTMLElement | null} One screen's button that opens and closes the drawer (see buildDrawerToggle) */
let drawerToggle = null
/** Has the drawer been opened as single screen mode started */
let drawerOpenedAtStart = false

/** @type {HTMLElement | null} See build() */
let tapElement = null
/** @type {HTMLElement | null} Who's up next, over the preview, as on the Player */
let upNextElement = null
/** @type {{ full: string, width: number, html: string } | null} What fits in it, for what it'd say in full at this width */
let upNextFit = null

/** Change listener ids to remove on destroy */
let listeners = { queue: null, state: null, resize: null, levels: null, fit: null, requests: null, requestsCheck: null, youtubeChanges: null, layout: null, drawer: null }
let queueSignature = ''

function build() {
  document.querySelector('.ytkn-kiosk')?.remove()
  const drawer = ViewMode.isOneScreen()
  document.documentElement.classList.add(drawer ? 'ytkn-kiosk-drawer-built' : 'ytkn-kiosk-open')
  // On one screen, search is where a guest starts
  if (drawer) ui.view = 'search'

  const element = Utils.stringToDOM(`
    <div class="ytkn-kiosk ${drawer ? 'ytkn-kiosk-drawer' : ''}" ${drawer ? 'id="ytkn-kiosk-drawer"' : ''} ytkn-view="${ui.view}" ytkn-layout="${layoutName(drawer)}">
      <!-- One screen's drawer: its edge, to make it wider or narrower -->
      ${drawer ? `<div class="ytkn-kiosk-drawer-handle" role="separator" aria-orientation="vertical" tabindex="0" title="${t('oneScreenResize')}" aria-label="${t('oneScreenResize')}"></div>` : ''}
      <nav class="ytkn-kiosk-rail">
        <button type="button" class="ytkn-kiosk-logo" ytkn-action="logo" title="${t('extName')}">${LogoColourSvg()}</button>
        <!-- Only on narrow screens, which show one panel at a time -->
        <div class="ytkn-kiosk-views" role="tablist">
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="search">${Icon('search')}<span>${t('kioskViewSearch')}</span></button>
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="queue">${Icon('queue')}<span>${t('kioskViewQueue')}</span></button>
          <button class="ytkn-kiosk-rail-btn" role="tab" ytkn-view="player">${Icon('play')}<span>${t('kioskViewPlaying')}</span></button>
        </div>
        <div class="ytkn-kiosk-rail-spacer"></div>
        <div class="ytkn-kiosk-actions">
          <button class="ytkn-kiosk-rail-btn" ytkn-action="settings" title="${t('kioskSettings')}">${Icon('settings')}<span>${t('kioskSettings')}</span></button>
          <button class="ytkn-kiosk-rail-btn" ytkn-action="help" title="${t('popupSetupTitle')}">${Icon('help')}<span>${t('kioskHelp')}</span></button>
          <button class="ytkn-kiosk-rail-btn" ytkn-action="about" title="${t('popupAbout')}">${Icon('info')}<span>${t('popupAbout')}</span></button>
          ${drawer
            // One screen's drawer: just Exit, to Karaoke Controls (light or
            // dark's in the settings, and ending the night is there), then
            // room for its toggle, which stays where it is (see buildDrawerToggle)
            ? `<button class="ytkn-kiosk-rail-btn" ytkn-action="exit-one-screen" title="${t('oneScreenExitTitle')}">${Icon('exit')}<span>${t('oneScreenExit')}</span></button>
              <span class="ytkn-kiosk-drawer-toggle-slot" aria-hidden="true"></span>`
            : `<button class="ytkn-kiosk-rail-btn" ytkn-action="theme"></button>
              <button class="ytkn-kiosk-rail-btn" ytkn-action="exit" title="${t('kioskExitTitle')}">${Icon('exit')}<span>${t('kioskExit')}</span></button>
              <!-- Last, on its own, and asks first (see endNight) -->
              <button class="ytkn-kiosk-rail-btn ytkn-kiosk-end" ytkn-action="end-session" title="${t('kioskEndTitle')}">${Icon('stop')}<span>${t('kioskEnd')}</span></button>`}
        </div>
      </nav>

      <section class="ytkn-kiosk-panel ytkn-kiosk-search">
        <form class="ytkn-kiosk-search-form">
          <label class="ytkn-kiosk-search-bar">
            ${Icon('search')}
            <input type="search" name="query" placeholder="${t('kioskSearchPlaceholder')}" autocomplete="off" />
            <!-- Only while there's something in the box (see the CSS) -->
            <button type="button" class="ytkn-kiosk-search-clear" ytkn-search-clear title="${t('kioskSearchClear')}" aria-label="${t('kioskSearchClear')}">${Icon('close')}</button>
          </label>
          <div class="ytkn-kiosk-select ytkn-kiosk-search-kind">
            <select name="kind" aria-label="${t('kioskSearchKind')}" title="${t('kioskSearchKind')}">
              <!-- Any video, apart: then each kind of karaoke video; then playlists -->
              ${SEARCH_KINDS.map(kind => `<option value="${kind.value}">${t(kind.label)}</option>${kind.value === 'any' ? '<hr />' : ''}`).join('')}
              <hr />
              <option value="playlists">${t('playlists')}</option>
            </select>
            ${Icon('down')}
          </div>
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
          <small class="ytkn-kiosk-now-notice ytkn-hidden" role="status"></small>
          <div class="ytkn-kiosk-youtube-changed ytkn-hidden" role="status">
            ${Icon('warning')}
            <span class="ytkn-kiosk-youtube-changed-text"></span>
            <a class="ytkn-kiosk-youtube-changed-report" target="_blank" rel="noopener">${t('youtubeChangedReport')}</a>
            <button type="button" class="ytkn-kiosk-youtube-changed-dismiss" ytkn-action="youtube-changed-dismiss" title="${t('youtubeChangedDismiss')}" aria-label="${t('youtubeChangedDismiss')}">${Icon('close')}</button>
          </div>
        </div>
        <div class="ytkn-kiosk-progress">
          <!-- Either time switches the second between the song's length and how long's left (see showTimeLeft) -->
          <button type="button" class="ytkn-kiosk-time" ytkn-time="current" ytkn-action="time-left" title="${t('timeLeftToggle')}">0:00</button>
          <input type="range" min="0" max="100" step="0.1" value="0" ytkn-action="seek" aria-label="${t('seek')}" />
          <button type="button" class="ytkn-kiosk-time" ytkn-time="total" ytkn-action="time-left" title="${t('timeLeftToggle')}">0:00</button>
        </div>
        <div class="ytkn-kiosk-controls">
          <button class="ytkn-kiosk-control" ytkn-action="restart" title="${t('restartSong')}">${Icon('restart')}</button>
          <button class="ytkn-kiosk-control ytkn-kiosk-control-main" ytkn-action="play" title="${t('playPause')}">${Icon('play')}</button>
          <button class="ytkn-kiosk-control" ytkn-action="next" title="${t('nextSong')}">${Icon('next')}</button>
          <button class="ytkn-kiosk-control" ytkn-action="stage" title="${t('openPlayerTitle')}">${Icon('fullscreen')}</button>
        </div>
        <div class="ytkn-kiosk-settings">
          <div class="ytkn-kiosk-setting ytkn-kiosk-setting-stepper">
            ${InfoButton(t('speedInfo'))}
            <span>${t('speed')}</span>
            <div class="ytkn-kiosk-stepper">
              <button ytkn-action="slower" title="${t('slower')}">${Icon('remove')}</button>
              <output ytkn-speed>${Utils.speedString(1)}</output>
              <button ytkn-action="faster" title="${t('faster')}">${Icon('add')}</button>
            </div>
          </div>
          <div class="ytkn-kiosk-setting ytkn-kiosk-setting-stepper">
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
          <div class="ytkn-kiosk-setting ytkn-kiosk-setting-stepper">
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
          <!-- Volume, in a card of its own, then the switches in another, a row each -->
          <div class="ytkn-kiosk-setting-group">
          <!-- Not a label: pressing the row would press the mute button -->
          <div class="ytkn-kiosk-setting ytkn-kiosk-setting-range">
            <span>${t('volume')}</span>
            <button type="button" class="ytkn-kiosk-mute" ytkn-action="mute"></button>
            <input type="range" min="0" max="1" step="0.01" ytkn-action="volume" aria-label="${t('volume')}" />
          </div>
          </div>
          <div class="ytkn-kiosk-setting-group">
          <label class="ytkn-kiosk-setting ytkn-kiosk-setting-switch">
            <span class="ytkn-kiosk-setting-name">
              <span>${t('settingUpNext')}</span>
              ${InfoButton(t('settingUpNextInfo'), { inline: true })}
            </span>
            <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="upNextBanner" />
          </label>
          <!-- Only while song requests are on (see renderSettings) -->
          <label class="ytkn-kiosk-setting ytkn-kiosk-setting-switch" ytkn-requests-option>
            <span class="ytkn-kiosk-setting-name">
              <span>${t('settingRequestsCode')}</span>
              ${InfoButton(t('settingRequestsCodeInfo'), { inline: true })}
            </span>
            <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="requestsCodeOnSong" />
          </label>
          <!-- Under it, while it's on: from half to twice its usual size, medium in the middle (see codeSizeValue) -->
          <div class="ytkn-kiosk-setting ytkn-kiosk-setting-range ytkn-kiosk-suboption" ytkn-requests-size-option>
            <span class="ytkn-kiosk-setting-name">
              <span>${t('settingRequestsCodeSize')}</span>
              ${InfoButton(t('settingRequestsCodeSizeInfo'), { inline: true })}
            </span>
            <input type="range" min="-1" max="1" step="0.25" ytkn-action="requests-code-size" aria-label="${t('settingRequestsCodeSize')}" />
          </div>
          <div class="ytkn-kiosk-setting ytkn-kiosk-intro">
            <span class="ytkn-kiosk-setting-name">
              <span id="ytkn-intro-label">${t('settingIntro')}</span>
              ${InfoButton(t('settingIntroInfo'), { inline: true })}
            </span>
            <div class="ytkn-kiosk-segmented" role="radiogroup" aria-labelledby="ytkn-intro-label">
              ${INTRO_MODES.map(mode => `<button type="button" role="radio" ytkn-intro="${mode.value}" title="${t(mode.title)}">${t(mode.label)}</button>`).join('')}
            </div>
          </div>
          </div>
        </div>
      </section>
    </div>
  `)
  document.body.append(localize(element))
  Kiosk.element = element
  bindTips(element)
  listeners.levels = Levels.listen(showLevels)
  // How many columns: one, two or three, for the window's width, or one for one screen's drawer
  listeners.layout = () => element.setAttribute('ytkn-layout', layoutName(drawer))
  oneColumnQuery.addEventListener('change', listeners.layout)
  twoColumnQuery.addEventListener('change', listeners.layout)
  if (drawer) {
    element.inert = !OneScreen.isOpen()
    listeners.drawer = OneScreen.onChange(drawerChanged)
    OneScreen.bindHandle(element.querySelector('.ytkn-kiosk-drawer-handle'))
    buildDrawerToggle()
    // Open to begin with, when single screen mode starts (not each time it's built)
    if (!drawerOpenedAtStart) {
      drawerOpenedAtStart = true
      OneScreen.open()
    }
  }

  // Messages over the preview. It lives outside the Kiosk so it can sit
  // above the pinned YouTube player.
  placeholderElement?.remove()
  placeholderElement = Utils.stringToDOM(`<div class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-placeholder"></div>`)
  document.body.append(localize(placeholderElement))
  // Catches taps on the preview (to play or pause) above the pinned player,
  // so they can't reach the Kiosk's own muted copy of the song
  tapElement?.remove()
  tapElement = Utils.stringToDOM(`<button class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-tap ytkn-hidden" title="${t('playPause')}" aria-label="${t('playPause')}"></button>`)
  document.body.append(localize(tapElement))
  upNextElement?.remove()
  upNextElement = Utils.stringToDOM(`<div class="ytkn-kiosk-preview-layer ytkn-kiosk-preview-up-next ytkn-hidden" aria-hidden="true"><div class="ytkn-up-next"></div></div>`)
  document.body.append(localize(upNextElement))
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
  // The card theme ready for the preview of each song's intro
  State.load().then(state => CardThemes.prepare(state))
  listeners.state = State.addChangeListener((state, old) => {
    // Just woken up: what's come in while it slept
    if (old.asleep && !state.asleep && state.on) loadRequests()
    if (state.cardTheme !== old.cardTheme) CardThemes.prepare(state)
    renderSettings()
    if (ui.tab === 'singers') renderList()
    if (state.requests !== old.requests || state.requestsPlaylist !== old.requestsPlaylist) {
      loadRequests({ asked: true })
      Requests.sync()
    }
    else if (state.requestsAutoAccept !== old.requestsAutoAccept) {
      // Auto accept turned on: what's waiting goes into the queue too
      if (state.requestsAutoAccept) acceptRequests(requests.videos ?? [])
      renderRequests()
    }
  })
  colourScheme.addEventListener('change', renderSettings)

  queueSignature = ''
  renderTabs()
  renderList()
  renderSettings()
  if (ui.results === null) runSearch(popularQuery(lang), { initial: true })
  else renderResults()
  listeners.requests = Requests.onStatus(renderRequests)
  // (Not while the session's asleep: see sleep.mjs)
  listeners.requestsCheck = setInterval(async () => (await State.load()).asleep || loadRequests(), REQUESTS_EVERY)
  Requests.sync()
  loadRequests()
  listeners.youtubeChanges = YouTubeChanges.onChange(renderYouTubeChanges)
  renderYouTubeChanges()
}

/** What the host's told about each kind of sign that YouTube's changed something (see YouTubeChanges) */
const YOUTUBE_CHANGED_TEXT = {
  search: 'youtubeChangedSearch',
  player: 'youtubeChangedPlayer',
  songs: 'youtubeChangedPlayer',
  menu: 'youtubeChangedMenus',
  advert: 'youtubeChangedOther',
  fallback: 'youtubeChangedOther',
}

/** Where a report goes: a new issue on GitHub, filled in (see reportUrl) */
const REPORT_URL = 'https://github.com/joshthompson/karaoke-night/issues/new'

/**
 * Tells the host when YouTube seems to have changed something (the
 * extension noticed it, in this tab or the Player's: see YouTubeChanges),
 * with a way to report it, and to put it away
 */
async function renderYouTubeChanges() {
  const element = Kiosk.element
  const signs = await YouTubeChanges.recent()
  if (Kiosk.element !== element || !element) return
  const box = element.querySelector('.ytkn-kiosk-youtube-changed')
  box.classList.toggle('ytkn-hidden', !signs.length)
  if (!signs.length) return
  box.querySelector('.ytkn-kiosk-youtube-changed-text').textContent = t(YOUTUBE_CHANGED_TEXT[signs[0].kind] ?? 'youtubeChangedOther')
  box.querySelector('.ytkn-kiosk-youtube-changed-report').href = reportUrl(signs)
}

/**
 * A new issue on GitHub about what the extension noticed: which signs, when,
 * and the extension's version. Nothing about the night (no songs or names).
 * It's only sent if the host chooses to, on GitHub's page.
 * @param {import('../youtube-changes.mjs').YTKNYouTubeChange[]} signs
 */
function reportUrl(signs) {
  const lines = signs.map(sign => `- ${sign.kind}${sign.detail ? ` (${sign.detail})` : ''}, ${new Date(sign.at).toISOString()}`)
  const body = [
    'Karaoke Night noticed that YouTube has changed something:',
    '',
    ...lines,
    '',
    `Version: ${chrome.runtime.getManifest().version}`,
    `Language: ${lang}`,
  ].join('\n')
  const title = `YouTube has changed something: ${[...new Set(signs.map(sign => sign.kind))].join(', ')}`
  return `${REPORT_URL}?${new URLSearchParams({ title, body })}`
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
  document.documentElement.classList.remove('ytkn-kiosk-open', 'ytkn-kiosk-drawer-built')
  if (listeners.queue !== null) Queue.removeChangeListener(listeners.queue)
  if (listeners.state !== null) State.removeChangeListener(listeners.state)
  if (listeners.resize !== null) window.removeEventListener('resize', listeners.resize)
  listeners.levels?.()
  listeners.fit?.disconnect()
  listeners.requests?.()
  clearInterval(listeners.requestsCheck)
  listeners.youtubeChanges?.()
  if (listeners.layout) {
    oneColumnQuery.removeEventListener('change', listeners.layout)
    twoColumnQuery.removeEventListener('change', listeners.layout)
  }
  listeners.drawer?.()
  listeners = { queue: null, state: null, resize: null, levels: null, fit: null, requests: null, requestsCheck: null, youtubeChanges: null, layout: null, drawer: null }
  colourScheme.removeEventListener('change', renderSettings)
  KioskPreview.release()
  placeholderElement?.remove()
  placeholderElement = null
  drawerToggle?.remove()
  drawerToggle = null
  tapElement?.remove()
  tapElement = null
  upNextElement?.remove()
  upNextElement = null
}

// Asked (by the background script, see openKiosk in background.mjs) whether
// a Kiosk is open, so it can switch to it rather than open another
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== StorageMethod || !changes[Config.KIOSK_PING_STORAGE_KEY] || !Kiosk.element) return
  // (Not one screen that's just gone back to two, its drawer still going)
  if (!ViewMode.isKiosk() && !ViewMode.isOneScreen()) return
  chrome.runtime.sendMessage({ type: 'ytkn-kiosk-here' }).catch(() => {})
})

// With no Kiosk open, a tab that's just showing YouTube's home page becomes
// the Kiosk (or one screen), rather than a new tab opening and this one being
// left behind. Not a search, a video or anything else someone might want to
// come back to, and not the Player (which opens on the home page too).
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'ytkn-become-kiosk') return
  const home = window.location.hostname === 'www.youtube.com' && window.location.pathname === '/'
    && !ViewMode.isPlayer() && !ViewMode.isKiosk()
  if (home && message.screens === 'one') ViewMode.setOneScreen(true)
  else if (home) Kiosk.open()
  sendResponse(home)
})

// A new language picked in the popup: build it all again in that (the next
// tick does, keeping the tab, search and results as they were)
onLanguageChange(() => {
  // Popular karaoke is in the extension's language (see popularQuery): found
  // again in the new one, when the Kiosk's built again
  if (!ui.query) ui.results = null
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
const oneColumnQuery = window.matchMedia('(max-width: 720px)')
/** Narrow enough for two columns, search beside the queue and the player */
const twoColumnQuery = window.matchMedia('(max-width: 1100px)')

/**
 * How many columns the Kiosk has (its ytkn-layout, which ytkn-kiosk.css
 * lays it out by): for the window's width, or one for one screen's drawer
 * @param {boolean} drawer
 * @returns {'one' | 'two' | 'three'}
 */
function layoutName(drawer) {
  if (drawer || oneColumnQuery.matches) return 'one'
  return twoColumnQuery.matches ? 'two' : 'three'
}

/** Does the Kiosk show one panel at a time */
function oneColumn() {
  return Kiosk.element?.getAttribute('ytkn-layout') === 'one'
}

/** Is the Kiosk one screen's drawer, at the side of the Player */
function isDrawer() {
  return !!Kiosk.element?.classList.contains('ytkn-kiosk-drawer')
}

/**
 * One screen's drawer opened or closed (see OneScreen): to a panel, if one's
 * asked for; with nobody using it a while, back to search's Home for the
 * next guest
 * @param {import('../one-screen.mjs').YTKNDrawerChange} change
 */
function drawerChanged({ open, view, focus, reset }) {
  const element = Kiosk.element
  if (!element || !isDrawer()) return
  element.inert = !open
  updateDrawerToggle()
  if (reset) {
    goHome()
    showView(element, 'search')
  }
  if (view) {
    if (view === 'queue' && ui.tab !== 'queue') {
      ui.tab = 'queue'
      ui.confirmClearHistory = false
      queueSignature = ''
      renderTabs()
      renderList()
    }
    showView(element, view)
  }
  if (focus) {
    // (Once it's no longer inert, and showing)
    requestAnimationFrame(() => element.querySelector('.ytkn-kiosk-search-form input')?.focus())
  }
}

/**
 * One screen's button that opens and closes the drawer. It never moves: at
 * the end of the floating bar while the drawer's closed, and when it slides
 * out, in the room left for it at the end of the drawer's bottom row (see
 * ytkn-kiosk-drawer-toggle-slot), where it closes it again. Outside the
 * drawer, which slides, so it's given the drawer's theme (see
 * renderSettings), and it shows with the bar (see ytkn-one-awake in
 * player.mjs). Its chevron turns as the drawer opens and closes.
 */
function buildDrawerToggle() {
  drawerToggle?.remove()
  drawerToggle = Utils.stringToDOM(`
    <button type="button" class="ytkn-one-toggle ytkn-themed" aria-controls="ytkn-kiosk-drawer">
      <svg class="ytkn-icon" viewBox="0 0 24 24" fill="currentcolor" aria-hidden="true">
        <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2v12h9V6H5Zm11 0v12h3V6h-3Z" />
        <path class="ytkn-one-toggle-chevron" d="M11 8.5 7.5 12l3.5 3.5 1.4-1.4-2.1-2.1 2.1-2.1L11 8.5Z" />
      </svg>
    </button>
  `)
  drawerToggle.setAttribute('ytkn-theme', Kiosk.element?.getAttribute('ytkn-theme') ?? 'dark')
  drawerToggle.addEventListener('click', () => {
    if (OneScreen.isOpen()) OneScreen.close()
    else OneScreen.open()
  })
  document.body.append(localize(drawerToggle))
  updateDrawerToggle()
}

/** What the drawer's toggle says it does: open it, or close it */
function updateDrawerToggle() {
  if (!drawerToggle) return
  const open = OneScreen.isOpen()
  const label = open ? t('oneScreenHide') : t('openKaraokeControls')
  drawerToggle.setAttribute('aria-expanded', String(open))
  drawerToggle.setAttribute('aria-label', label)
  drawerToggle.title = label
}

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

  element.querySelector('[ytkn-action=exit]')?.addEventListener('click', () => Kiosk.close())
  // One screen's drawer: to Karaoke Controls, after asking if a song's on (see OneScreen.exit)
  element.querySelector('[ytkn-action=exit-one-screen]')?.addEventListener('click', () => OneScreen.exit())
  // The logo's a little party, and the way back to the search's Home
  const logo = element.querySelector('[ytkn-action=logo]')
  logo.addEventListener('click', () => {
    celebrate(logo)
    if (oneColumn()) showView(element, 'search')
    goHome()
  })
  // The setup guide, in a tab of its own (an extension page, which only the
  // background script can open from here)
  element.querySelector('[ytkn-action=help]').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'ytkn-open-setup' }).catch(() => {})
  })
  // The host's seen that YouTube's changed something: until the next sign
  element.querySelector('[ytkn-action=youtube-changed-dismiss]').addEventListener('click', () => YouTubeChanges.dismiss())
  element.querySelector('[ytkn-action=settings]')?.addEventListener('click', () => SettingsModal(() => renderResults()))
  element.querySelector('[ytkn-action=about]').addEventListener('click', () => AboutModal())
  element.querySelector('[ytkn-action=theme]')?.addEventListener('click', async () => {
    const state = await State.load()
    State.update({ theme: resolvedTheme(state) === 'dark' ? 'light' : 'dark' })
  })
  element.querySelector('[ytkn-action=end-session]')?.addEventListener('click', endNight)
}

/**
 * Ends the night, once the host says so. The Player sees the session's
 * over, shows tonight's awards if the host wants them, and closes its
 * window (see endNight in player.mjs); this tab goes to YouTube's home page.
 */
async function endNight() {
  const end = await confirmEnd()
  if (!end) return
  Kiosk.close()
  await State.update({ on: false, endWithAwards: end.awards, ...Requests.ended(await State.load()) })
  await leaveForYouTubeHome()
}

/** At most how long ending the night waits for tonight's song requests playlist to be deleted before going to YouTube's home page (ms) */
const DELETE_REQUESTS_FOR = 5000

/**
 * The night's over: this tab goes to YouTube's home page, not whichever
 * video was behind the Kiosk. Tonight's song requests playlist is deleted
 * first, as leaving the page would stop that (whatever isn't done by then
 * is deleted next time, see Requests.sync).
 */
async function leaveForYouTubeHome() {
  await Promise.race([Requests.sync(), new Promise(resolve => setTimeout(resolve, DELETE_REQUESTS_FOR))])
  if (window.location.pathname !== '/' || window.location.search) window.location.assign('/')
}

/** Whether the host's been asked about a new session since the Kiosk was opened (see askAboutSession) */
let askedAboutSession = false

/**
 * Opened after a break (see NEW_SESSION_AFTER), asks whether to carry on
 * with the last session or start a new one (see session.mjs): once, each
 * time the Kiosk's opened. Closing it carries on, which changes nothing.
 */
async function askAboutSession() {
  if (askedAboutSession) return
  askedAboutSession = true
  const lastSong = await Session.lastSongIfQuiet()
  if (!lastSong || !Kiosk.element) return
  const startNew = await Confirm({
    title: t('sessionAskTitle'),
    text: t('sessionAskText', formatAgo(Date.now() - lastSong)),
    confirm: t('sessionNew'),
    cancel: t('sessionContinue'),
    theme: Kiosk.element.getAttribute('ytkn-theme') ?? 'dark',
  })
  await (startNew ? Session.startNew() : Session.keep())
}

/**
 * Asks first, saying what's going on now. If the Player's open and anyone's
 * sung tonight, the host picks: tonight's awards on the Player, then the
 * end, or just the end.
 * @returns {Promise<{ awards: boolean } | null>} How to end the session, or null not to
 */
async function confirmEnd() {
  const [queue, history, state] = await Promise.all([Queue.load(), History.load(), State.load()])
  const status = PlayerLink.live()
  const playing = !!status && status.itemId === queue.items[0]?.id && !status.paused
  // (Awards need a Player to show them, and someone who sang)
  const awards = !!status && NightAwards.tonight(history, state).length > 0
  // What's going on now, what the Player will do, and what's kept
  const text = [
    playing ? t('kioskEndPlaying') : queue.items.length ? t('kioskEndQueued') : '',
    status ? (awards ? t('kioskEndAwardsAsk') : t('kioskEndCloses')) : '',
    // (Only says the queue's kept when there's something in it)
    queue.items.length ? t('kioskEndKept') : t('kioskEndKeptHistory'),
  ]
  const answer = await Confirm({
    title: t('kioskEndConfirmTitle'),
    text: text.filter(Boolean).join(' '),
    confirm: awards ? t('kioskEndWithAwards') : t('kioskEndTitle'),
    other: awards ? t('kioskEndJustEnd') : undefined,
    theme: Kiosk.element?.getAttribute('ytkn-theme') ?? 'dark',
  })
  if (!answer) return null
  return { awards: answer === true }
}

/* Search (left panel) */

/** Playlists whose picture didn't load, and that have been fetched again for a new one (see bindSearch) */
const refreshedImages = new Set()

/**
 * Searching as it's typed: once typing stops for this long, if there's at
 * least this much. Each search is a whole YouTube search page (YouTube's own
 * search box only suggests as it's typed, and searches on Enter), and too
 * many get YouTube asking whether it's a person searching (see
 * YouTubeCheckError): so not after every pause, and not for a letter or
 * two. Enter still searches straight away, for anything.
 */
const TYPED_SEARCH = { after: 1000, least: 3 }

/** @param {HTMLElement} element */
function bindSearch(element) {
  const form = element.querySelector('.ytkn-kiosk-search-form')
  const input = form.querySelector('input')
  const kind = form.querySelector('select')
  kind.value = ui.kind
  let debounce

  form.addEventListener('submit', event => {
    event.preventDefault()
    clearTimeout(debounce)
    runSearch(input.value)
  })
  input.addEventListener('input', () => {
    clearTimeout(debounce)
    // Emptied (or cleared with the ×): back to Home, straight away
    if (!input.value.trim()) {
      if (ui.query || ui.list || ui.playlist) goHome()
      return
    }
    // (Not while YouTube wants its check done: only when asked, with Enter)
    if (ui.checking || input.value.trim().length < TYPED_SEARCH.least) return
    debounce = setTimeout(() => runSearch(input.value), TYPED_SEARCH.after)
  })
  // Its ×: emptied, back to Home (as emptying it by hand does), ready to type again
  form.querySelector('[ytkn-search-clear]').addEventListener('click', event => {
    event.preventDefault()
    input.value = ''
    input.dispatchEvent(new Event('input'))
    input.focus()
  })
  kind.addEventListener('change', () => {
    ui.kind = /** @type {YTKNSearchFor} */ (kind.value)
    // Search again with the new setting (what's typed, even if not searched yet)
    clearTimeout(debounce)
    if (input.value.trim()) runSearch(input.value, { force: true })
  })

  const results = element.querySelector('.ytkn-kiosk-results')
  // A playlist's picture that won't load (its signed address gone stale):
  // taken away, and the playlist's page fetched again for a new one, just once
  results.addEventListener('error', event => {
    const image = /** @type {HTMLElement} */ (event.target)
    const id = image.getAttribute?.('ytkn-playlist-image')
    if (!id) return
    image.remove()
    if (refreshedImages.has(id)) return
    refreshedImages.add(id)
    Playlists.refresh(id)
  }, true)
  results.addEventListener('click', event => {
    const button = event.target.closest('[ytkn-results-action]')
    if (button) return resultsAction(button.getAttribute('ytkn-results-action'), button.getAttribute('ytkn-id'), results)
    // The requests link: all of it's selected, to copy or drag
    if (event.target.matches('.ytkn-kiosk-link input')) return event.target.select()
    const row = event.target.closest('[ytkn-result]')
    if (!row) return
    const source = row.getAttribute('ytkn-source')
    const index = Number(row.getAttribute('ytkn-result'))
    const list = source === 'again' ? recentSongs : source === 'playlist' ? ui.playlist?.videos : source === 'requests' ? requests.videos : ui.results
    const video = list?.[index]
    // (A request's answered once it's queued: it doesn't come back)
    if (video) addToQueue(video, row, source === 'requests' ? { request: true, onAdded: () => answerRequests([video.id]) } : {})
  })
  results.addEventListener('scroll', () => maybeLoadMore(results), { passive: true })
  // Home shares out the room it has, so fits again when that changes
  listeners.fit = new ResizeObserver(() => fitHome(results))
  listeners.fit.observe(results)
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

  // Searching (or clearing the search) leaves the list or playlist that was open
  if (!initial) {
    ui.list = null
    ui.playlist = null
  }
  if (!query) {
    ui.query = ''
    // (Home, as it is, while YouTube wants its check done: nothing's searched
    // for until asked, see YouTubeCheckError)
    if (ui.checking) return renderResults()
    return runSearch(popularQuery(lang), { initial: true })
  }

  const controller = new AbortController()
  ui.searchController = controller
  ui.loading = true
  ui.error = null
  renderResults()

  try {
    const kind = initial ? 'karaoke' : ui.kind
    if (kind === 'playlists') {
      const playlists = await findPlaylists(query, controller.signal)
      if (controller.signal.aborted) return
      ui.checking = false
      ui.results = []
      ui.more = null
      ui.playlistResults = playlists
      ui.loading = false
      return renderResults()
    }
    const { videos: results, more } = await Search.page(query, { kind, signal: controller.signal })
    if (controller.signal.aborted) return
    ui.checking = false
    ui.results = results
    ui.more = more
    ui.playlistResults = null
    // A link to a video that isn't there
    if (!results.length && Search.linkedVideoId(query)) ui.error = t('couldNotReadVideo')
  } catch (error) {
    if (controller.signal.aborted) return
    ui.results = []
    ui.more = null
    ui.playlistResults = null
    ui.checking = error instanceof YouTubeCheckError
    ui.error = error instanceof YouTubeCheckError ? checkHtml(error.url) : t('searchFailed')
    console.log('YTKN Search error', error)
  }
  ui.loading = false
  renderResults()
}

/** @type {YTKNVideo[]} Songs from the history, for "Sing again" */
let recentSongs = []

/** The fewest rows each list on Home shows, however little room there is (the panel then scrolls) */
const HOME_MIN_ROWS = 2
/** The most rows a list on Home could need */
const HOME_MAX_ROWS = 30
/** How near the end of an open list (in pixels) to fetch more of it */
const LOAD_MORE_WITHIN = 400

/** @type {Record<YTKNSearchList, () => string>} */
const LIST_NAMES = {
  requests: () => t('requests'),
  again: () => t('singAgain'),
  playlists: () => t('playlists'),
  popular: () => t('popularKaraoke'),
}

// A playlist's title and picture came in
Playlists.onInfo(() => {
  if (Kiosk.element && !ui.query && !ui.playlist && (ui.list === null || ui.list === 'playlists')) renderResults()
})

/**
 * Draws the search panel, keeping the pictures already there: a new one,
 * even of the same picture, can be blank for a frame before it's painted, so
 * they'd all flicker each time it's drawn again
 * @param {HTMLElement} container
 * @param {string} html
 */
function drawResults(container, html) {
  /** @type {Map<string, HTMLImageElement[]>} Those that have loaded, by their HTML (one may be there twice) */
  const loaded = new Map()
  for (const image of container.querySelectorAll('img')) {
    if (image.complete && image.naturalWidth) loaded.set(image.outerHTML, [...(loaded.get(image.outerHTML) ?? []), image])
  }
  container.innerHTML = html
  for (const image of container.querySelectorAll('img')) {
    const same = loaded.get(image.outerHTML)?.shift()
    if (same) image.replaceWith(same)
  }
}

/**
 * The search panel: search results; or Home, its lists sharing the room; or
 * one of those lists, open in full; or a playlist
 */
async function renderResults() {
  const container = Kiosk.element?.querySelector('.ytkn-kiosk-results')
  if (!container) return

  if (ui.playlist) {
    const playlist = ui.playlist
    const state = await State.load()
    if (ui.playlist !== playlist) return
    drawResults(container, playlistHtml(playlist, state))
    return maybeLoadMore(container)
  }
  if (ui.query) {
    if (ui.loading) {
      drawResults(container, `<div class="ytkn-kiosk-empty">${t('searching')}</div>`)
      return
    }
    if (ui.playlistResults) {
      const state = await State.load()
      // (unless the search, or what's open, changed meanwhile)
      if (!ui.playlistResults || ui.playlist) return
      drawResults(container, `<h3 class="ytkn-kiosk-heading">${t('searchResults')}</h3>${foundPlaylistsHtml(ui.playlistResults, state)}`)
      return
    }
    drawResults(container, `
      <h3 class="ytkn-kiosk-heading">${t('searchResults')}</h3>
      ${resultsHtml()}
      ${moreButton(!ui.error && !!ui.more)}
    `)
    return maybeLoadMore(container)
  }

  const list = ui.list
  const [history, state] = await Promise.all([History.load(), State.load()])
  // (The search, the list or the playlist may have changed while the history loaded)
  if (ui.query || ui.playlist || ui.list !== list || !container.isConnected) return
  const seen = new Set()
  recentSongs = [...history.items]
    .sort((a, b) => b.when - a.when)
    .map(entry => entry.item?.video)
    .filter(video => video && !seen.has(video.id) && seen.add(video.id))

  if (list === null) {
    drawResults(container, homeHtml(state))
    return fitHome(container)
  }
  if (list === 'requests') {
    drawResults(container, crumbsHtml(LIST_NAMES.requests(), { end: requestsButtons(state) }) + requestRowsHtml(state))
    fitRequestsHeading(container)
  } else if (list === 'again') {
    drawResults(container, crumbsHtml(LIST_NAMES.again()) + (
      recentSongs.map((video, i) => resultRow(video, i, 'again')).join('') ||
      `<div class="ytkn-kiosk-empty">${t('noSongsFound')}</div>`
    ))
  } else if (list === 'playlists') {
    const add = `<button class="ytkn-kiosk-text-btn" ytkn-results-action="add-playlist">${Icon('add')} ${t('playlistAdd')}</button>`
    drawResults(container, crumbsHtml(LIST_NAMES.playlists(), { end: add }) + playlistRowsHtml(state))
  } else {
    drawResults(container, crumbsHtml(LIST_NAMES.popular()) + resultsHtml() + moreButton(!ui.loading && !ui.error && !!ui.more))
  }
  maybeLoadMore(container)
}

/**
 * Home: song requests (when they're on), Playlists, "Sing again" (if there's
 * any) and Popular karaoke. Each has every row it might show; fitHome then
 * hides those there's no room for.
 * @param {YTKNState} state
 */
function homeHtml(state) {
  const add = `<button class="ytkn-kiosk-icon-btn" ytkn-results-action="add-playlist" title="${t('playlistAdd')}" aria-label="${t('playlistAdd')}">${Icon('add')}</button>`
  let html = state.requests ? sectionHtml('requests', requestRowsHtml(state), false, requestsButtons(state)) : ''
  html += sectionHtml('playlists', playlistRowsHtml(state), false, add)
  if (recentSongs.length) {
    const rows = recentSongs.slice(0, HOME_MAX_ROWS).map((video, i) => resultRow(video, i, 'again')).join('')
    html += sectionHtml('again', rows, recentSongs.length > HOME_MAX_ROWS)
  }
  html += sectionHtml('popular', resultsHtml(), !ui.loading && !ui.error && !!ui.more)
  return `<div class="ytkn-kiosk-home">${html}</div>`
}

/**
 * A list on Home, with More to open it in full
 * @param {YTKNSearchList} list
 * @param {string} rows
 * @param {boolean} more Is there more of it than it has rows for
 * @param {string=} buttons Others, before More
 */
function sectionHtml(list, rows, more, buttons = '') {
  return `
    <section class="ytkn-kiosk-section" ${more ? 'ytkn-more' : ''}>
      <h3 class="ytkn-kiosk-heading">
        ${LIST_NAMES[list]()}
        <span class="ytkn-kiosk-heading-spacer"></span>
        ${buttons}
        <button class="ytkn-kiosk-text-btn ytkn-kiosk-see-more" ytkn-results-action="open-list" ytkn-id="${list}" hidden>
          ${t('more')}${Icon('chevron')}
        </button>
      </h3>
      <div class="ytkn-kiosk-section-rows">${rows}</div>
    </section>
  `
}

/**
 * Shares Home's room between its lists: a few rows each, then a row each in
 * turn while there's room, so each gets about the same (and a short list
 * leaves its share to the others). Rows there's no room for are hidden, and
 * a list with any hidden (or more to fetch) shows More.
 * @param {HTMLElement} container
 */
function fitHome(container) {
  // (First, as it changes how much room there is for rows)
  fitRequestsHeading(container)
  const home = container.querySelector('.ytkn-kiosk-home')
  if (!home) return
  const sections = [...home.querySelectorAll('.ytkn-kiosk-section')].map(section => {
    /** @type {HTMLElement[]} */
    const rows = [...section.querySelectorAll('.ytkn-kiosk-section-rows > .ytkn-kiosk-row')]
    rows.forEach(row => { row.hidden = false })
    return { section, rows, heights: rows.map(row => row.offsetHeight), shown: 0 }
  })

  const style = getComputedStyle(container)
  // (A pixel spare, so rounding never makes it scroll)
  const room = container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 1
  if (room > 0) {
    const allRows = sections.reduce((sum, { heights }) => sum + heights.reduce((a, b) => a + b, 0), 0)
    let spare = room - (home.offsetHeight - allRows)
    for (const section of sections) {
      section.shown = Math.min(HOME_MIN_ROWS, section.rows.length)
      spare -= section.heights.slice(0, section.shown).reduce((a, b) => a + b, 0)
    }
    let added = true
    while (added) {
      added = false
      for (const section of sections) {
        const height = section.heights[section.shown]
        if (height === undefined || height > spare) continue
        spare -= height
        section.shown++
        added = true
      }
    }
  } else {
    // Not showing (one panel at a time): until it does
    sections.forEach(section => { section.shown = Math.min(5, section.rows.length) })
  }

  for (const { section, rows, shown } of sections) {
    rows.forEach((row, i) => { row.hidden = i >= shown })
    const more = section.querySelector('.ytkn-kiosk-see-more')
    if (more) more.hidden = shown >= rows.length && !section.hasAttribute('ytkn-more')
  }
}

/**
 * The requests heading, on Home or in the path of the open list: when it
 * doesn't all fit on one line, its buttons (requestsButtons) go on a line of
 * their own under it. Measured, as it depends on the language.
 * @param {HTMLElement} container
 */
function fitRequestsHeading(container) {
  const heading = container.querySelector('.ytkn-kiosk-request-options')?.parentElement
  if (!heading) return
  heading.classList.remove('ytkn-kiosk-tight')
  // With room for More, whether or not it's needed: that depends on the rows
  // there's room for, and so on this
  const more = /** @type {HTMLElement | null} */ (heading.querySelector('.ytkn-kiosk-see-more'))
  const moreHidden = more?.hidden
  if (more) more.hidden = false
  // (In the path, the name's cut short before anything overflows)
  const name = heading.querySelector('.ytkn-kiosk-crumb-current')
  const tight = heading.scrollWidth > heading.clientWidth || !!name && name.scrollWidth > name.clientWidth
  if (more) more.hidden = !!moreHidden
  heading.classList.toggle('ytkn-kiosk-tight', tight)
}

/**
 * The path at the top of an open list: Home > Playlists > a playlist
 * @param {string} title What's open
 * @param {{ playlist?: string, sub?: string, end?: string, save?: string }=} options A playlist's id, a line under (with its Save button), and buttons at the end
 */
function crumbsHtml(title, { playlist, sub = '', end = '', save = '' } = {}) {
  const separator = `<span class="ytkn-kiosk-crumb-sep" aria-hidden="true">${Icon('chevron')}</span>`
  return `
    <div class="ytkn-kiosk-crumbs">
      <nav class="ytkn-kiosk-crumbs-path">
        <button class="ytkn-kiosk-crumb ytkn-kiosk-crumb-home" ytkn-results-action="go-home" title="${t('home')}" aria-label="${t('home')}">${Icon('home')}</button>
        ${separator}
        ${playlist ? `
          ${ui.query
            ? `<button class="ytkn-kiosk-crumb" ytkn-results-action="close-playlist">${t('searchResults')}</button>`
            : `<button class="ytkn-kiosk-crumb" ytkn-results-action="open-list" ytkn-id="playlists">${LIST_NAMES.playlists()}</button>`}
          ${separator}
        ` : ''}
        <span class="ytkn-kiosk-crumb-current" aria-current="page">${title}</span>
        ${playlist || end ? '<span class="ytkn-kiosk-heading-spacer"></span>' : ''}
        ${playlist ? `
          <a class="ytkn-kiosk-icon-btn" href="/playlist?list=${encodeURIComponent(playlist)}" target="_blank" rel="noopener"
            title="${t('playlistOpen')}" aria-label="${t('playlistOpen')}">${Icon('open')}</a>
        ` : ''}
        ${end}
      </nav>
      ${sub || save ? `<div class="ytkn-kiosk-crumbs-sub"><span>${sub}</span>${save}</div>` : ''}
    </div>
  `
}

/**
 * YouTube wants to check it's a person searching (see YouTubeCheckError):
 * that's done on YouTube, in a tab of its own, then the search tried again
 * @param {string} url The search on YouTube, which shows the check
 */
function checkHtml(url) {
  return `
    <strong>${t('youtubeCheckTitle')}</strong>
    <span>${t('youtubeCheckText')}</span>
    <span class="ytkn-kiosk-check-actions">
      <a class="ytkn-kiosk-text-btn" href="${Utils.safeText(url)}" target="_blank" rel="noopener">${t('youtubeCheckOpen')}</a>
      <button type="button" class="ytkn-kiosk-text-btn" ytkn-results-action="retry">${t('youtubeCheckRetry')}</button>
    </span>
  `
}

/** The songs found (popular karaoke, before searching) */
function resultsHtml() {
  if (ui.loading) return `<div class="ytkn-kiosk-empty">${t('loading')}</div>`
  if (ui.error) return `<div class="ytkn-kiosk-empty">${ui.error}</div>`
  if (!ui.results?.length) return `<div class="ytkn-kiosk-empty">${t('noSongsFound')}</div>`
  return ui.results.map((video, i) => resultRow(video, i, 'search')).join('')
}

/**
 * At the end of an open list, while there's more of it to fetch. Scrolling
 * near the end fetches it anyway; this is for when that doesn't.
 * @param {boolean} available
 */
function moreButton(available) {
  if (!available) return ''
  return `
    <button class="ytkn-kiosk-text-btn ytkn-kiosk-more" ytkn-results-action="more" ${ui.loadingMore ? 'disabled' : ''}>
      ${ui.loadingMore ? t('loading') : t('more')}
    </button>
  `
}

/**
 * The playlists, each to open
 * @param {YTKNState} state
 */
function playlistRowsHtml(state) {
  // (Each taken off with its Saved button, once open, or in Add playlist)
  const rows = Playlists.shown(state)
    .map(({ id, season }) => playlistRowHtml(id, Playlists.info(id), { season, open: true }))
    .join('')
  return rows || `<div class="ytkn-kiosk-empty">${t('playlistNoneFound')}</div>`
}

/**
 * What a search for playlists found, each to open, or save to Playlists
 * @param {import('../search.mjs').YTKNPlaylistInfo[]} playlists
 * @param {YTKNState} state
 */
function foundPlaylistsHtml(playlists, state) {
  if (ui.error) return `<div class="ytkn-kiosk-empty">${ui.error}</div>`
  if (!playlists.length) return `<div class="ytkn-kiosk-empty">${t('playlistNoneFound')}</div>`
  return playlists.map(playlist => {
    const saved = Playlists.isShown(state, playlist.id)
    const label = saved ? t('playlistRemove') : t('playlistSave')
    // (Round, as a song's add is; and, saved, ticked in green as a queued song is)
    const save = `
      <button class="ytkn-kiosk-row-add ytkn-kiosk-row-save ${saved ? 'ytkn-kiosk-saved' : ''}" ytkn-results-action="save-playlist" ytkn-id="${Utils.safeText(playlist.id)}"
        title="${label}" aria-label="${label}" aria-pressed="${saved}">${Icon(saved ? 'check' : 'add')}</button>
    `
    return playlistRowHtml(playlist.id, playlist, { chevron: true, actions: save })
  }).join('')
}

/**
 * A playlist, to open
 * @param {string} id
 * @param {import('../search.mjs').YTKNPlaylistInfo | null} info null until it's loaded
 * @param {{ season?: string, open?: boolean, chevron?: boolean, actions?: string }} options Its season's label;
 *   a round › at its end, as a song's add is (open), or a plain one, before other buttons (chevron)
 */
function playlistRowHtml(id, info, { season, open = false, chevron = false, actions = '' }) {
  const sub = [info?.channel, info?.count].filter(Boolean).map(text => Utils.safeText(text)).join(' · ')
  return `
    <div class="ytkn-kiosk-row ytkn-kiosk-playlist">
      <button class="ytkn-kiosk-playlist-open" ytkn-results-action="open-playlist" ytkn-id="${Utils.safeText(id)}">
        <span class="ytkn-kiosk-thumb">
          ${info?.image ? `<img src="${Utils.safeText(info.image)}" alt="" loading="lazy" ytkn-playlist-image="${Utils.safeText(id)}" />` : ''}
          <span class="ytkn-kiosk-thumb-playlist">${Icon('queue')}</span>
        </span>
        <span class="ytkn-kiosk-row-text">
          <span class="ytkn-kiosk-row-title">${info ? Utils.safeText(info.title) : t('loading')}</span>
          <span class="ytkn-kiosk-row-sub">
            ${season ? `<span class="ytkn-kiosk-season">${t(season)}</span>` : ''}
            ${sub ? `<span>${sub}</span>` : ''}
          </span>
        </span>
        ${chevron ? `<span class="ytkn-kiosk-playlist-chevron" aria-hidden="true">${Icon('chevron')}</span>` : ''}
        ${open ? `<span class="ytkn-kiosk-row-add ytkn-kiosk-row-open" aria-hidden="true">${Icon('chevron')}</span>` : ''}
      </button>
      ${actions}
    </div>
  `
}

/**
 * An open playlist: its songs, to add to the queue
 * @param {NonNullable<typeof ui.playlist>} playlist
 */
function playlistHtml(playlist, state) {
  const info = playlist.info
  const sub = [info?.channel, info?.count].filter(Boolean).map(text => Utils.safeText(text)).join(' · ')
  const saved = Playlists.isShown(state, playlist.id)
  const save = `
    <button class="ytkn-kiosk-text-btn ytkn-kiosk-save ${saved ? 'ytkn-kiosk-saved' : ''}" ytkn-results-action="save-playlist" ytkn-id="${Utils.safeText(playlist.id)}"
      aria-pressed="${saved}" ${saved ? `title="${t('playlistRemove')}"` : ''} ${info ? '' : 'disabled'}>
      ${Icon(saved ? 'check' : 'add')} ${saved ? t('playlistSaved') : t('playlistSave')}
    </button>
  `
  let html = crumbsHtml(info ? Utils.safeText(info.title) : t('loading'), { playlist: playlist.id, sub, save })
  if (playlist.loading) html += `<div class="ytkn-kiosk-empty">${t('loading')}</div>`
  else if (playlist.error) html += `<div class="ytkn-kiosk-empty">${playlist.error}</div>`
  else if (!playlist.videos.length) html += `<div class="ytkn-kiosk-empty">${t('noSongsFound')}</div>`
  else html += playlist.videos.map((video, i) => resultRow(video, i, 'playlist')).join('') + moreButton(!!playlist.more)
  return html
}

/**
 * The search panel's buttons, other than adding a song
 * @param {string} action
 * @param {string | null} id A playlist's, or a list's
 * @param {HTMLElement} container The results, to scroll
 */
async function resultsAction(action, id, container) {
  if (action === 'more') return loadNext()
  if (action === 'go-home') return goHome()
  if (action === 'retry') {
    // (What's typed now: more may have been typed since)
    const typed = /** @type {HTMLInputElement | null | undefined} */ (Kiosk.element?.querySelector('.ytkn-kiosk-search-form input'))?.value.trim()
    return typed ? runSearch(typed, { force: true }) : runSearch(popularQuery(lang), { initial: true })
  }
  if (action === 'close-playlist') {
    ui.playlist = null
    container.scrollTop = 0
    return renderResults()
  }
  if (action === 'save-playlist' && id) {
    const state = await State.load()
    if (Playlists.isShown(state, id)) await Playlists.remove(id)
    else {
      const info = ui.playlist?.id === id ? ui.playlist.info : ui.playlistResults?.find(playlist => playlist.id === id)
      if (info) await Playlists.add(info)
    }
    return renderResults()
  }
  if (action === 'open-list' && id && id in LIST_NAMES) {
    ui.list = /** @type {YTKNSearchList} */ (id)
    ui.playlist = null
    container.scrollTop = 0
    return renderResults()
  }
  if (action === 'open-playlist' && id) {
    // (Its path's Home > Playlists > it, from Home too; or, from a search,
    // Home > Search results > it)
    if (!ui.query) ui.list = 'playlists'
    container.scrollTop = 0
    return openPlaylist(id, ui.playlistResults?.find(playlist => playlist.id === id))
  }
  if (action === 'add-playlist') {
    AddPlaylistModal(() => renderResults())
  }
  if (action === 'refresh-requests') return loadRequests({ asked: true })
  if (action === 'make-requests') return Requests.make()
  if (action === 'copy-requests-link') return copyRequestsLink(container)
  // (Turned on, those waiting are queued: see the state listener)
  if (action === 'toggle-auto-accept') return State.update({ requestsAutoAccept: !(await State.load()).requestsAutoAccept })
  if (action === 'dismiss-request' && id) return answerRequests([id])
}

/** Back to the search panel's Home: out of any list or playlist, and the search cleared */
function goHome() {
  ui.list = null
  ui.playlist = null
  const container = Kiosk.element?.querySelector('.ytkn-kiosk-results')
  if (container) container.scrollTop = 0
  // Home is what's there before searching (and something typed, not yet
  // searched for, goes too)
  const input = /** @type {HTMLInputElement | null} */ (Kiosk.element?.querySelector('.ytkn-kiosk-search-form input'))
  if (input) input.value = ''
  if (ui.query) return runSearch('')
  return renderResults()
}

/**
 * The list open (or the search's results) if it's one there may be more of
 * @returns {'search' | 'playlist' | null}
 */
function pagedList() {
  if (ui.playlist) return ui.playlist.loading ? null : 'playlist'
  if (ui.query ? !ui.playlistResults : ui.list === 'popular') return ui.loading ? null : 'search'
  return null
}

/**
 * Fetches more of the list open, when it's scrolled near its end (or is too
 * short to scroll)
 * @param {HTMLElement} container
 */
function maybeLoadMore(container) {
  // (Nothing more of YouTube, unasked, while it wants its check done)
  if (ui.loadingMore || ui.checking || !pagedList()) return
  if (container.scrollTop + container.clientHeight < container.scrollHeight - LOAD_MORE_WITHIN) return
  loadNext()
}

/** Fetches the next lot of the list open */
async function loadNext() {
  if (ui.loadingMore) return
  const list = pagedList()
  if (list === 'playlist') {
    const playlist = /** @type {NonNullable<typeof ui.playlist>} */ (ui.playlist)
    if (!playlist.more) return
    const more = await loadMore('browse', playlist.more)
    const videos = more ? joinVideos(playlist.videos, more.videos) : playlist.videos
    // (It ends if the next lot has nothing new)
    playlist.more = videos.length > playlist.videos.length ? more?.more ?? null : null
    playlist.videos = videos
  } else if (list === 'search') {
    if (!ui.more) return
    const results = ui.results ?? []
    const more = await loadMore('search', ui.more)
    // (unless there's been another search since)
    if (ui.results !== results) return
    const videos = more ? joinVideos(results, more.videos) : results
    ui.more = videos.length > results.length ? more?.more ?? null : null
    ui.results = videos
  } else return
  renderResults()
}

/**
 * The next lot of a list. If it won't come (YouTube's API changes now and
 * then), the list just ends where it is.
 * @param {'search' | 'browse'} endpoint
 * @param {string} token
 * @returns {Promise<import('../search.mjs').YTKNVideoPage | null>}
 */
async function loadMore(endpoint, token) {
  ui.loadingMore = true
  renderResults()
  try {
    return await Search.more(endpoint, token)
  } catch (error) {
    console.log('YTKN More', error)
    return null
  } finally {
    ui.loadingMore = false
  }
}

/**
 * @param {YTKNVideo[]} videos
 * @param {YTKNVideo[]} more
 * @returns {YTKNVideo[]} Both, without repeats
 */
function joinVideos(videos, more) {
  const seen = new Set(videos.map(video => video.id))
  return [...videos, ...more.filter(video => !seen.has(video.id) && seen.add(video.id))]
}

/**
 * Playlists for what's typed: or, for a link to one, that one
 * @param {string} query
 * @param {AbortSignal} signal
 * @returns {Promise<import('../search.mjs').YTKNPlaylistInfo[]>}
 */
async function findPlaylists(query, signal) {
  const linked = Search.linkedPlaylistId(query)
  if (!linked) return Search.playlists(query, { signal })
  const found = await Search.playlist(linked, { signal })
  return found ? [found.info] : []
}

/**
 * Shows a playlist's songs in the search panel
 * @param {string} id
 * @param {import('../search.mjs').YTKNPlaylistInfo=} known What a search found about it
 */
async function openPlaylist(id, known) {
  const playlist = { id, info: known ?? Playlists.info(id), videos: [], more: null, loading: true, error: null }
  Playlists.opened(id)
  ui.playlist = playlist
  renderResults()
  try {
    const found = await Search.playlist(id)
    if (!found) throw new Error('No such playlist')
    // (Its page doesn't say whose it is, but the playlist's listing may)
    playlist.info = { ...found.info, channel: playlist.info?.channel }
    playlist.videos = found.page.videos
    playlist.more = found.page.more
    Playlists.remember(found.info)
  } catch (error) {
    console.log('YTKN Playlist', id, error)
    playlist.error = t('playlistCouldNotLoad')
  }
  playlist.loading = false
  if (ui.playlist === playlist) renderResults()
}

/**
 * @param {YTKNVideo} video
 * @param {number} index
 * @param {'search' | 'again' | 'playlist'} source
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
 * @param {() => void=} onAdded Once it's queued
 */
function addToQueue(video, row, { request = false, onAdded } = {}) {
  const drawer = isDrawer()
  AddItemModal(video, async item => {
    const queue = await Queue.add(request ? { ...item, request } : item)
    onAdded?.()
    // One screen: when they're on, along the top of the song (the drawer
    // stays open, for another song, and closes once nobody's using it)
    if (drawer && isDrawer()) OneScreen.notice(addedNotice(queue))
    // With one panel at a time, show where it went
    if (oneColumn() && Kiosk.element) {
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
  }, { requester: request ? video.requester : undefined, compact: drawer })
}

/**
 * What a guest's told on one screen when they've added a song: when it's on
 * @param {YTKNQueue} queue With their song last
 * @returns {string}
 */
function addedNotice(queue) {
  const index = queue.items.length - 1
  if (index === 0) return t('oneScreenAddedNow')
  const status = PlayerLink.live()
  const remaining = status?.itemId && status.itemId === queue.items[0]?.id && status.duration
    ? (status.duration - status.time - Config.VIDEO_END_BUFFER) / (status.rate || 1)
    : undefined
  const wait = Queue.waitTimes(queue, remaining)[index]
  return wait < 60 ? t('oneScreenAddedNext') : t('oneScreenAddedWait', Utils.minutesString(wait))
}

/* Song requests (see requests.mjs) */

/** How often the Kiosk checks for new requests while it's open (as well as when it opens, from the refresh button, and as the last song ends: see checkRequestsAtEnd) */
const REQUESTS_EVERY = 2 * 60 * 1000
/** How long before the last song in the queue ends to check for requests (s) */
const REQUESTS_BEFORE_END = 10

/**
 * What's waiting, for the playlist that's set: the songs (null until
 * they've been fetched), and anything that's stopped them being fetched
 * @type {{ playlist: string, videos: YTKNVideo[] | null, loading: boolean, problem: 'failed' | 'checking' | null, at: number }}
 */
let requests = { playlist: '', videos: null, loading: false, problem: null, at: 0 }

/**
 * Fetches the requests playlist again: when the Kiosk opens, every
 * REQUESTS_EVERY, as the last song ends (see checkRequestsAtEnd), and when
 * the host asks. One at a time, and not while
 * YouTube wants to check it's a person (see YouTubeCheckError), unless the
 * host asks.
 * @param {{ asked?: boolean }=} options asked: from the refresh button (or the settings)
 */
async function loadRequests({ asked = false } = {}) {
  const state = await State.load()
  if (!Requests.isOn(state)) {
    requests = { playlist: '', videos: null, loading: false, problem: null, at: 0 }
    return renderRequests()
  }
  const playlist = state.requestsPlaylist
  const same = requests.playlist === playlist
  if (same && requests.loading) return
  if (!asked && ui.checking) {
    requests = { playlist, videos: same ? requests.videos : null, loading: false, problem: 'checking', at: requests.at }
    return renderRequests()
  }
  requests = { playlist, videos: same ? requests.videos : null, loading: true, problem: null, at: Date.now() }
  renderRequests()
  try {
    const videos = await Requests.load(playlist)
    if (requests.playlist !== playlist) return
    ui.checking = false
    // Gone from YouTube: the host's offered another (see Requests.lost)
    if (!videos) {
      requests = { playlist: '', videos: null, loading: false, problem: null, at: 0 }
      return Requests.lost(playlist)
    }
    requests = { ...requests, videos: videos.filter(video => !answering.has(video.id)), loading: false, problem: null }
    if (state.requestsAutoAccept) acceptRequests(requests.videos)
    else noticeRequests(requests.videos, false)
  } catch (error) {
    if (requests.playlist !== playlist) return
    const checking = error instanceof YouTubeCheckError
    if (checking) ui.checking = true
    else console.log('YTKN Requests', error)
    requests = { ...requests, loading: false, problem: checking ? 'checking' : 'failed' }
  }
  renderRequests()
}

/** The song requests were last checked for as it ended, so it's only the once (see checkRequestsAtEnd) */
let requestsCheckedAtEndOf = ''

/**
 * The song that's on is the last in the queue, and it's nearly over: check
 * for requests, in case one's come in since the last look, so it's there
 * before the queue runs out (and with auto accept, it's queued, and plays
 * next). Once a song, and not if they've just been checked anyway.
 * @param {YTKNQueue} queue
 * @param {YTKNState} state
 * @param {NonNullable<ReturnType<typeof liveStatus>>} status The Player's, for the song that's on
 */
function checkRequestsAtEnd(queue, state, status) {
  const current = queue.items[0]
  if (!current || queue.items.length > 1 || !status.duration || !Requests.isOn(state)) return
  // The host's said this is the last song: nothing more's going on
  if (Queue.isLastSong(queue, current)) return
  if (requestsCheckedAtEndOf === current.id) return
  // Where it's got to by now, since the Player said, and how long that leaves
  const rate = status.rate || 1
  const time = status.time + (status.paused ? 0 : (Date.now() - status.at) / 1000 * rate)
  const remaining = (status.duration - Config.VIDEO_END_BUFFER - time) / rate
  if (remaining > REQUESTS_BEFORE_END) return
  requestsCheckedAtEndOf = current.id
  if (Date.now() - requests.at < REQUESTS_BEFORE_END * 1000) return
  loadRequests()
}

/** The requests one screen's told everyone about, so each is only the once (see noticeRequests) */
const noticedRequests = new Set()

/**
 * One screen: new song requests on the screen, along the top of the song,
 * once each. Waiting for someone to queue them, pressing one opens them;
 * with Auto accept, it says they're in the queue.
 * @param {YTKNVideo[]} videos Newest first
 * @param {boolean} added They went straight into the queue
 */
function noticeRequests(videos, added) {
  if (!isDrawer()) return
  // The first look tonight (or since this tab became one screen) isn't news
  const first = !noticedRequests.size && !added
  const fresh = videos.filter(video => !noticedRequests.has(video.id))
  fresh.forEach(video => noticedRequests.add(video.id))
  if (first) return
  for (const video of [...fresh].reverse()) {
    const name = video.requester?.name
    const text = added
      ? (name ? t('oneScreenRequestAdded', name, video.title) : t('oneScreenRequestAddedSomeone', video.title))
      : (name ? t('oneScreenRequestAsked', name, video.title) : t('oneScreenRequestAskedSomeone', video.title))
    OneScreen.notice(text, {
      picture: video.requester?.picture,
      onClick: added ? () => OneScreen.open('queue') : () => {
        goHome()
        OneScreen.open('search')
      },
    })
  }
}

/** Shows the requests again, wherever they are: on Home, or open in full */
function renderRequests() {
  if (Kiosk.element && !ui.query && !ui.playlist && (ui.list === null || ui.list === 'requests')) renderResults()
}

/**
 * The requests being answered in this tab: left out of what's fetched in the
 * meantime, so none is queued twice
 * @type {Set<string>}
 */
const answering = new Set()

/**
 * Requests have been queued or turned down: they go, from here and from the
 * playlist on YouTube, and don't come back
 * @param {string[]} videoIds
 * @param {string=} playlist The playlist they're from (the one listed, unless said)
 */
async function answerRequests(videoIds, playlist = requests.playlist) {
  if (!playlist || !videoIds.length) return
  videoIds.forEach(id => answering.add(id))
  if (requests.playlist === playlist) {
    requests = { ...requests, videos: requests.videos?.filter(video => !videoIds.includes(video.id)) ?? null }
    renderRequests()
  }
  await Requests.answer(playlist, videoIds)
}

/**
 * Auto accept (requestsAutoAccept): requests go straight into the queue, the
 * oldest first, with nobody singing them yet. They're marked as requests, so
 * the host announces them as one (see Voice.announcement) until someone's
 * picked.
 * @param {YTKNVideo[]} videos Newest first, as the requests are listed
 */
async function acceptRequests(videos) {
  const playlist = requests.playlist
  const waiting = videos.filter(video => !answering.has(video.id))
  if (!playlist || !waiting.length) return
  waiting.forEach(video => answering.add(video.id))
  requests = { ...requests, videos: requests.videos?.filter(video => !answering.has(video.id)) ?? null }
  renderRequests()
  for (const video of [...waiting].reverse()) {
    await Queue.add({ name: '', speed: 1, lyrics: await LyricsMemory.get(video.id), video, request: true })
  }
  noticeRequests(waiting, true)
  console.log(`YTKN Requests: accepted ${waiting.length}`)
  await answerRequests(waiting.map(video => video.id), playlist)
}

/**
 * The requests heading's buttons: how many are waiting, Auto accept's
 * switch, and check for more (once there's a playlist to check)
 * @param {YTKNState} state
 */
function requestsButtons(state) {
  if (!state.requestsPlaylist) return ''
  const count = requests.videos?.length
    ? `<span class="ytkn-kiosk-count">${formatNumber(requests.videos.length)}</span>`
    : ''
  const auto = !!state.requestsAutoAccept
  return `
    <span class="ytkn-kiosk-request-options">
      ${count}
      <button type="button" class="ytkn-kiosk-auto-accept" role="switch" aria-checked="${auto}" ytkn-results-action="toggle-auto-accept"
        title="${t('settingRequestsAutoAcceptInfo')}">
        <span class="ytkn-kiosk-auto-accept-label">${t('settingRequestsAutoAccept')}</span>
        <span class="ytkn-kiosk-auto-accept-switch"></span>
      </button>
      <button class="ytkn-kiosk-icon-btn ${requests.loading ? 'ytkn-kiosk-refreshing' : ''}" ytkn-results-action="refresh-requests"
        title="${t('requestsRefresh')}" aria-label="${t('requestsRefresh')}" ${requests.loading ? 'disabled' : ''}>${Icon('restart')}</button>
    </span>
  `
}

/** How long the requests link's button says it's been copied (ms) */
const LINK_COPIED_FOR = 2000
/** The timer while it says so. null otherwise */
let linkCopiedTimer = null

/**
 * The requests playlist's invite link (the one in the Player's QR code), to
 * see, and to copy and send to guests who can't scan the code
 * @param {YTKNState} state
 */
function requestsLinkHtml(state) {
  if (!state.requestsLink) return ''
  return `
    <div class="ytkn-kiosk-link">
      <input type="text" readonly dir="ltr" value="${Utils.safeText(state.requestsLink)}" aria-label="${t('requestsLink')}" />
      <button type="button" class="ytkn-kiosk-text-btn" ytkn-results-action="copy-requests-link" aria-live="polite">${copyLinkLabel()}</button>
    </div>
  `
}

/** What the requests link's button says: Copy link, or for a moment after, Copied */
function copyLinkLabel() {
  return linkCopiedTimer ? t('requestsLinkCopied') : t('requestsLinkCopy')
}

/**
 * Copies the requests link. If the browser won't, it's left selected, to
 * copy by hand.
 * @param {HTMLElement} container
 */
async function copyRequestsLink(container) {
  const input = /** @type {HTMLInputElement | null} */ (container.querySelector('.ytkn-kiosk-link input'))
  if (!input) return
  try {
    await navigator.clipboard.writeText(input.value)
  } catch (error) {
    console.log('YTKN Requests: couldn\'t copy the link', error)
    input.focus()
    return input.select()
  }
  // (Only the button's words, found again each time, as the list may have
  // been drawn again since: drawing it here would take the button's focus)
  const label = () => {
    const button = Kiosk.element?.querySelector('[ytkn-results-action=copy-requests-link]')
    if (button) button.textContent = copyLinkLabel()
  }
  clearTimeout(linkCopiedTimer)
  linkCopiedTimer = setTimeout(() => {
    linkCopiedTimer = null
    label()
  }, LINK_COPIED_FOR)
  label()
}

/**
 * Tonight's playlist being made: a thin bar of its steps, filled up to the
 * one it's on, and that step's name
 */
function makingHtml() {
  const now = Math.min(Requests.step(), MAKING_STEPS.length - 1)
  const segments = MAKING_STEPS.map((_, i) => `<span class="${i < now ? 'ytkn-done' : i === now ? 'ytkn-now' : ''}"></span>`).join('')
  return `
    <div class="ytkn-kiosk-empty ytkn-kiosk-making">
      <span>${t('requestsMaking')}</span>
      <span class="ytkn-kiosk-steps" role="progressbar" aria-valuemin="0" aria-valuemax="${MAKING_STEPS.length}"
        aria-valuenow="${now}" aria-valuetext="${t(MAKING_STEPS[now])}">${segments}</span>
      <span class="ytkn-kiosk-step-name">${t('requestsStep', formatNumber(now + 1), formatNumber(MAKING_STEPS.length), t(MAKING_STEPS[now]))}</span>
    </div>
  `
}

/**
 * The requests waiting, and the playlist's link. With no playlist
 * for tonight, the button that makes one: it's only ever made when the host
 * asks (see Requests.make), after saying why it isn't there, if it went.
 * @param {YTKNState} state
 */
function requestRowsHtml(state) {
  const making = Requests.status()
  if (making === 'making') return makingHtml()
  if (!state.requestsPlaylist) {
    const why = making === 'signedOut' ? t('requestsSignedOut')
      : making === 'failed' ? t('requestsNotMade')
      : making === 'gone' ? t('requestsGone')
      : t('requestsMakeText')
    return `
      <div class="ytkn-kiosk-empty">
        <span>${why}</span>
        <span class="ytkn-kiosk-check-actions">
          <button type="button" class="ytkn-kiosk-text-btn ytkn-kiosk-make-btn" ytkn-results-action="make-requests">${Icon('add')} ${t('requestsMake')}</button>
        </span>
      </div>
    `
  }
  // Over the songs waiting, or under the words that say there are none
  const link = requestsLinkHtml(state)
  return requests.videos?.length && requests.problem !== 'checking' ? link + waitingHtml(state) : waitingHtml(state) + link
}

/**
 * The requests waiting, or why there aren't any
 * @param {YTKNState} state
 */
function waitingHtml(state) {
  const empty = text => `<div class="ytkn-kiosk-empty">${text}</div>`
  if (requests.problem === 'checking') return empty(t('youtubeCheckTitle'))
  if (requests.problem === 'failed' && !requests.videos?.length) return empty(t('requestsFailed'))
  if (!requests.videos) return empty(t('loading'))
  if (!requests.videos.length && state.requestsAutoAccept) {
    return `
      <div class="ytkn-kiosk-empty ytkn-kiosk-auto-on">
        <strong>${t('requestsAutoOn')}</strong>
        <span>${t('requestsAutoOnText')}</span>
      </div>
    `
  }
  if (!requests.videos.length) return empty(t('requestsNone'))
  return requests.videos.map((video, i) => requestRowHtml(video, i)).join('')
}

/**
 * A song a guest's asked for: the row queues it (asking who's singing, as
 * guests aren't known), and its × turns it down
 * @param {YTKNVideo} video
 * @param {number} index
 */
function requestRowHtml(video, index) {
  return `
    <div class="ytkn-kiosk-row ytkn-kiosk-request">
      <button class="ytkn-kiosk-request-add ytkn-kiosk-result" ytkn-result="${index}" ytkn-source="requests" title="${t('addToQueue')}">
        <span class="ytkn-kiosk-thumb">
          <img src="${Utils.videoImage(video.id, 'mqdefault')}" alt="" loading="lazy" />
          ${video.duration ? `<span class="ytkn-kiosk-thumb-badge">${Utils.clockString(video.duration)}</span>` : ''}
        </span>
        <span class="ytkn-kiosk-row-text">
          <span class="ytkn-kiosk-row-title">${Utils.safeText(video.title)}</span>
          <!-- Who asked for it, if YouTube says, then its channel -->
          ${video.requester || video.channel ? `<span class="ytkn-kiosk-row-sub">
            ${video.requester ? requesterHtml(video.requester) : ''}
            ${video.requester && video.channel ? '·' : ''}
            ${video.channel ? `<span class="ytkn-kiosk-row-channel">${Utils.safeText(video.channel)}</span>` : ''}
          </span>` : ''}
        </span>
        <span class="ytkn-kiosk-row-add">${Icon('add')}</span>
      </button>
      <button class="ytkn-kiosk-icon-btn ytkn-kiosk-request-dismiss" ytkn-results-action="dismiss-request" ytkn-id="${Utils.safeText(video.id)}"
        title="${t('requestsDismiss')}" aria-label="${t('requestsDismiss')}">${Icon('close')}</button>
    </div>
  `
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
    if (action === 'edit') await editQueued(index)
    if (action === 'last') {
      const item = (await Queue.load()).items[index]
      if (item) await Queue.updateItem(item.id, { last: !item.last })
    }
    if (action === 'redistribute') await Queue.redistribute()
    if (action === 'end-night') await endNight()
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
    // Ask who's singing it this time: it needn't be the same people
    if (action === 'requeue') {
      const history = await History.load()
      const entry = sortedHistory(history)[index]
      if (entry) addToQueue(entry.item.video)
    }
    if (action === 'open-session' || action === 'close-session') {
      ui.historySession = action === 'open-session' ? Number(button.getAttribute('ytkn-session')) : null
      awardCards.state = null
      await renderList(true)
      list.scrollTop = 0
    }
    if (action === 'award') showAward(awardCards.index + Number(button.getAttribute('ytkn-step')))
    if (action === 'play-awards' && ui.historySession !== null) {
      const [history, state] = await Promise.all([History.load(), State.load()])
      const open = historySessions(history, state).find(session => session.from === ui.historySession)
      if (open) playAwardsOnPlayer({ from: open.from, to: open.to, heading: open.now ? '' : sessionTitle(open) })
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

  if (ui.tab === 'history') return renderHistory(list, force)

  const queue = await Queue.load()
  // Ignore saves that only change the playback position
  const signature = 'queue:' + queue.items.map(item => `${item.id}|${item.name}|${item.speed}|${item.pitch}|${item.lyrics}|${item.request}|${item.last}`).join(',') + `|${playingId()}`
  if (!force && signature === queueSignature) return
  queueSignature = signature

  if (queue.items.length === 0) {
    // Songs sung tonight, and none to come: maybe that's the night
    const [history, state] = await Promise.all([History.load(), State.load()])
    if (queueSignature !== signature) return
    const sung = NightAwards.tonight(history, state).length > 0
    list.innerHTML = `<div class="ytkn-kiosk-empty">
      <strong>${t('queueEmptyTitle')}</strong>
      ${t('queueEmptyText')}
      ${sung ? `<div class="ytkn-kiosk-end-offer">
        <span>${t('kioskEndOffer')}</span>
        <button class="ytkn-kiosk-text-btn" ytkn-list-action="end-night">${Icon('stop')} ${t('kioskEndTitle')}</button>
      </div>` : ''}
    </div>`
    return
  }

  const counts = new Map()
  queue.items.forEach(item => {
    const key = countKey(item)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  })
  const [first, ...upNext] = queue.items

  list.innerHTML = `
    ${queueRow(first, 0, counts, true, upNext.length)}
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

/* History (middle panel tab) */

/**
 * The nights in the history, newest first: runs of songs without a long
 * break, as the Stats have them, with the session going on now apart from
 * any before it the same evening
 * @param {YTKNHistory} history
 * @param {YTKNState} state
 * @returns {YTKNHistorySession[]}
 */
function historySessions(history, state) {
  const current = new Set(NightAwards.tonight(history, state))
  return Stats.sessions(Stats.goes(history), state.sessionStart ?? 0)
    .map(goes => ({ from: goes[0].when, to: goes.at(-1).when, goes, now: current.has(goes.at(-1)) }))
    .reverse()
}

/**
 * @typedef {Object} YTKNHistorySession
 * @property {number} from When its first song was sung
 * @property {number} to When its last song was
 * @property {YTKNHistoryItem[]} goes Its songs, oldest first
 * @property {boolean} now Is it the session going on now
 */

/**
 * @param {YTKNHistorySession} session
 * @returns {string} e.g. "Sat 12 Dec", or "This session"
 */
function sessionTitle(session) {
  if (session.now) return t('statsThisSession')
  return new Date(session.from).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(session.from).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

/**
 * @param {YTKNHistorySession} session
 * @returns {string} e.g. "8:15 pm – 11:40 pm · 14 songs"
 */
function sessionDetail(session) {
  const time = when => new Date(when).toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' })
  const times = session.to - session.from < 60000 ? time(session.from) : `${time(session.from)} – ${time(session.to)}`
  return `${times} · ${tn('songCount', session.goes.length)}`
}

/**
 * The History tab: each night with its songs, newest first, or one night
 * open, with its awards to look through (and to play on the Player again)
 * @param {HTMLElement} list
 * @param {boolean} force
 */
async function renderHistory(list, force) {
  const [history, state] = await Promise.all([History.load(), State.load()])
  const entries = sortedHistory(history)
  const sessions = historySessions(history, state)
  const open = sessions.find(session => session.from === ui.historySession) ?? null
  if (!open) ui.historySession = null
  const signature = 'history:' + JSON.stringify([entries.map(e => e.when), ui.confirmClearHistory, ui.historySession, state.sessionStart, lang])
  if (!force && signature === queueSignature) return
  queueSignature = signature

  if (entries.length === 0) {
    ui.confirmClearHistory = false
    list.innerHTML = `<div class="ytkn-kiosk-empty">${t('historyEmpty')}</div>`
    return
  }

  /** A row for each song, by its place in entries (as the actions find it) */
  const row = i => {
    const entry = entries[i]
    return `
      <div class="ytkn-kiosk-row">
        ${thumb(entry.item.video)}
        <span class="ytkn-kiosk-row-text">
          <span class="ytkn-kiosk-row-title">${Utils.safeText(entry.item.video.title)}</span>
          <span class="ytkn-kiosk-row-sub">${Icon('person')} ${Utils.safeText(Singers.label(entry.item.name))} ${requestIcon(entry.item)} · ${Utils.timeAgoString(entry.when)}</span>
        </span>
        <span class="ytkn-kiosk-row-actions ytkn-kiosk-row-actions-visible">
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="requeue" ytkn-index="${i}" title="${t('historyQueueAgain')}">${Icon('add')}</button>
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="remove-history" ytkn-index="${i}" title="${t('historyRemove')}">${Icon('close')}</button>
        </span>
      </div>`
  }
  const inSession = (session, i) => entries[i].when >= session.from && entries[i].when <= session.to
  const indexes = entries.map((_, i) => i)

  if (open) {
    const scrollTop = list.scrollTop
    list.innerHTML = `
      <div class="ytkn-kiosk-list-header">
        <button class="ytkn-kiosk-text-btn ytkn-kiosk-session-back" ytkn-list-action="close-session">${Icon('chevron')} ${t('historyAllSessions')}</button>
      </div>
      <div class="ytkn-kiosk-session-head">
        <h3 class="ytkn-kiosk-heading">${Utils.safeText(sessionTitle(open))}</h3>
        <span class="ytkn-kiosk-hint">${Utils.safeText(sessionDetail(open))}</span>
      </div>
      <div class="ytkn-kiosk-awards">
        <div class="ytkn-kiosk-awards-card"></div>
        <div class="ytkn-kiosk-awards-bar">
          <button class="ytkn-kiosk-icon-btn ytkn-kiosk-awards-previous" ytkn-list-action="award" ytkn-step="-1" title="${t('historyAwardPrevious')}">${Icon('chevron')}</button>
          <span class="ytkn-kiosk-awards-count" aria-live="polite"></span>
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="award" ytkn-step="1" title="${t('nightAwardsNext')}">${Icon('chevron')}</button>
          <button class="ytkn-kiosk-text-btn ytkn-kiosk-awards-play" ytkn-list-action="play-awards">${Icon('play')} ${t('historyPlayAwards')}</button>
        </div>
      </div>
      <div class="ytkn-kiosk-list-header">
        <h3 class="ytkn-kiosk-heading">${t('historySung')} <span class="ytkn-kiosk-count">${formatNumber(open.goes.length)}</span></h3>
      </div>
      ${indexes.filter(i => inSession(open, i)).map(row).join('')}
    `
    showAward(0)
    updateAwardsButton()
    if (!force) list.scrollTop = scrollTop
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

  const shown = new Set()
  const groups = sessions.map(session => {
    const rows = indexes.filter(i => !shown.has(i) && inSession(session, i))
    rows.forEach(i => shown.add(i))
    if (!rows.length) return ''
    return `
      <button class="ytkn-kiosk-session" ytkn-list-action="open-session" ytkn-session="${session.from}" title="${t('historyOpenSession')}">
        <span class="ytkn-kiosk-session-text">
          <span class="ytkn-kiosk-session-title">${Utils.safeText(sessionTitle(session))}</span>
          <span class="ytkn-kiosk-session-sub">${Utils.safeText(sessionDetail(session))}</span>
        </span>
        <span class="ytkn-kiosk-session-awards">${Icon('trophy')} ${t('historyAwards')}</span>
        ${Icon('chevron')}
      </button>
      ${rows.map(row).join('')}`
  })
  // (any the sessions don't have, at the end)
  const others = indexes.filter(i => !shown.has(i)).map(row).join('')

  list.innerHTML = header + groups.join('') + others
  if (ui.confirmClearHistory) list.querySelector('[ytkn-list-action=cancel-clear-history]')?.focus()
}

/** The open night's award cards, as last shown */
let awardCards = /** @type {{ cards: import('../night-awards.mjs').YTKNAwardCard[], index: number, state: YTKNState | null, heading: string }} */ ({ cards: [], index: 0, state: null, heading: '' })

/**
 * Shows an award card of the night open in the History tab
 * @param {number} index From the first (0); a step past either end goes round
 */
async function showAward(index) {
  const box = Kiosk.element?.querySelector('.ytkn-kiosk-awards')
  if (!box) return
  if (index === 0 || !awardCards.state) {
    const [history, state] = await Promise.all([History.load(), State.load()])
    const open = historySessions(history, state).find(session => session.from === ui.historySession)
    if (!open || !box.isConnected) return
    awardCards = { cards: NightAwards.cards(open.goes), index: 0, state, heading: open.now ? '' : sessionTitle(open) }
  }
  const { cards } = awardCards
  awardCards.index = (index + cards.length) % cards.length
  box.querySelector('.ytkn-kiosk-awards-card').innerHTML = NightAwards.cardHtml(cards[awardCards.index], awardCards.state, awardCards.heading)
  box.querySelector('.ytkn-kiosk-awards-count').textContent = t('historyAwardCount', formatNumber(awardCards.index + 1), formatNumber(cards.length))
}

/** Playing the awards on the Player: not in a song's intro, and not again while waiting for a Player it's opened */
function updateAwardsButton() {
  const button = Kiosk.element?.querySelector('[ytkn-list-action=play-awards]')
  if (!button) return
  const status = PlayerLink.live()
  button.disabled = !!status?.titleCard || awardsWaiting
  button.title = !status ? t('historyPlayAwardsOpen') : status.titleCard ? t('historyPlayAwardsIntro') : t('historyPlayAwardsInfo')
}

/** How long to wait for a Player that's been opened to show a night's awards (ms) */
const PLAYER_READY_WITHIN = 30000
/** Is the Kiosk waiting for a Player to be ready, to show a night's awards on it */
let awardsWaiting = false

/**
 * A night's awards on the Player, opening it first if it isn't open. A
 * Player just opened starts the first song in the queue, if there is one:
 * once that's past its intro (which the awards can't go over), the awards
 * pause it.
 * @param {{ from: number, to: number, heading: string }} night
 */
async function playAwardsOnPlayer(night) {
  if (awardsWaiting) return
  if (!PlayerLink.live()) openPlayer()
  awardsWaiting = true
  updateAwardsButton()
  try {
    const until = Date.now() + PLAYER_READY_WITHIN
    while (Date.now() < until) {
      const status = PlayerLink.live()
      const first = (await Queue.load()).items[0]
      if (status && !status.titleCard && (!first || status.itemId === first.id)) {
        PlayerLink.send('play-awards', night)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  } finally {
    awardsWaiting = false
    updateAwardsButton()
  }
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
  const [history, singers, avatars, state] = await Promise.all([History.load(), Singers.list(), Singers.avatars(), State.load()])
  // New songs, or a new minute for "so far"
  const signature = 'stats:' + JSON.stringify([history.updatedAt, history.items.length, ui.statsScope, avatars, state.sessionStart, Math.floor(Date.now() / 60000)])
  if (!force && signature === queueSignature) return
  queueSignature = signature
  renderedSingers = singers

  const { html, scope } = KioskStats.render({ history, avatars, roster: singers, scope: ui.statsScope, sessionStart: state.sessionStart ?? 0 })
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

  const [singers, queue, history, avatars, state] = await Promise.all([
    Singers.list(), Queue.load(), History.load(), Singers.avatars(), State.load(),
  ])
  if (!force && typing()) return
  if (Singers.missingAvatars(singers, avatars).length) {
    // Its state change renders the list again
    Singers.ensureAvatars()
    return
  }
  const stats = Singers.stats(queue, history, state.sungResets, state.sessionStart)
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
 * Who's singing a song in the queue, and its speed, key and delay, in the
 * same dialog as adding it. The Player follows the changes, even to the
 * song that's playing.
 * @param {number} index
 */
async function editQueued(index) {
  const item = (await Queue.load()).items[index]
  if (!item) return
  AddItemModal(item.video, ({ name, speed, pitch, lyrics }) => {
    Queue.updateItem(item.id, { name, speed, pitch, lyrics })
  }, { item, submitLabel: t('save'), requester: item.request ? item.video.requester : undefined, compact: isDrawer() })
}

/**
 * Whose songs a queued song counts among, for "3 in queue": its singer's.
 * With nobody picked (Somebody), the songs aren't one person's, unless
 * they're requests from the same guest's YouTube profile (by its picture,
 * see withRequesters in requests.mjs).
 * @param {YTKNQueueItem} item
 * @returns {string | null}
 */
function countKey(item) {
  if (item.name.trim()) return `singer:${item.name}`
  const picture = item.request ? item.video.requester?.picture : null
  return picture ? `requester:${pictureKey(picture)}` : null
}

/**
 * @param {YTKNQueueItem} item
 * @param {number} index
 * @param {Map<string, number>} counts
 * @param {boolean} isFirst
 * @param {number=} upNextCount
 */
function queueRow(item, index, counts, isFirst, upNextCount = 0) {
  const key = countKey(item)
  const count = key ? counts.get(key) ?? 1 : 1
  // Only the end of the queue can be the last song of the night
  const isEnd = index === upNextCount
  const last = isEnd && !!item.last
  return `
    <div class="ytkn-kiosk-row ${isFirst ? 'ytkn-kiosk-row-now' : ''}" ${isFirst ? '' : `draggable="true" ytkn-drag-index="${index}"`}>
      ${isFirst ? '' : `<span class="ytkn-kiosk-drag" title="${t('dragToReorder')}">${Icon('drag')}</span>`}
      ${thumb(item.video, isFirst ? '' : formatNumber(index))}
      <span class="ytkn-kiosk-row-text">
        <span class="ytkn-kiosk-row-title">${Utils.safeText(item.video.title)}</span>
        <span class="ytkn-kiosk-row-sub">
          ${Icon('person')}
          <span class="ytkn-kiosk-singer">${Utils.safeText(Singers.label(item.name))}</span>
          ${requestIcon(item)}
          ${last ? `<span class="ytkn-kiosk-last-badge">${Icon('flag')} ${t('queueLastSong')}</span>` : ''}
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
          ${isEnd ? `<button class="ytkn-kiosk-icon-btn ytkn-kiosk-last-btn" ytkn-list-action="last" ytkn-index="${index}" aria-pressed="${last}" title="${last ? t('queueUnmarkLast') : t('queueMarkLast')}">${Icon('flag')}</button>` : ''}
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="edit" ytkn-index="${index}" title="${t('queueEdit')}">${Icon('edit')}</button>
          <button class="ytkn-kiosk-icon-btn" ytkn-list-action="remove" ytkn-index="${index}" title="${isFirst ? t('skip') : t('remove')}">${Icon('close')}</button>
        </span>
      </span>
    </div>
  `
}

/**
 * A phone by the singer when guests asked for the song (see requests.mjs)
 * @param {YTKNQueueItem} item
 */
function requestIcon(item) {
  if (!item.request) return ''
  if (item.video.requester) return requesterHtml(item.video.requester)
  const label = Utils.safeText(t('queueRequest'))
  return `<span class="ytkn-kiosk-request" role="img" aria-label="${label}" title="${label}">${Icon('phone')}</span>`
}

/**
 * The guest who asked for a song (see withRequesters in requests.mjs): their
 * YouTube picture, with their name, once it's known, on hover
 * @param {YTKNRequester} requester
 */
function requesterHtml(requester) {
  const label = Utils.safeText(requester.name ? t('queueRequestBy', requester.name) : t('queueRequest'))
  return `<span class="ytkn-kiosk-requester" role="img" aria-label="${label}" title="${label}">
    <img src="${Utils.safeText(requester.picture)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
  </span>`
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

/**
 * This screen plays the songs itself, with Karaoke Controls in a drawer
 * beside them (see one-screen.mjs). Only while no Player's open, so the
 * songs never play in two places. The page loads again as one screen, so
 * nothing's left over from the preview (which keeps its copy of the song
 * muted).
 */
async function useOneScreen() {
  if (PlayerLink.live()) return
  await State.update({ screens: 'one' })
  // (view-flag.js makes it one screen, from the address, as it loads)
  history.replaceState(history.state, '', `/#${Config.ONE_SCREEN_HASH}`)
  window.location.reload()
}

/** The queue item playing on the Player, if one is open */
function playingId() {
  return PlayerLink.live()?.itemId ?? null
}

/** How long a Player just opened may take to report in, before opening it again reloads it */
const STILL_LOADING_FOR = 10000
/** @type {{ window: Window, at: number } | null} The Player window this Kiosk last opened */
let openedPlayer = null

/**
 * Opens the Player in its own window, ready to drag to the TV or
 * projector. If it's already open, just brings it to the front.
 */
async function openPlayer() {
  // (One screen is the Player)
  if (ViewMode.isOneScreen()) return
  if (PlayerLink.live()) {
    // An empty URL finds the window without reloading it
    window.open('', Config.PLAYER_WINDOW_NAME)?.focus()
    return
  }
  // Opened a moment ago and still loading (it hasn't reported in yet):
  // bring it forward, but opening it again would reload it and start over
  if (openedPlayer && !openedPlayer.window.closed && Date.now() - openedPlayer.at < STILL_LOADING_FOR) {
    openedPlayer.window.focus()
    return
  }
  // Opened on YouTube's home page, not the first song's: the Player then
  // goes to the song itself once it's loaded and ready to hold it for the
  // intro. Opened straight on the song, YouTube starts playing it while
  // the page is still too busy loading for the Player to stop it in time.
  // If the window is still around from before (showing YouTube after
  // leaving karaoke), this reuses it, so bring it to the front
  const opened = window.open(
    `https://www.youtube.com/#${Config.PLAYER_HASH}`,
    Config.PLAYER_WINDOW_NAME,
    'popup,width=1280,height=720',
  )
  opened?.focus()
  openedPlayer = opened ? { window: opened, at: Date.now() } : null
}

function bindPlayer(element) {
  element.querySelector('[ytkn-action=play]').addEventListener('click', async () => {
    if (PlayerLink.live()) togglePlay()
    else openPlayer()
  })
  element.querySelector('[ytkn-action=restart]').addEventListener('click', async () => {
    PlayerLink.send('restart')
    // With the intro on, the song waits for its title card again, which
    // counts as playing (it can be paused)
    expect({ time: 0, paused: false })
  })
  // During a song's intro it skips just that, to the song (as on the Player).
  // On one screen, where anyone walking past could press it, it asks first.
  element.querySelector('[ytkn-action=next]').addEventListener('click', () => {
    if (PlayerLink.live()?.titleCard) PlayerLink.send('skip-intro')
    else if (isDrawer()) OneScreen.skip()
    else Queue.removeItem(0)
  })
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
      if (showTimeLeft) element.querySelector('[ytkn-time=total]').textContent = timeLeftString(duration * (1 - seek.value / 100), PlayerLink.live()?.rate)
    }
    seek.style.setProperty('--ytkn-progress', `${seek.value}%`)
  })
  element.querySelectorAll('[ytkn-action=time-left]').forEach(button => button.addEventListener('click', () => {
    showTimeLeft = !showTimeLeft
    State.update({ timeLeft: showTimeLeft })
    updateLive(true)
  }))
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
  // Mutes (volume 0), and turns it back up to where it was
  element.querySelector('[ytkn-action=mute]').addEventListener('click', async () => {
    const volume = (await State.load()).volume ?? 1
    if (volume > 0) {
      volumeBeforeMute = volume
      State.update({ volume: 0 })
    } else State.update({ volume: volumeBeforeMute })
  })

  element.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    State.update({ [input.getAttribute('ytkn-setting')]: input.checked })
  }))
  element.querySelector('[ytkn-action=requests-code-size]').addEventListener('input', event => {
    State.update({ requestsCodeSize: 2 ** parseFloat(event.target.value) })
  })
  bindIntro(element)

  // With no Player open, pressing anywhere on the preview opens one (or
  // its Use one screen button makes this screen it)
  placeholderElement.addEventListener('click', event => {
    if (event.target.closest('[ytkn-action=one-screen]')) return useOneScreen()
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
 * The intro's choices (its card's theme and its voice are in the settings:
 * see settings-modal.mjs)
 * @param {HTMLElement} element
 */
function bindIntro(element) {
  element.querySelectorAll('[ytkn-intro]').forEach(button => button.addEventListener('click', () => {
    State.update(INTRO_MODES.find(mode => mode.value === button.getAttribute('ytkn-intro')).state)
  }))
}

async function renderSettings() {
  const element = Kiosk.element
  if (!element) return
  const state = await State.load()

  const theme = resolvedTheme(state)
  element.setAttribute('ytkn-theme', theme)
  drawerToggle?.setAttribute('ytkn-theme', theme)
  // (Not in one screen's drawer: it's in the settings there)
  const themeButton = element.querySelector('[ytkn-action=theme]')
  if (themeButton) {
    const dark = theme === 'dark'
    themeButton.innerHTML = dark ? `${Icon('sun')}<span>${t('themeLight')}</span>` : `${Icon('moon')}<span>${t('themeDark')}</span>`
    setTip(themeButton, dark ? t('themeLightTitle') : t('themeDarkTitle'))
  }

  element.querySelectorAll('[ytkn-setting]').forEach(input => {
    input.checked = !!state[input.getAttribute('ytkn-setting')]
  })
  if (showTimeLeft !== !!state.timeLeft) {
    showTimeLeft = !!state.timeLeft
    updateLive(true)
  }
  const intro = introMode(state)
  element.querySelectorAll('[ytkn-intro]').forEach(button => {
    button.setAttribute('aria-checked', String(button.getAttribute('ytkn-intro') === intro))
  })
  // The requests code's only there with song requests on
  element.querySelector('[ytkn-requests-option]').classList.toggle('ytkn-hidden', !state.requests)
  // Its size, under the switch that keeps it on during songs, while that's on
  element.querySelector('[ytkn-requests-size-option]').classList.toggle('ytkn-hidden', !state.requests || !state.requestsCodeOnSong)
  const codeSize = element.querySelector('[ytkn-action=requests-code-size]')
  if (document.activeElement !== codeSize) codeSize.value = String(codeSizeValue(state.requestsCodeSize))
  codeSize.setAttribute('aria-valuetext', formatNumber(2 ** Number(codeSize.value), { style: 'percent', maximumFractionDigits: 0 }))
  const volume = element.querySelector('[ytkn-action=volume]')
  if (document.activeElement !== volume) volume.value = String(state.volume ?? 1)
  const mute = element.querySelector('[ytkn-action=mute]')
  const muted = (state.volume ?? 1) === 0
  if (mute.getAttribute('aria-pressed') !== String(muted)) {
    mute.innerHTML = Icon(muted ? 'muted' : 'volume')
    mute.setAttribute('aria-pressed', String(muted))
    setTip(mute, muted ? t('unmute') : t('mute'))
  }
}

/**
 * Where the requests code's size is on its slider: by doubling, so medium
 * (its usual size) is in the middle, small (half) at one end and large
 * (twice) at the other
 * @param {number=} size
 * @returns {number} -1 to 1
 */
function codeSizeValue(size = 1) {
  return Math.min(1, Math.max(-1, Math.log2(size > 0 ? size : 1)))
}

/**
 * Whether the time after the progress bar is how long's left of the song
 * (state.timeLeft), not how long it is: tapping either time switches
 */
let showTimeLeft = false

/**
 * How long's left of a song, as the time after the progress bar shows it
 * when it shows that: e.g. −2:28, in real time, allowing for the song's speed
 * @param {number} seconds Of the video
 * @param {number=} rate
 */
function timeLeftString(seconds, rate = 1) {
  return `−${Utils.clockString(seconds / (rate || 1))}`
}

/** The volume to turn back up to after muting (until it's known, full) */
let volumeBeforeMute = 1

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
  // (One screen has the song itself, beside the drawer)
  if (!current || isDrawer()) return null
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
  updateAwardsButton()

  const [queue, state] = await Promise.all([Queue.load(), State.load()])
  // The Kiosk may have closed (or been built again) while that loaded, and
  // likewise after each wait below
  if (Kiosk.element !== element) return
  const current = queue.items[0]
  const status = liveStatus()
  const loaded = !!status?.itemId && status.itemId === current?.id
  const ad = !!status?.ad
  if (loaded && !ad) checkRequestsAtEnd(queue, state, status)

  // A muted copy of what's on the Player
  const showingVideo = KioskPreview.sync(
    element.querySelector('.ytkn-kiosk-preview-slot'),
    previewTarget(current, status, loaded, ad),
  )
  placeholderElement.setAttribute('ytkn-theme', element.getAttribute('ytkn-theme'))

  // Messages over (or instead of) the preview
  const placeholder = placeholderElement
  const background = current && !showingVideo
    // mqdefault, not hqdefault: YouTube preloads the watch page's hqdefault, and
    // Chrome won't share a page's preload with an extension (it fetches it
    // again and warns of a "cross-world-for-csp resource mismatch"). Blurred,
    // the smaller one does just as well.
    ? `<img class="ytkn-kiosk-preview-bg" src="${Utils.videoImage(current.video.id, 'mqdefault')}" alt="" />`
    : ''
  let message = ''
  let intro = ''
  let pill = false
  let loading = false
  if (!status) {
    message = `
      <span>${current ? t('previewReady') : t('previewAddSongs')}</span>
      <span class="ytkn-kiosk-start-actions">
        <button class="ytkn-kiosk-start" ytkn-action="start">${Icon('fullscreen')} ${t('openPlayer')}</button>
        <button class="ytkn-kiosk-start ytkn-kiosk-start-quiet" ytkn-action="one-screen" title="${t('oneScreenUseTitle')}">${t('oneScreenUse')}</button>
      </span>`
  } else if (!current) {
    message = `${LogoColourSvg()}<span>${t('previewQueueEmpty')}</span>`
  } else if (status.songError?.itemId === current.id) {
    // YouTube can't play it: the Player's skipping it, or waiting for the host to
    const error = status.songError
    message = `
      <span class="ytkn-kiosk-preview-problem">${Icon('warning')} ${t('playerCantPlay')}</span>
      ${error.reason ? `<small>${Utils.safeText(error.reason)}</small>` : ''}
      <span>${error.waiting ? t('kioskSongsFailing') : t('playerSkippingSong')}</span>`
  } else if (ad) {
    message = `<span>${t('previewAdvert')}</span>`
  } else if (!loaded) {
    message = `<span class="ytkn-kiosk-spinner"></span><span>${t('previewLoading', Utils.safeText(current.video.title))}</span>`
  } else if (status.titleCard) {
    // The title card, as the Player's showing it
    intro = `<div class="ytkn-kiosk-preview-intro"><div class="ytkn-card-box">${titleCardHtml({ ...current, last: Queue.isLastSong(queue, current) }, state)}</div></div>`
  } else if (status.paused) {
    message = `<span>${Icon('pause')} ${t('previewPaused')}</span>`
    pill = true
  } else if (status.buffering) {
    message = `<span class="ytkn-kiosk-spinner" title="${t('previewBuffering')}"></span>`
    loading = true
  } else if (!showingVideo) {
    message = `<span>${t('previewPlaying')}</span>`
  }
  const placeholderHtml = intro || (message || background
    ? `${background}<div class="ytkn-kiosk-preview-message ${pill ? 'ytkn-kiosk-preview-pill' : ''}">${message}</div>`
    : '')
  if (placeholder.getAttribute('ytkn-html') !== placeholderHtml) {
    placeholder.setAttribute('ytkn-html', placeholderHtml)
    placeholder.innerHTML = placeholderHtml
  }
  placeholder.classList.toggle('ytkn-hidden', !placeholderHtml)
  placeholder.classList.toggle('ytkn-kiosk-preview-opens-player', !status)
  placeholder.classList.toggle('ytkn-kiosk-preview-over-video', showingVideo && !pill && !loading)
  placeholder.classList.toggle('ytkn-kiosk-preview-loading', loading)
  placeholder.classList.toggle('ytkn-kiosk-preview-with-pill', !!placeholderHtml && pill)
  // The intro, paused on the Player: its card stands still here too
  placeholder.querySelector('.ytkn-kiosk-preview-intro')?.classList.toggle('ytkn-intro-paused', !!intro && status.paused)

  // Who's up next, as the Player shows it, while the song's on show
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
  // A song the Player skipped because YouTube couldn't play it, for a while after
  const skipped = status?.skipped && !status.songError ? status.skipped : null
  const notice = element.querySelector('.ytkn-kiosk-now-notice')
  const noticeText = skipped ? `${t('songSkipped', skipped.title)}${skipped.reason ? ` (${skipped.reason})` : ''}` : ''
  if (notice.textContent !== noticeText) notice.textContent = noticeText
  notice.classList.toggle('ytkn-hidden', !skipped)

  // Progress
  const seek = element.querySelector('[ytkn-action=seek]')
  const hasVideo = loaded && !!status.duration && !ad
  // No Player: where the song will start when it opens, in grey
  const waitingDuration = !status && current?.video.duration ? current.video.duration : 0
  if (!waitingDuration) waitingSong = null
  else if (waitingSong?.itemId !== current.id) {
    const time = await PlayerLink.loadPosition(current.id)
    if (Kiosk.element !== element) return
    waitingSong = { itemId: current.id, duration: waitingDuration, time: Math.min(time, waitingDuration) }
  }
  seek.disabled = !hasVideo && !waitingSong
  seek.classList.toggle('ytkn-kiosk-seek-waiting', !hasVideo && !!waitingSong)
  if (!seek.hasAttribute('ytkn-seeking')) {
    const [time, duration] = hasVideo ? [status.time, status.duration] : waitingSong ? [waitingSong.time, waitingSong.duration] : [0, 0]
    seek.value = duration ? String(time / duration * 100) : '0'
    element.querySelector('[ytkn-time=current]').textContent = Utils.clockString(time)
    if (showTimeLeft) element.querySelector('[ytkn-time=total]').textContent = timeLeftString(duration - time, hasVideo ? status.rate : current?.speed)
  }
  if (!showTimeLeft) {
    element.querySelector('[ytkn-time=total]').textContent = Utils.clockString(
      hasVideo ? status.duration : (current?.video.duration ?? 0),
    )
  }
  seek.style.setProperty('--ytkn-progress', `${seek.value}%`)

  // Controls
  const playButton = element.querySelector('[ytkn-action=play]')
  // Only when it changes (innerHTML never reads back as Icon() wrote it): a
  // new icon under a press would lose its click
  const playIcon = loaded && !status.paused ? 'pause' : 'play'
  if (playButton.getAttribute('ytkn-icon') !== playIcon) {
    playButton.setAttribute('ytkn-icon', playIcon)
    playButton.innerHTML = Icon(playIcon)
  }
  // (During the intro too: it pauses the intro, see toggleIntro in player.mjs)
  playButton.disabled = !!status && (!loaded || ad)
  setTip(playButton, status ? t('playPause') : t('openPlayerShort'))
  // Tapping the preview plays or pauses, like the play button
  tapElement.classList.toggle('ytkn-hidden', !status || playButton.disabled)
  element.querySelector('[ytkn-action=restart]').disabled = !loaded || ad || status.titleCard
  const nextButton = element.querySelector('[ytkn-action=next]')
  nextButton.disabled = !current
  setTip(nextButton, loaded && status.titleCard ? t('skipIntro') : t('nextSong'))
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
