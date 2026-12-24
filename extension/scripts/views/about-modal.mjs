import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { Theme } from '../theme.mjs'
import { t } from '../i18n.mjs'
import { Icon } from '../svg.mjs'

const WEBSITE = 'https://joshthompson.github.io/karaoke-night/'
const COFFEE = 'https://buymeacoffee.com/joshandalisa'
const REVIEWS = 'https://chromewebstore.google.com/detail/karaoke-night-for-youtube/aldjnjfppicbnnoekcadknceoafeaaik/reviews'

/**
 * About, from the Kiosk's side rail: what the popup's About says (see
 * popup.html), in the Kiosk's light or dark. Each link opens a tab of its own.
 * @returns {Promise<HTMLDialogElement>}
 */
export async function AboutModal() {
  const state = await State.load()
  const modal = Modal(`
    <form class="ytkn-add ytkn-about">
      <h2 class="ytkn-confirm-title">${t('extName')}</h2>
      <p>${t('popupAboutText')}</p>
      <p><a href="${WEBSITE}" target="_blank" rel="noopener">${t('popupWebsite')}</a></p>
      <section class="ytkn-about-ask">
        <p>${t('popupCoffee')}</p>
        <a class="ytkn-add-btn" href="${COFFEE}" target="_blank" rel="noopener">${Icon('coffee')}${t('popupCoffeeButton')}${Icon('open')}</a>
      </section>
      <section class="ytkn-about-ask">
        <p>${t('aboutFeedback')}</p>
        <a class="ytkn-add-btn ytkn-add-btn-primary" href="${REVIEWS}" target="_blank" rel="noopener">${Icon('star')}${t('aboutReview')}${Icon('open')}</a>
      </section>
      <footer class="ytkn-add-actions">
        <span class="ytkn-add-spacer"></span>
        <button type="submit" class="ytkn-add-btn">${t('done')}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modal.classList.add('ytkn-themed', 'ytkn-about-modal')
  modal.setAttribute('ytkn-theme', Theme.resolve(state))
  // (YouTube's content security policy blocks inline handlers like onsubmit)
  modal.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    modal.remove()
  })
  const done = /** @type {HTMLButtonElement} */ (modal.querySelector('[type=submit]'))
  done.focus()
  return modal
}
