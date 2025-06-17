import { Config } from '../config.mjs'
import { Modal } from '../modal.mjs'
import { State } from '../state.mjs'

/**
 * @param {YTKNVideo} video 
 * @param {YTKNQueueItemCallback=} success
 * @returns {Promise<HTMLDialogElement>}
 */
export async function AddItemModal(video, success) {
  const state = await State.load()
  const existingSingers = state.singers ?? []
  const modalElement = Modal(`
    <img src="${video.image}" title="${video.title}" alt="${video.title}" />
    <h2 class="ytkn-modal-title">${video.title}</h2>
    <form onsubmit="return false" class="ytkn-modal-content">
      <div class="ytkn-field">
        <label>Singer(s)</label>
        <input name="singer" autocomplete="off" />
        <div class="ytkn-singer-list">
          ${existingSingers.map(singer => `
            <label class="ytkn-btn ytkn-btn-small" ytkn-action="add-singer" ytkn-action-value="${singer}">+ ${singer}</label>
          `).join(' ')}
        </div>
      </div>
      <div class="ytkn-field">
        <label>Playback speed (<output id="ytkn-speed-output">1.00</output>x)</label>
        <input type="range" name="speed" value="1" min="0.25" max="2" step="0.05" />
      </div>
      <div class="ytkn-modal-actions">
        <button class="ytkn-btn" ytkn-action="dismiss">Cancel</button>
        <a href="${video.url}" class="ytkn-btn">►</a>
        <button class="ytkn-btn ytkn-btn-primary" ytkn-action="submit">Add to queue</button>
      </div>
    </form>
  `)
  
  const singerInputElement = modalElement.querySelector('[name="singer"]')
  modalElement.querySelectorAll('[ytkn-action="add-singer"]').forEach(element => {
    element.addEventListener('click', () => {
      const singer = element.getAttribute('ytkn-action-value')
      if (singerInputElement.value === '') {
        singerInputElement.value = singer
      } else {
        singerInputElement.value = `${singerInputElement.value.trim()}${Config.SINGER_LIST_SPLIT}${singer}`
      }
      singerInputElement.dispatchEvent(new Event('input'))
    })
  })

  singerInputElement.addEventListener('input', () => {
    const value = singerInputElement.value
    modalElement.querySelectorAll('[ytkn-action="add-singer"]').forEach(element => {
      const singer = element.getAttribute('ytkn-action-value')
      console.log({ value, singer })
      if (value.toLowerCase().trim().includes(singer.toLowerCase().trim())) {
        element.classList.add('ytkn-hidden')
      } else {
        element.classList.remove('ytkn-hidden')
      }
    })
  })

  modalElement.querySelector('[name=speed]').addEventListener('input', event => {
    modalElement.querySelector('#ytkn-speed-output').innerHTML = parseFloat(event.target.value).toFixed(2)
  })

  const submit = () => {
    const { singer, speed } = Object.fromEntries(new FormData(modalElement.querySelector('form')))
    success?.({ name: singer, speed: parseFloat(speed), video, active: false })
    modalElement.remove()
  }

  modalElement.querySelector('input').addEventListener('keydown', event => event.key === 'Enter' && submit())
  modalElement.querySelector('[ytkn-action=submit]').addEventListener('click', () => submit())
  modalElement.querySelector('[ytkn-action=dismiss]').addEventListener('click', () => modalElement.remove())
  return modalElement
}
