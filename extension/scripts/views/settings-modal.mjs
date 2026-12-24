import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { Theme } from '../theme.mjs'
import { chosenLanguage, offLanguageChange, onLanguageChange, setLanguage, t } from '../i18n.mjs'
import { LANGUAGE_NAMES } from '../languages.mjs'
import { InfoButton } from '../info-tip.mjs'
import { NightPlaylist } from '../night-playlist.mjs'
import { Playlists } from '../playlists.mjs'
import { Queue } from '../queue.mjs'
import { Icon } from '../svg.mjs'
import { AUTOMATIC, CardThemes } from '../card-themes.mjs'
import { ThemeStore } from '../theme-store.mjs'
import { Utils } from '../utils.mjs'
import { Voice } from '../voice.mjs'

/** The Kiosk's light or dark (see Theme), each with its name's message */
const THEME_CHOICES = [['system', 'themeAutomatic'], ['light', 'themeLight'], ['dark', 'themeDark']]

const SETTINGS = [
  // Its playlist's made on the user's YouTube account (see requests.mjs)
  { key: 'requests', label: 'settingRequests', info: 'settingRequestsInfo', needsSignIn: true, group: 'songs' },
  { key: 'rememberOffsets', label: 'settingRememberOffset', info: 'settingRememberOffsetInfo', group: 'songs' },
  { key: 'skipQuietEnds', label: 'settingSkipQuietEnds', info: 'settingSkipQuietEndsInfo', group: 'songs' },
  // Made on the user's YouTube account, so only when they're signed in
  { key: 'autoPlaylist', label: 'settingAutoPlaylist', info: 'settingAutoPlaylistInfo', needsSignIn: true, group: 'playlists' },
  { key: 'stageAnimals', label: 'settingStageAnimals', info: 'settingStageAnimalsInfo', group: 'fun' },
]

/**
 * A setting's name, with its ⓘ after it, kept with its last word should
 * the name wrap: its last character and the ⓘ don't break apart (so a
 * name without spaces, as in Japanese, still wraps)
 * @param {string} name
 * @param {string} info
 */
function settingName(name, info) {
  const characters = [...new Intl.Segmenter().segment(name)].map(({ segment }) => segment)
  const last = characters.pop() ?? ''
  return `<span class="ytkn-settings-name"><span>${characters.join('')}<span class="ytkn-settings-name-end">${last}${InfoButton(info, { inline: true })}</span></span></span>`
}

/**
 * The Kiosk's settings, behind the rail's Settings button. Each switch
 * saves as it's flipped. The language, first, is the popup's language menu
 * too: picking one opens the settings again in it. Then light or dark (the
 * rail's button too, but one screen's drawer has no room for that). The
 * rest are in groups, each under a heading: songs (guests' requests, and
 * how songs play), playlists, and fun (the animals on stage, and Karaoke
 * Host Mode's title card and voice).
 * Last come experiments, new things still being tried out: a setting in
 * group 'experiments' goes there, and the heading only shows while there's
 * one (there's none just now). (Song requests' Auto accept is a switch in
 * the Kiosk's Requests heading.)
 *
 * @param {() => void=} onPlaylistsChange Called when the default playlists are restored
 */
