import { State } from './state.mjs'
import { Queue } from './queue.mjs'
import { t, tn, translatePage } from './i18n.mjs'

async function init() {
  translatePage()
  render()
  State.addChangeListener(() => render())
  Queue.addChangeListener(() => render())

  document.querySelectorAll('[ytkn-show]').forEach(element =>
    element.addEventListener('click', () => {
      document.querySelectorAll('main').forEach(main => main.hidden = true)
      document.getElementById(element.getAttribute('ytkn-show')).hidden = false
    }),
  )

  document.querySelector('[ytkn-action=setup]').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') })
    window.close()
  })

}

async function render() {
  const [state, queue] = await Promise.all([State.load(), Queue.load()])
  const songs = queue.items.length

  const status = document.getElementById('status')
  status.classList.toggle('status-on', state.on)
  status.textContent = state.on
    ? tn('popupSessionRunning', songs)
    : t('popupNoSession')

  const actions = document.getElementById('actions')
  actions.innerHTML = state.on
    ? `
      <button class="ytkn-btn ytkn-btn-primary" ytkn-action="open-kiosk">${t('openKaraokeControls')}</button>
      <button class="ytkn-btn" ytkn-action="end">${t('popupEndSession')}</button>`
    : `
      <button class="ytkn-btn ytkn-btn-primary" ytkn-action="open-kiosk">${t('startKaraoke')}</button>`

  actions.querySelector('[ytkn-action=open-kiosk]')?.addEventListener('click', () => openKiosk())

  actions.querySelector('[ytkn-action=end]')?.addEventListener('click', () => {
    State.update({ on: false })
  })
}

/**
 * Starts the session and switches to the Kiosk: the background script finds
 * it, turns the tab in front into it if that's just YouTube's home page, or
 * opens it in a new tab (see openKiosk in background.mjs)
 */
async function openKiosk() {
  await State.update({ on: true })
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  await chrome.runtime.sendMessage({ type: 'ytkn-open-kiosk', tabId: tab?.id })
  window.close()
}

init()
