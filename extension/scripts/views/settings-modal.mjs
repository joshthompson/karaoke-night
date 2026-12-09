import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { Theme } from '../theme.mjs'
import { t } from '../i18n.mjs'
import { InfoButton } from '../info-tip.mjs'
import { NightPlaylist } from '../night-playlist.mjs'
import { Playlists } from '../playlists.mjs'

/**
 * The Kiosk's settings, behind the rail's Settings button. Experimental:
 * only in dev builds for now (Config.DEV). Each switch saves as it's
 * flipped.
 *
 * @param {() => void=} onPlaylistsChange Called when the default playlists are restored
 */
const SETTINGS = [
  { key: 'rememberOffsets', label: 'settingRememberOffset', info: 'settingRememberOffsetInfo' },
  // Made on the user's YouTube account, so only when they're signed in
  { key: 'autoPlaylist', label: 'settingAutoPlaylist', info: 'settingAutoPlaylistInfo', needsSignIn: true },
]

export async function SettingsModal(onPlaylistsChange) {
  const [state, signedIn] = await Promise.all([State.load(), NightPlaylist.signedIn()])
  /** @param {{ needsSignIn?: boolean }} setting */
  const unavailable = setting => !!setting.needsSignIn && !signedIn
  const modal = Modal(`
    <form class="ytkn-add ytkn-settings">
      <h2 class="ytkn-confirm-title">${t('kioskSettings')} <span class="ytkn-settings-dev">Dev</span></h2>
      ${SETTINGS.map(setting => `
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
      <footer class="ytkn-add-actions">
        <span class="ytkn-add-spacer"></span>
        <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${t('done')}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modal.classList.add('ytkn-themed')
  modal.setAttribute('ytkn-theme', Theme.resolve(state))

  modal.querySelectorAll('[ytkn-setting]').forEach(input => input.addEventListener('change', () => {
    State.update({ [input.getAttribute('ytkn-setting')]: input.checked })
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
