import { Assets } from '../assets.mjs'
import { Modal } from '../modal.mjs'
import { Queue } from '../queue.mjs'
import { Utils } from '../utils.mjs'

/**
 * @param {YTKNVideo} video 
 * @param {YTKNQueueItemCallback=} success
 * @returns {Promise<HTMLDialogElement>}
 */
export async function QueueModal() {
  const modalElement = Modal(`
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

  await createQueue()

  modalElement.querySelector('[ytkn-action=close]').addEventListener('click', () => {
    modalElement.closeModal()
  })

  modalElement.querySelector('[ytkn-action=redistribute]').addEventListener('click', async() => {
    await Queue.redistribute()
    await animateRefreshQueue()
  })

  const queueListener = Queue.addChangeListener(() => animateRefreshQueue())
  modalElement.addEventListener('ytkn-modal-close', () => Queue.removeChangeListener(queueListener))

  return modalElement
}

async function createQueue() {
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
}

async function animateRefreshQueue() {
  // Log positions of all queue items
  const queuePositionMap = new Map([...document.querySelectorAll('.ytkn-queue-list-item')].map(row => [
    row.getAttribute('ytkn-id'),
    row.querySelector('.ytkn-queue-list-item-position').offsetTop,
  ]))

  // Rerender the queue
  await createQueue()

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
}
