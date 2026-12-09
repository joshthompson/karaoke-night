import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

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
  document.body.appendChild(modalElement)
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
