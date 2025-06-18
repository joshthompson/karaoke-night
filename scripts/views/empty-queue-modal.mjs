import { Assets } from '../assets.mjs'
import { Queue } from '../queue.mjs'
import { Modal } from '../modal.mjs'

export async function EmptyQueueModal() {
  if (document.querySelector('.ytkn-nothing-queued-modal')) return
  
  await Queue.load() // Need time for queue to have saved before we listen
  const listener = Queue.addChangeListener((queue) => {
    if (queue.items.length > 0) {
      Queue.play()
      Queue.removeChangeListener(listener)
    }
  })

  Modal(`
    <img src="${Assets.CAT_2}" />
    <div class="ytkn-modal-start">
      <h2>Nothing is queued! 😿</h2>
    </div>
  `, 'ytkn-nothing-queued-modal')
}
