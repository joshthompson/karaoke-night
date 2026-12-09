import { Config } from './config.mjs'
import { State } from './state.mjs'
import { translatePage } from './i18n.mjs'

/**
 * The setup guide (setup.html). Its button starts a session and opens the
 * Kiosk in this tab.
 */
translatePage()

document.querySelector('[ytkn-action=start]')?.addEventListener('click', async () => {
  await State.update({ on: true })
  window.location.href = `https://www.youtube.com/#${Config.KIOSK_HASH}`
})
