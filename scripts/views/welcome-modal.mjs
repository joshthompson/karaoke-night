import { Assets } from '../assets.mjs'
import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'
import { LogoSvg } from '../logo.svg.mjs'

/**
 * @returns {Promise<HTMLDialogElement>}
 */
export async function WelcomeModal() {
  const modalElement = Modal(`
    <img src="${Assets.CAT}" />
    <div class="ytkn-modal-start">
      <h2>Welcome to YouTube Karaoke Night!</h2>
      <div class="ytkn-modal-actions">
        <button class="ytkn-btn" ytkn-action="cancel">Cancel</button>
        <button class="ytkn-btn ytkn-btn-primary" ytkn-action="start">
          ${LogoSvg()}
          Start!
        </button>
      </div>
    </div>
  `, 'ytkn-start-modal')

  modalElement.querySelector('[ytkn-action=start]').addEventListener('click', () => {
    State.update({ on: true })
    modalElement.remove()
  })

  modalElement.querySelector('[ytkn-action=cancel]').addEventListener('click', () => {
    modalElement.remove()
  })
  return modalElement
}
