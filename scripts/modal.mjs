import { Assets } from './assets.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { State } from './state.mjs'
import { LogoSvg } from './logo.svg.mjs'

export const Modal = {
  /**
   * @param {string} html
   * @param {string=} className
   * @returns {HTMLDialogElement}
   */
  create(html, className = undefined) {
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
  },

  /**
   * @param {string} text
   */
  alert(text) {
    const modal = Modal.create(`<div>${text}</div><button class="ytkn-btn" ytkn-action="close">Okay</button>`, 'ytkn-modal-alert')
    modal.querySelector('[ytkn-action=close]').addEventListener('click', () => modal.remove())
  },

  /**
   * @param {YTKNVideo} video 
   * @param {YTKNQueueItemCallback=} success
   * @returns {Promise<HTMLDialogElement>}
   */
  async createAddItem(video, success) {
    const existingSingers = ['Josh', 'Alisa', 'Jamie', 'Remi', 'Linkor']
    const modalElement = Modal.create(`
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
          singerInputElement.value = `${singerInputElement.value.trim()} + ${singer}`
        }
        element.remove()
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
  },

  /**
   * @param {YTKNVideo} video 
   * @param {YTKNQueueItemCallback=} success
   * @returns {Promise<HTMLDialogElement>}
   */
  async createQueueModal() {
    const modalElement = Modal.create(`
      <h2>Queue</h2>
      <div class="ytkn-queue-list"></div>
      <div class="ytkn-queue-actions">
        <button class="ytkn-btn" ytkn-action="close">Close</button>
        <button class="ytkn-btn" ytkn-action="redistribute" title="Redistributes songs so the same singer doesn't sing so often">
          <img src="${Assets.WAND}" style="width: 16px" />
          Auto reorder
        </button>
      </div>
    `, 'ytkn-queue-modal')

    await Modal.createQueueModalQueue()

    modalElement.querySelector('[ytkn-action=close]').addEventListener('click', () => {
      modalElement.closeModal()
    })

    modalElement.querySelector('[ytkn-action=redistribute]').addEventListener('click', async() => {
      await Queue.redistribute()
      Modal.animateRefreshQueue()
    })

    const queueListener = Queue.addChangeListener(() => Modal.createQueueModalQueue())
    modalElement.addEventListener('ytkn-modal-close', () => Queue.removeChangeListener(queueListener))

    return modalElement
  },

  async animateRefreshQueue() {
    // Log positions of all queue items
    const queuePositionMap = new Map([...document.querySelectorAll('.ytkn-queue-list-item')].map(row => [
      row.getAttribute('ytkn-id'),
      row.querySelector('.ytkn-queue-list-item-position').offsetTop,
    ]))

    // Rerender the queue
    await Modal.createQueueModalQueue()

    // Animate the movements
    document.querySelectorAll('.ytkn-queue-list-item').forEach(rowElement => {
      const id = rowElement.getAttribute('ytkn-id')
      const offset = rowElement.querySelector('.ytkn-queue-list-item-position').offsetTop
      const prevOffset = queuePositionMap.get(id)
      const cells = [...rowElement.children]
      cells.forEach(element => element.animate(
        prevOffset === undefined
          ? [ { opacity: 0 }, { opacity: 1 } ]
          : [ { translate: `0 ${prevOffset - offset}px` }, { translate: '0 0' } ],
        { duration: 300 },
      ))
    })
  },

  async createQueueModalQueue() {
    const queue = await Queue.load()
    const queueElement = document.querySelector('.ytkn-queue-list')

    if (queue.items.length === 0) {
      queueElement.innerHTML = '<div class="ytkn-queue-list-empty">No songs queued</div>'
      return
    }

    let queueN = 1
    const firstMovable = queue.items.findIndex(item => !item.active)
    const lastMoveable = queue.items.length - 1
    queueElement.innerHTML = queue.items.map((item, i) => `
      <div class="ytkn-queue-list-item" draggable="true" ytkn-id="${item.id}">
        <div class="ytkn-queue-list-item-position">${item.active ? `<img src="${Assets.NOW_PLAYING}" />` : queueN++}</div>
        <div class="ytkn-queue-list-item-singer">${Utils.safeText(item.name) || 'Someone'}</div>
        <div class="ytkn-queue-list-item-video">${Utils.safeText(item.video.title)}</div>
        <div class="ytkn-queue-list-item-actions">
          ${!item.active ? `<button class="ytkn-icon-btn ${i === firstMovable ? 'ytkn-disabled' : ''}" ytkn-up="${i}"><img src="${Assets.UP}" /></button>` : ''}
          ${!item.active ? `<button class="ytkn-icon-btn ${i === lastMoveable ? 'ytkn-disabled' : ''}" ytkn-down="${i}"><img src="${Assets.DOWN}" /></button>` : ''}
          <button class="ytkn-icon-btn" ytkn-remove="${i}">×</button>
        </div>
      </div>
    `).join('')


    queueElement.querySelectorAll('[ytkn-remove]').forEach(
      element => element.addEventListener('click', async () => {
        await Queue.removeItem(parseInt(element.getAttribute('ytkn-remove')))
        Modal.createQueueModalQueue()
      },
    ))

    queueElement.querySelectorAll('[ytkn-up], [ytkn-down]').forEach(
      element => element.addEventListener('click', async () => {
        const up = parseInt(element.getAttribute('ytkn-up'))
        const down = parseInt(element.getAttribute('ytkn-down'))
        const id = up || down
        const direction = up ? -1 : 1
        await Queue.moveItem(id, direction)
        Modal.animateRefreshQueue()
      },
    ))
  },

  /**
   * @returns {Promise<HTMLDialogElement>}
   */
  async createStartModal() {
    const modalElement = Modal.create(`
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
  },

  async nothingQueuedModal() {
    if (document.querySelector('.ytkn-nothing-queued-modal')) return
    
    const listener = Queue.addChangeListener((queue) => {
      if (queue.items.length > 0) {
        Queue.play()
        Queue.removeChangeListener(listener)
      }
    })
    Modal.create(`
      <img src="${Assets.CAT}" />
      <div class="ytkn-modal-start">
        <h2>Nothing is queued! 😿</h2>
      </div>
    `, 'ytkn-nothing-queued-modal')
  }
}
