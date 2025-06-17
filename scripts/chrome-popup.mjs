import { State } from './state.mjs'
import { History } from './history.mjs'
import { Queue } from './queue.mjs'

async function init() {
  setupActionButtons()
  State.addChangeListener(() => setupActionButtons())
  Queue.addChangeListener(() => setupActionButtons())

  document.querySelectorAll('[ytkn-show]').forEach(element =>
    element.addEventListener('click', () => {
        document.querySelectorAll('main').forEach(main => main.style.display = 'none')
        document.getElementById(element.getAttribute('ytkn-show')).style.display = 'block'
    })
  )
}

async function setupActionButtons() {
  const state = await State.load()

  const actions = document.getElementById('actions')

  actions.innerHTML = `
    <div>
      ${!state.on ? `<button class="ytkn-btn" ytkn-action="start">Start</button>` : ''}
      ${state.on ? `<button class="ytkn-btn" ytkn-action="open-player">Player</button>` : ''}
      ${state.on ? `<button class="ytkn-btn" ytkn-action="open-search">Search</button>` : ''}
      ${state.on ? `<button class="ytkn-btn" ytkn-action="open-queue">Queue</button>` : ''}
      ${state.on ? `<button class="ytkn-btn" ytkn-action="end">End</button>` : ''}
    </div>
    <div>
      <button class="ytkn-btn" ytkn-action="clear-queue">Clear Queue</button>
      <button class="ytkn-btn" ytkn-action="clear-history">Clear History</button>
    </div>
  `

  actions.querySelector('[ytkn-action="start"]')?.addEventListener('click', async () => {
    await State.update({ on: true })
    window.open('https://www.youtube.com')
  })

  actions.querySelector('[ytkn-action="open-player"]')?.addEventListener('click', async () => {
    window.open(await Queue.playNext(true))
  })

  actions.querySelector('[ytkn-action="open-search"]')?.addEventListener('click', () => {
    window.open('https://www.youtube.com/results?search_query=karaoke+version')
  })

  actions.querySelector('[ytkn-action="open-queue"]')?.addEventListener('click', () => {
    window.open('https://www.youtube.com/_/ytkn/queue')
  })

  actions.querySelector('[ytkn-action="end"]')?.addEventListener('click', () => {
    State.update({ on: false })
  })

  actions.querySelector('[ytkn-action="clear-queue"]')?.addEventListener('click', () => {
    Queue.clear()
  })

  actions.querySelector('[ytkn-action="clear-history"]')?.addEventListener('click', () => {
    History.clear()
  })
}

init()
