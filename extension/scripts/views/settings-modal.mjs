import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { Theme } from '../theme.mjs'
import { t } from '../i18n.mjs'
import { InfoButton } from '../info-tip.mjs'
import { NightPlaylist } from '../night-playlist.mjs'
import { Playlists } from '../playlists.mjs'

/**
 * The Kiosk's settings, behind the rail's Settings button. Each switch
 * saves as it's flipped. Experiments (new things still being tried out) go
 * in a section of their own at the bottom. A setting with a parent is a sub
 * option of it, under it, and only shows while the parent's on.
 *
 * @param {() => void=} onPlaylistsChange Called when the default playlists are restored
 */
const SETTINGS = [
  { key: 'rememberOffsets', label: 'settingRememberOffset', info: 'settingRememberOffsetInfo' },
  { key: 'skipQuietEnds', label: 'settingSkipQuietEnds', info: 'settingSkipQuietEndsInfo' },
  // Made on the user's YouTube account, so only when they're signed in
  { key: 'autoPlaylist', label: 'settingAutoPlaylist', info: 'settingAutoPlaylistInfo', needsSignIn: true },
  { key: 'stageAnimals', label: 'settingStageAnimals', info: 'settingStageAnimalsInfo', experiment: true },
  // Its playlist's made on the user's YouTube account (see requests.mjs)
  { key: 'requests', label: 'settingRequests', info: 'settingRequestsInfo', needsSignIn: true, experiment: true },
  { key: 'requestsAutoAccept', label: 'settingRequestsAutoAccept', info: 'settingRequestsAutoAcceptInfo', needsSignIn: true, experiment: true, parent: 'requests' },
]

export async function SettingsModal(onPlaylistsChange) {
  const [state, signedIn] = await Promise.all([State.load(), NightPlaylist.signedIn()])
  /** @param {{ needsSignIn?: boolean }} setting */
  const unavailable = setting => !!setting.needsSignIn && !signedIn
  /** @param {typeof SETTINGS[number]} setting */
  const switchRow = setting => `
    <label class="ytkn-settings-row ${unavailable(setting) ? 'ytkn-settings-unavailable' : ''} ${setting.parent ? 'ytkn-settings-suboption' : ''}"
      ${setting.parent ? `ytkn-parent="${setting.parent}" ${state[setting.parent] && !unavailable(setting) ? '' : 'hidden'}` : ''}>
      <span class="ytkn-settings-text">
        <span class="ytkn-settings-name">
          <span>${t(setting.label)}</span>
          ${InfoButton(t(setting.info), { inline: true })}
        </span>
        ${unavailable(setting) && !setting.parent ? `<span class="ytkn-settings-note">${t('settingNeedsSignIn')}</span>` : ''}
      </span>
      <input type="checkbox" class="ytkn-kiosk-switch" ytkn-setting="${setting.key}"
        ${state[setting.key] && !unavailable(setting) ? 'checked' : ''} ${unavailable(setting) ? 'disabled' : ''} />
    </label>
  `
  const experiments = SETTINGS.filter(setting => setting.experiment)
  const modal = Modal(`
    <form class="ytkn-add ytkn-settings">
      <h2 class="ytkn-confirm-title">${t('kioskSettings')}</h2>
      ${SETTINGS.filter(setting => !setting.experiment).map(switchRow).join('')}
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

  modal.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    const key = input.getAttribute('ytkn-setting')
    State.update({ [key]: input.checked })
    modal.querySelectorAll(`[ytkn-parent="${key}"]`).forEach(row => row.hidden = !input.checked)
  }))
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
    modal.remove()
  })
  modal.querySelector('[type=submit]').focus()
  return modal
}
