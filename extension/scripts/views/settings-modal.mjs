import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { Theme } from '../theme.mjs'
import { t } from '../i18n.mjs'
import { InfoButton } from '../info-tip.mjs'
import { NightPlaylist } from '../night-playlist.mjs'
import { Playlists } from '../playlists.mjs'
import { Requests } from '../requests.mjs'
import { Utils } from '../utils.mjs'

/**
 * The Kiosk's settings, behind the rail's Settings button. Each switch
 * saves as it's flipped. Experiments (new things still being tried out) go
 * in a section of their own at the bottom.
 *
 * @param {() => void=} onPlaylistsChange Called when the default playlists are restored
 */
const SETTINGS = [
  { key: 'rememberOffsets', label: 'settingRememberOffset', info: 'settingRememberOffsetInfo' },
  { key: 'skipQuietEnds', label: 'settingSkipQuietEnds', info: 'settingSkipQuietEndsInfo' },
  // Made on the user's YouTube account, so only when they're signed in
  { key: 'autoPlaylist', label: 'settingAutoPlaylist', info: 'settingAutoPlaylistInfo', needsSignIn: true },
  // With the playlist to take them in, under it once it's on (see requestsHtml)
  { key: 'requests', label: 'settingRequests', info: 'settingRequestsInfo' },
  { key: 'stageAnimals', label: 'settingStageAnimals', info: 'settingStageAnimalsInfo', experiment: true },
]

/**
 * Song requests' playlist: how to make one guests can add to, and where its
 * invite link goes
 * @param {YTKNState} state
 */
function requestsHtml(state) {
  return `
    <div class="ytkn-settings-requests" ${state.requests ? '' : 'hidden'}>
      <p class="ytkn-settings-note">${t('settingRequestsHow')}</p>
      <input class="ytkn-add-input" name="requestsLink" type="text" inputmode="url" value="${Utils.safeText(state.requestsLink ?? '')}"
        placeholder="${t('settingRequestsLink')}" aria-label="${t('settingRequestsLink')}" autocomplete="off" spellcheck="false" />
      <p class="ytkn-settings-note ytkn-settings-problem" role="alert" hidden>${t('settingRequestsBadLink')}</p>
    </div>
  `
}

export async function SettingsModal(onPlaylistsChange) {
  const [state, signedIn] = await Promise.all([State.load(), NightPlaylist.signedIn()])
  /** @param {{ needsSignIn?: boolean }} setting */
  const unavailable = setting => !!setting.needsSignIn && !signedIn
  /** @param {typeof SETTINGS[number]} setting */
  const switchRow = setting => `
    <label class="ytkn-settings-row ${unavailable(setting) ? 'ytkn-settings-unavailable' : ''}">
      <span class="ytkn-settings-text">
        <span class="ytkn-settings-name">
          <span>${t(setting.label)}</span>
          ${InfoButton(t(setting.info), { inline: true })}
        </span>
        ${unavailable(setting) ? `<span class="ytkn-settings-note">${t('settingNeedsSignIn')}</span>` : ''}
      </span>
      <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="${setting.key}"
        ${state[setting.key] && !unavailable(setting) ? 'checked' : ''} ${unavailable(setting) ? 'disabled' : ''} />
    </label>
  `
  const experiments = SETTINGS.filter(setting => setting.experiment)
  const modal = Modal(`
    <form class="ytkn-add ytkn-settings">
      <h2 class="ytkn-confirm-title">${t('kioskSettings')}</h2>
      ${SETTINGS.filter(setting => !setting.experiment).map(setting => `
        ${switchRow(setting)}
        ${setting.key === 'requests' ? requestsHtml(state) : ''}
      `).join('')}
      <div class="ytkn-settings-row">
        <span class="ytkn-settings-text">
          <span class="ytkn-settings-name">
            <span>${t('settingDefaultPlaylists')}</span>
            ${InfoButton(t('settingDefaultPlaylistsInfo'), { inline: true })}
          </span>
        </span>
        <button type="button" class="ytkn-add-btn" ytkn-restore-playlists ${Playlists.removedDefaults(state) ? '' : 'disabled'}>
          ${t('settingRestore')}
        </button>
      </div>
      ${experiments.length ? `<h3 class="ytkn-settings-heading">${t('settingsExperiments')}</h3>${experiments.map(switchRow).join('')}` : ''}
      <footer class="ytkn-add-actions">
        <span class="ytkn-add-spacer"></span>
        <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${t('done')}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modal.classList.add('ytkn-themed')
  modal.setAttribute('ytkn-theme', Theme.resolve(state))

  const requests = /** @type {HTMLElement} */ (modal.querySelector('.ytkn-settings-requests'))
  modal.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    State.update({ [input.getAttribute('ytkn-setting')]: input.checked })
    if (input.getAttribute('ytkn-setting') === 'requests') {
      requests.hidden = !input.checked
      if (input.checked) requests.querySelector('input').focus()
    }
  }))

  // The invite link: kept once it's a playlist's link (or taken away, emptied)
  const link = /** @type {HTMLInputElement} */ (requests.querySelector('input'))
  const problem = /** @type {HTMLElement} */ (requests.querySelector('.ytkn-settings-problem'))
  /** @returns {boolean} Whether what's there is all right */
  const saveLink = () => {
    const text = link.value.trim()
    const parsed = text ? Requests.parseLink(text) : null
    problem.hidden = !text || !!parsed
    link.setAttribute('aria-invalid', String(!problem.hidden))
    if (text && !parsed) return false
    State.update({ requestsLink: parsed?.link ?? '', requestsPlaylist: parsed?.id ?? '' })
    return true
  }
  link.addEventListener('change', saveLink)
  // (Typing's fine: it's only a problem once it's done)
  link.addEventListener('input', () => { if (!problem.hidden && Requests.parseLink(link.value)) saveLink() })
  const restore = /** @type {HTMLButtonElement} */ (modal.querySelector('[ytkn-restore-playlists]'))
  restore.addEventListener('click', async () => {
    restore.disabled = true
    await Playlists.restoreDefaults()
    restore.textContent = t('settingRestored')
    onPlaylistsChange?.()
  })
  // (YouTube's content security policy blocks inline handlers like onsubmit)
  modal.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    if (!requests.hidden && !saveLink()) return link.focus()
    modal.remove()
  })
  modal.querySelector('[type=submit]').focus()
  return modal
}
