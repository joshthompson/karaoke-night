import { Config } from './config.mjs'
import { State } from './state.mjs'
import { onLanguageChange, translatePage } from './i18n.mjs'

/**
 * The setup guide (setup.html). Its button starts a session and opens the
 * Kiosk in this tab.
 */
translatePage()
// Picked in the popup while this is open
onLanguageChange(translatePage)

document.querySelector('[ytkn-action=start]')?.addEventListener('click', async () => {
  await State.update({ on: true })
  window.location.href = `https://www.youtube.com/#${Config.KIOSK_HASH}`
})