export async function SettingsModal(onPlaylistsChange) {
  const [state, signedIn] = await Promise.all([State.load(), NightPlaylist.signedIn(), CardThemes.start()])
  /** @param {{ needsSignIn?: boolean }} setting */
  const unavailable = setting => !!setting.needsSignIn && !signedIn
  /** @param {typeof SETTINGS[number]} setting */
  const switchRow = setting => `
    <label class="ytkn-settings-row ${unavailable(setting) ? 'ytkn-settings-unavailable' : ''}">
      <span class="ytkn-settings-text">
        ${settingName(t(setting.label), t(setting.info))}
        ${unavailable(setting) ? `<span class="ytkn-settings-note">${t('settingNeedsSignIn')}</span>` : ''}
      </span>
      <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="${setting.key}"
        ${state[setting.key] && !unavailable(setting) ? 'checked' : ''} ${unavailable(setting) ? 'disabled' : ''} />
    </label>
  `
  /** @param {string} group */
  const switchRows = group => SETTINGS.filter(setting => setting.group === group).map(switchRow).join('')
  /** @param {string} key */
  const heading = key => `<h3 class="ytkn-settings-heading">${t(key)}</h3>`
  const modal = Modal(`
    <form class="ytkn-add ytkn-settings">
      <h2 class="ytkn-confirm-title">${t('kioskSettings')}</h2>
      <!-- Each language in its own name -->
      <div class="ytkn-settings-row">
        <span class="ytkn-settings-name"><span>${t('language')}</span></span>
        <div class="ytkn-kiosk-select ytkn-settings-select">
          <select ytkn-action="language" aria-label="${t('language')}">
            <option value="">${t('languageAutomatic')}</option>
            ${Object.entries(LANGUAGE_NAMES).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) =>
              `<option value="${code}" lang="${code.replace('_', '-')}" ${code === chosenLanguage() ? 'selected' : ''}>${name}</option>`).join('')}
          </select>
          ${Icon('down')}
        </div>
      </div>
      <div class="ytkn-settings-row">
        <span class="ytkn-settings-name"><span id="ytkn-settings-theme">${t('settingTheme')}</span></span>
        <div class="ytkn-kiosk-select ytkn-settings-select">
          <select ytkn-action="theme-choice" aria-labelledby="ytkn-settings-theme">
            ${THEME_CHOICES.map(([value, name]) =>
              `<option value="${value}" ${(state.theme === value || (value === 'system' && !THEME_CHOICES.some(([choice]) => choice === state.theme))) ? 'selected' : ''}>${t(name)}</option>`).join('')}
          </select>
          ${Icon('down')}
        </div>
      </div>
      ${heading('settingsSongs')}
      ${switchRows('songs')}
      ${heading('settingsPlaylists')}
      ${switchRows('playlists')}
      <!-- (Only once some of the default playlists have been removed: there's nothing to restore till then) -->
      ${Playlists.removedDefaults(state) ? `
        <div class="ytkn-settings-row">
          <span class="ytkn-settings-text">
            ${settingName(t('settingDefaultPlaylists'), t('settingDefaultPlaylistsInfo'))}
          </span>
          <button type="button" class="ytkn-add-btn" ytkn-restore-playlists>${t('settingRestore')}</button>
        </div>` : ''}
      ${heading('settingsFun')}
      ${switchRows('fun')}
      <!-- Automatic, the themes that come with it (those with a season only
           in it), and the host's own, which they can add (a .zip) and remove -->
      <div class="ytkn-settings-row">
        ${settingName(t('settingCardTheme'), t('settingCardThemeInfo'))}
        <div class="ytkn-kiosk-select ytkn-settings-select">
          <select ytkn-action="card-theme" aria-label="${t('settingCardTheme')}"></select>
          ${Icon('down')}
        </div>
      </div>
      <div class="ytkn-settings-row ytkn-settings-theme-actions">
        <span class="ytkn-settings-note" ytkn-theme-message role="status"></span>
        <button type="button" class="ytkn-add-btn" ytkn-action="remove-theme" hidden>${t('cardThemeRemove')}</button>
        <button type="button" class="ytkn-add-btn" ytkn-action="add-theme">${t('cardThemeAdd')}</button>
        <a class="ytkn-info ytkn-info-inline" href="${Utils.safeText(themesGuideUrl())}" target="_blank" rel="noopener" title="${t('cardThemeGuide')}">${Icon('info')}</a>
        <input type="file" accept=".zip,application/zip" ytkn-theme-file hidden />
      </div>
      <!-- (Once Chrome's voices are known: none, and it's not there at all; just
           the one, and there's nothing to pick, only Test. See bindVoice) -->
      <div class="ytkn-settings-row ytkn-settings-voice" hidden>
        ${settingName(t('settingVoice'), t('settingVoiceInfo'))}
        <div class="ytkn-kiosk-select ytkn-settings-select">
          <select ytkn-action="voice-name" aria-label="${t('settingVoice')}">
            <option value="">${t('voiceAutomatic')}</option>
          </select>
          ${Icon('down')}
        </div>
        <button type="button" class="ytkn-add-btn" ytkn-action="test-voice" title="${t('voiceTestTitle')}">${t('voiceTest')}</button>
      </div>
      ${SETTINGS.some(setting => setting.group === 'experiments') ? `${heading('settingsExperiments')}${switchRows('experiments')}` : ''}
      <!-- To say thanks: a link out, apart from the settings and from Done -->
      <div class="ytkn-settings-coffee">
        <a class="ytkn-kiosk-text-btn" href="https://buymeacoffee.com/joshandalisa" target="_blank" rel="noopener">${Icon('coffee')}${t('popupCoffeeButton')}${Icon('open')}</a>
      </div>
      <footer class="ytkn-add-actions">
        <span class="ytkn-add-spacer"></span>
        <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${t('done')}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modal.classList.add('ytkn-themed')
  modal.setAttribute('ytkn-theme', Theme.resolve(state))

  modal.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    const key = input.getAttribute('ytkn-setting')
    State.update({ [key]: input.checked })
  }))
  // Once the new language is in use, the settings again in it
  const language = /** @type {HTMLSelectElement} */ (modal.querySelector('[ytkn-action=language]'))
  const reopen = async () => {
    offLanguageChange(reopen)
    if (!modal.isConnected) return
    modal.remove()
    const again = await SettingsModal(onPlaylistsChange)
    again.querySelector('[ytkn-action=language]')?.focus()
  }
  language.addEventListener('change', () => {
    onLanguageChange(reopen)
    setLanguage(language.value)
  })
  // Light or dark: the settings change with it, as Karaoke Controls do
  const themeChoice = /** @type {HTMLSelectElement} */ (modal.querySelector('[ytkn-action=theme-choice]'))
  themeChoice.addEventListener('change', async () => {
    await State.update({ theme: /** @type {YTKNState['theme']} */ (themeChoice.value) })
    modal.setAttribute('ytkn-theme', Theme.resolve(await State.load()))
  })
  bindCardTheme(modal, state.cardTheme)
  bindVoice(modal)
  const restore = /** @type {HTMLButtonElement | null} */ (modal.querySelector('[ytkn-restore-playlists]'))
  restore?.addEventListener('click', async () => {
    restore.disabled = true
    await Playlists.restoreDefaults()
    restore.textContent = t('settingRestored')
    onPlaylistsChange?.()
  })
  // (YouTube's content security policy blocks inline handlers like onsubmit)
  modal.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    modal.remove()
  })
  const done = /** @type {HTMLButtonElement} */ (modal.querySelector('[type=submit]'))
  // (Staying at the top, when the settings are taller than the screen)
  done.focus({ preventScroll: true })
  return modal
}

/**
 * The voice that announces each singer, and Test, which speaks straight
 * away, with or without a Player: the voice comes from Chrome's
 * text-to-speech (see voice.mjs), not from this tab, so it sounds just as
 * it will for real. With no voices, there's no Voice setting; with just
 * the one, nothing to choose, so only Test.
 * @param {HTMLElement} modal
 */
async function bindVoice(modal) {
  const select = /** @type {HTMLSelectElement} */ (modal.querySelector('[ytkn-action=voice-name]'))
  select.addEventListener('change', () => State.update({ voiceName: select.value }))
  modal.querySelector('[ytkn-action=test-voice]').addEventListener('click', async () => {
    const [state, queue] = await Promise.all([State.load(), Queue.load()])
    Voice.stop()
    Voice.say(Voice.announcement(queue.items[0]?.name, queue.items[0]?.video.title), state)
  })

  // Chrome can take a moment to load its voices, so try again for a while
  for (let tries = 0; tries < 10 && select.isConnected; tries++) {
    const voices = await Voice.list()
    if (voices.length) {
      const row = /** @type {HTMLElement} */ (modal.querySelector('.ytkn-settings-voice'))
      const choice = /** @type {HTMLElement} */ (select.parentElement)
      row.hidden = false
      choice.hidden = voices.length === 1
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

/** The website's guide to making a card theme (site/themes.html) */
const themesGuideUrl = () => new URL('themes.html', chrome.runtime.getManifest().homepage_url).href

/**
 * The card theme's dropdown, and adding and removing the host's own themes
 * @param {HTMLElement} modal
 * @param {string} chosen state.cardTheme
 */
function bindCardTheme(modal, chosen) {
  const select = /** @type {HTMLSelectElement} */ (modal.querySelector('[ytkn-action=card-theme]'))
  const message = /** @type {HTMLElement} */ (modal.querySelector('[ytkn-theme-message]'))
  const add = /** @type {HTMLButtonElement} */ (modal.querySelector('[ytkn-action=add-theme]'))
  const remove = /** @type {HTMLButtonElement} */ (modal.querySelector('[ytkn-action=remove-theme]'))
  const file = /** @type {HTMLInputElement} */ (modal.querySelector('[ytkn-theme-file]'))

  const fill = () => {
    const themes = CardThemes.list()
    const option = theme => `<option value="${Utils.safeText(theme.id)}">${Utils.safeText(CardThemes.name(theme))}</option>`
    const own = themes.filter(theme => theme.custom)
    select.innerHTML = `
      <option value="${AUTOMATIC}">${Utils.safeText(t('cardThemeAutomatic', CardThemes.name(CardThemes.resolve(AUTOMATIC))))}</option>
      ${themes.filter(theme => !theme.custom).map(option).join('')}
      ${own.length ? `<optgroup label="${Utils.safeText(t('cardThemeYours'))}">${own.map(option).join('')}</optgroup>` : ''}
    `
    select.value = themes.some(theme => theme.id === chosen) ? chosen : AUTOMATIC
    const custom = themes.find(theme => theme.id === select.value && theme.custom)
    remove.hidden = !custom
    if (custom) remove.title = t('cardThemeRemoveTitle', CardThemes.name(custom))
  }
  fill()

  select.addEventListener('change', () => {
    chosen = select.value
    message.textContent = ''
    fill()
    State.update({ cardTheme: chosen })
  })

  add.addEventListener('click', () => file.click())
  file.addEventListener('change', async () => {
    const zip = file.files?.[0]
    file.value = ''
    if (!zip) return
    add.disabled = true
    message.textContent = ''
    try {
      const theme = await ThemeStore.add(zip)
      await CardThemes.refresh()
      chosen = theme.id
      fill()
      await State.update({ cardTheme: chosen })
      message.textContent = t('cardThemeAdded', CardThemes.name(theme))
    } catch (error) {
      // (Why exactly, for whoever made it)
      console.log('YTKN Card theme: couldn\'t add it.', error?.message ?? error)
      message.textContent = t(error?.code === 'tooBig' ? 'themeErrorTooBig' : error?.code === 'notTheme' ? 'themeErrorNotTheme' : 'themeErrorBroken')
    } finally {
      add.disabled = false
    }
  })

  remove.addEventListener('click', async () => {
    const id = select.value
    const name = CardThemes.name(CardThemes.resolve(id))
    await ThemeStore.remove(id)
    await CardThemes.refresh()
    chosen = AUTOMATIC
    fill()
    await State.update({ cardTheme: AUTOMATIC })
    message.textContent = t('cardThemeRemoved', name)
  })
}
