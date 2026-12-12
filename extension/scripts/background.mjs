/**
 * The extension's background service worker. It does what a YouTube tab
 * can't do for itself:
 *
 * 1. Speaks the intro title card's announcements, with chrome.tts. A page's
 *    own speechSynthesis is blocked in a window nobody has clicked in yet,
 *    and the Player window opens fresh from the Kiosk, so the first song
 *    would be silent. chrome.tts has no such rule. See voice.mjs.
 * 2. Opens Karaoke Controls (the Kiosk) for the popup and the header button:
 *    switching to it if it's open in a tab already, turning the tab that
 *    asked into it if that's just YouTube's home page, or else opening it
 *    in a new tab.
 * 3. Opens the setup guide, an extension page, for the Kiosk's Help button,
 *    and closes the Player's window for its close button.
 * 4. Fetches the fixes for YouTube's changes from the website (see
 *    remote-config.mjs): when it starts (with the browser, or when a page
 *    asks it something), if they're a day old, and when the Kiosk opens, if
 *    they're an hour old.
 * 5. Puts "DEV" on the toolbar icon in an unpacked build (see Config.DEV),
 *    so it can't be mistaken for the one from the Chrome Web Store.
 *
 * Messages:
 * - { type: 'ytkn-speak', text, voiceName?, lang?, volume? } answers with how it
 *   ended ('end', 'interrupted', 'cancelled' or 'error') once it's said
 * - { type: 'ytkn-stop-speaking' } stops anything being said
 * - { type: 'ytkn-voices' } answers with the voices: { name, lang, remote }[]
 * - { type: 'ytkn-open-kiosk', tabId? } opens the Kiosk (see openKiosk),
 *   answering 'switched', 'here' or 'opened'
 * - { type: 'ytkn-kiosk-here' } from an open Kiosk, when asked where it is
 * - { type: 'ytkn-open-setup' } opens the setup guide in a new tab, next to
 *   the one asking (the Kiosk's Help button)
 * - { type: 'ytkn-close-tab' } closes the tab asking (the Player's close
 *   button), and with it its window if it's the only tab
 * - { type: 'ytkn-check-fixes' } fetches the fixes for YouTube's changes
 *   again, if they're an hour old (the Kiosk, as it opens)
 */
import { Config } from './config.mjs'
import { KIOSK_REFRESH_EVERY, RemoteConfig } from './remote-config.mjs'

const KIOSK_URL = `https://www.youtube.com/#${Config.KIOSK_HASH}`

RemoteConfig.refresh().catch(error => console.debug('YTKN RemoteConfig', error))

if (Config.DEV) {
  // The badge is forgotten when the browser closes. Listening for onStartup
  // wakes this worker with the browser, which puts it back.
  chrome.action.setBadgeText({ text: 'DEV' })
  chrome.action.setBadgeBackgroundColor({ color: '#e8590c' })
  chrome.action.setBadgeTextColor({ color: '#ffffff' })
  chrome.runtime.onStartup.addListener(() => {})
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message?.type) {
    case 'ytkn-speak':
      speak(message).then(sendResponse)
      return true // Answering later, once it's said
    case 'ytkn-stop-speaking':
      chrome.tts.stop()
      sendResponse(true)
      return
    case 'ytkn-voices':
      chrome.tts.getVoices(voices => sendResponse(voices
        .filter(voice => voice.voiceName)
        .map(voice => ({ name: voice.voiceName, lang: voice.lang ?? '', remote: !!voice.remote }))))
      return true
    case 'ytkn-open-kiosk':
      openKiosk(message.tabId ?? sender.tab?.id).then(sendResponse)
      return true
    case 'ytkn-kiosk-here':
      if (sender.tab) kioskFound?.(sender.tab)
      return
    case 'ytkn-close-tab':
      if (sender.tab?.id === undefined) return
      chrome.tabs.remove(sender.tab.id).then(() => sendResponse(true), () => sendResponse(false))
      return true
    case 'ytkn-check-fixes':
      RemoteConfig.refresh({ olderThan: KIOSK_REFRESH_EVERY }).then(() => sendResponse(true), () => sendResponse(false))
      return true
    case 'ytkn-open-setup':
      chrome.tabs.create({
        url: chrome.runtime.getURL('setup.html'),
        ...(sender.tab && { index: sender.tab.index + 1, windowId: sender.tab.windowId }),
      }).then(() => sendResponse(true))
      return true
  }
})

/* Speaking */

/**
 * @param {{ text: string, voiceName?: string, lang?: string, volume?: number }} message
 * @returns {Promise<string>} How it ended
 */
function speak({ text, voiceName, lang, volume }) {
  return new Promise(resolve => {
    chrome.tts.speak(text, {
      voiceName: voiceName || undefined,
      // Without a voice, one for the language
      lang: voiceName ? undefined : lang,
      volume: Math.min(Math.max(volume ?? 1, 0), 1),
      // After anything already being said
      enqueue: true,
      onEvent: event => {
        if (['end', 'interrupted', 'cancelled', 'error'].includes(event.type)) resolve(event.type)
      },
    }, () => {
      if (chrome.runtime.lastError) resolve('error')
    })
  })
}

/* Opening the Kiosk */

/**
 * @param {number=} fromTabId The tab it was asked for from: the YouTube tab
 * whose header button was pressed, or the tab in front for the popup
 * @returns {Promise<'switched' | 'here' | 'opened'>}
 */
async function openKiosk(fromTabId) {
  const kiosk = await findKiosk()
  if (kiosk?.id !== undefined) {
    await chrome.tabs.update(kiosk.id, { active: true })
    await chrome.windows.update(kiosk.windowId, { focused: true })
    return 'switched'
  }

  // A tab that's just showing YouTube's home page turns into the Kiosk itself,
  // rather than being left behind doing nothing (see kiosk.mjs)
  const from = fromTabId === undefined ? null : await chrome.tabs.get(fromTabId).catch(() => null)
  if (from && await chrome.tabs.sendMessage(from.id, { type: 'ytkn-become-kiosk' }).catch(() => false)) {
    await chrome.tabs.update(from.id, { active: true })
    return 'here'
  }

  await chrome.tabs.create({
    url: KIOSK_URL,
    ...(from && { windowId: from.windowId, index: from.index + 1, openerTabId: from.id }),
  })
  return 'opened'
}

/** @type {((tab: chrome.tabs.Tab) => void) | null} Waiting to hear from an open Kiosk */
let kioskFound = null

/**
 * Asks any open Kiosk where it is. Every YouTube tab sees the question
 * (a change in storage), and a Kiosk answers with 'ytkn-kiosk-here'.
 * @returns {Promise<chrome.tabs.Tab | null>}
 */
function findKiosk() {
  return new Promise(resolve => {
    const done = tab => {
      clearTimeout(timer)
      kioskFound = null
      resolve(tab)
    }
    const timer = setTimeout(() => done(null), 400)
    kioskFound = done
    chrome.storage.local.set({ [Config.KIOSK_PING_STORAGE_KEY]: Date.now() })
  })
}
