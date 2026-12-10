import { localize, onLanguageChange, t } from './i18n.mjs'
import { LogoColourSvg } from './svg.mjs'

/**
 * What a Kiosk or Player tab shows once the extension's been turned off,
 * reloaded or updated under it: Chrome takes the extension's styles away and
 * this content script can't use the extension any more, so the page is
 * written here with its styles inline and its text saved in advance.
 *
 * It reloads itself once the extension's back (turned on again, or reloaded
 * or updated): it can't ask the extension, but it can see whether one of its
 * files will load. The page keeps being the Kiosk or Player it was (see
 * ViewMode, which keeps that in sessionStorage).
 */

/** How often to look for the extension */
const LOOK_EVERY = 1500

/** @type {{ title: string, body: string, reload: string, logo: string }} */
let words = read()
onLanguageChange(() => { words = read() })
/** One of the extension's files a YouTube page may load (manifest.json's web_accessible_resources) */
const probe = chrome.runtime.getURL('scripts/config.mjs')

function read() {
  return { title: t('turnedOffTitle'), body: t('turnedOffBody'), reload: t('turnedOffReload'), logo: LogoColourSvg() }
}

export const TurnedOff = {
  show() {
    if (document.getElementById('ytkn-turned-off')) return
    document.title = words.title

    const dark = !window.matchMedia('(prefers-color-scheme: light)').matches
    const page = document.createElement('div')
    page.id = 'ytkn-turned-off'
    page.setAttribute('role', 'alert')
    page.style.cssText = `
      all: initial; position: fixed; inset: 0; z-index: 2147483647;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
      padding: 24px; box-sizing: border-box; text-align: center;
      background: ${dark ? '#0f0f0f' : '#fff'}; color: ${dark ? '#f1f1f1' : '#0f0f0f'};
      font: 16px/1.5 Roboto, Arial, sans-serif;`
    page.innerHTML = `
      <div style="width: 72px; height: 72px; margin-bottom: 8px;">${words.logo}</div>
      <h1 style="margin: 0; font: 700 28px/1.25 Roboto, Arial, sans-serif;"></h1>
      <p style="max-width: 440px; margin: 0; opacity: 0.7;"></p>
      <button type="button" style="all: unset; margin-top: 8px; padding: 10px 22px; border-radius: 999px; cursor: pointer;
        background: ${dark ? '#f1f1f1' : '#0f0f0f'}; color: ${dark ? '#0f0f0f' : '#fff'}; font: 500 15px Roboto, Arial, sans-serif;"></button>`
    page.querySelector('svg')?.setAttribute('style', 'display: block; width: 100%; height: 100%;')
    page.querySelector('h1').textContent = words.title
    page.querySelector('p').textContent = words.body
    const button = page.querySelector('button')
    button.textContent = words.reload
    button.addEventListener('click', () => location.reload())
    document.documentElement.append(localize(page))
    // Nothing behind it scrolls or plays
    document.documentElement.style.setProperty('overflow', 'hidden', 'important')
    document.querySelectorAll('video').forEach(video => video.pause())
    lookForExtension()
  },
}

/** Reloads the page once the extension's back */
async function lookForExtension() {
  try {
    await fetch(probe, { cache: 'no-store' })
    location.reload()
  } catch {
    setTimeout(lookForExtension, LOOK_EVERY)
  }
}
