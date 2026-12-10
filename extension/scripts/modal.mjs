import { Utils } from './utils.mjs'
import { localize, t } from './i18n.mjs'
import { bindTips } from './info-tip.mjs'

/**
 * @param {string} html
 * @param {string=} className
 * @returns {HTMLDialogElement}
 */
export function Modal(html, className = undefined) {
  const modalElement = Utils.stringToDOM(`<dialog class="ytkn-modal">${html}</dialog>`)
  if (className) modalElement.classList.add(className)
  modalElement.addEventListener('click', event => {
    if (event.target === modalElement) {
      modalElement.closeModal()
    }
  })
  document.body.appendChild(localize(modalElement))
  bindTips(modalElement)
  modalElement.showModal()
  modalElement.closeModal = () => {
    modalElement.dispatchEvent(new Event('ytkn-modal-close'))
    modalElement.remove()
  }
  return modalElement
}

/**
 * @param {string} text
 */
export function Alert(text) {
  const modal = Modal(`<div>${text}</div><button class="ytkn-btn" ytkn-action="close">${t('okay')}</button>`, 'ytkn-modal-alert')
  modal.querySelector('[ytkn-action=close]').addEventListener('click', () => modal.remove())
}

/**
 * Asks before doing something that can't be undone, in the Kiosk's look
 * @param {{ title: string, text: string, confirm: string, cancel?: string, theme: string }} options
 *   cancel: the other button (Cancel, unless it says something else); theme:
 *   the Kiosk's, 'light' or 'dark'
 * @returns {Promise<boolean>} Whether it was confirmed (not if it was closed)
 */
export function Confirm({ title, text, confirm, cancel = t('cancel'), theme }) {
  return new Promise(resolve => {
    const modal = Modal(`
      <form class="ytkn-add ytkn-confirm">
        <h2 class="ytkn-confirm-title">${Utils.safeText(title)}</h2>
        <p class="ytkn-confirm-text">${Utils.safeText(text)}</p>
        <footer class="ytkn-add-actions">
          <span class="ytkn-add-spacer"></span>
          <button type="button" class="ytkn-add-btn" ytkn-action="cancel">${Utils.safeText(cancel)}</button>
          <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${Utils.safeText(confirm)}</button>
        </footer>
      </form>
    `, 'ytkn-add-modal')
    modal.classList.add('ytkn-themed', 'ytkn-confirm-modal')
    modal.setAttribute('ytkn-theme', theme)
    let answered = false
    const answer = yes => {
      if (answered) return
      answered = true
      resolve(yes)
      modal.remove()
    }
    modal.querySelector('form').addEventListener('submit', event => {
      event.preventDefault()
      answer(true)
    })
    modal.querySelector('[ytkn-action=cancel]').addEventListener('click', () => answer(false))
    modal.addEventListener('ytkn-modal-close', () => answer(false)) // Clicked outside
    modal.addEventListener('cancel', event => { // Escape
      event.preventDefault()
      answer(false)
    })
    modal.querySelector('[type=submit]').focus()
  })
}
