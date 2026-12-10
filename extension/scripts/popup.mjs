import { State } from './state.mjs'
import { Queue } from './queue.mjs'
import { chosenLanguage, onLanguageChange, setLanguage, t, tn, translatePage } from './i18n.mjs'
import { LANGUAGE_NAMES } from './languages.mjs'
import { Icon } from './svg.mjs'

async function init() {
  translatePage()
  render()
  renderLanguages()
  document.querySelector('.language-icon').innerHTML = Icon('language')
  const languageSelect = document.querySelector('[ytkn-action=language]')
  languageSelect.addEventListener('change', () => setLanguage(languageSelect.value))
  // Everything here again, in the new language
  onLanguageChange(() => {
    translatePage()
    render()
    renderLanguages()
  })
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

/**
 * The language menu, bottom left: Automatic (Chrome's language), then each
 * language in its own name
 */
function renderLanguages() {
  const select = document.querySelector('[ytkn-action=language]')
  const languages = Object.entries(LANGUAGE_NAMES)
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  select.replaceChildren(
    new Option(t('languageAutomatic'), ''),
    ...languages.map(({ code, name }) => Object.assign(new Option(name, code), { lang: code.replace('_', '-') })),
  )
  select.value = chosenLanguage()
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

  actions.querySelector('[ytkn-action=end]')?.addEventListener('click', async () => {
    // Tonight's song requests playlist is deleted the next time a Kiosk
    // can (as Requests.ended, which needs YouTube's pages to do it)
    const now = await State.load()
    const requests = now.requestsPlaylist
      ? { requestsPlaylist: '', requestsLink: '', requestsToDelete: [...new Set([...(now.requestsToDelete ?? []), now.requestsPlaylist])] }
      : {}
    State.update({ on: false, endWithAwards: true, ...requests })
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
