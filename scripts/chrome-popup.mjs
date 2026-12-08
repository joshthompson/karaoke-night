import { State } from './state.mjs'
import { Queue } from './queue.mjs'
import { Config } from './config.mjs'
import { Storage } from './storage.mjs'

const KIOSK_URL = `https://www.youtube.com/#${Config.KIOSK_HASH}`

async function init() {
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
    ? `Session running · ${songs === 1 ? '1 song' : `${songs} songs`} queued`
    : 'No karaoke session running'

  const actions = document.getElementById('actions')
  actions.innerHTML = state.on
    ? `
      <button class="ytkn-btn ytkn-btn-primary" ytkn-action="open-kiosk">Open Karaoke Controls</button>
      <button class="ytkn-btn" ytkn-action="end">End session</button>`
    : `
      <button class="ytkn-btn ytkn-btn-primary" ytkn-action="open-kiosk">Start karaoke</button>`

  actions.querySelector('[ytkn-action=open-kiosk]')?.addEventListener('click', () => openKiosk())

  actions.querySelector('[ytkn-action=end]')?.addEventListener('click', () => {
    State.update({ on: false })
  })
}

/**
 * Starts the session and switches to the Kiosk, opening it if it isn't
 * open in any tab yet
 */
async function openKiosk() {
  await State.update({ on: true })
  const tab = await findKioskTab()
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true })
    await chrome.windows.update(tab.windowId, { focused: true })
  } else {
    await chrome.tabs.create({ url: KIOSK_URL })
  }
  window.close()
}

/**
 * Asks any open Kiosk to say where it is (it answers with a message, which
 * tells us its tab)
 * @returns {Promise<chrome.tabs.Tab | null>}
 */
function findKioskTab() {
  return new Promise(resolve => {
    const listener = (message, sender) => {
      if (message?.type !== 'ytkn-kiosk-here' || !sender.tab) return
      done(sender.tab)
    }
    const timer = setTimeout(() => done(null), 400)
    const done = tab => {
      clearTimeout(timer)
      chrome.runtime.onMessage.removeListener(listener)
      resolve(tab)
    }
    chrome.runtime.onMessage.addListener(listener)
    Storage.set({ [Config.KIOSK_PING_STORAGE_KEY]: Date.now() })
  })
}

init()
