import { Config } from '../config.mjs'
import { Utils } from '../utils.mjs'
import { YouTubeDom } from '../youtube-dom.mjs'
import { RemoteConfig } from '../remote-config.mjs'

/**
 * A muted copy of the song in the Kiosk's preview panel.
 *
 * The real song plays on the Player. For the preview, the Kiosk tab
 * opens the same video on its own page (hidden behind the Kiosk) and pins
 * that page's YouTube player over the preview slot, always muted, following
 * the Player's position, play/pause and speed.
 *
 * (A YouTube embed would be simpler, but YouTube refuses to play embeds inside
 * youtube.com pages: "Error code: 152 - 4".)
 */

/**
 * @typedef {Object} YTKNPreviewTarget
 * @property {string} videoId
 * @property {number} time Seconds
 * @property {boolean} paused
 * @property {number} rate
 */

/** How far the preview can drift before it's corrected */
const MAX_DRIFT = 1.5

export const KioskPreview = {
  /** @type {HTMLElement | null} The pinned ytd-player */
  player: null,
  /** @type {HTMLVideoElement | null} */
  video: null,
  /** @type {{ id: string, at: number } | null} */
  navigating: null,
  lastSeek: 0,
  lastRect: '',

  /**
   * Keeps the preview layer lined up with the slot. Call often (it's cheap).
   * @param {HTMLElement} slot
   */
  position(slot) {
    const rect = slot.getBoundingClientRect()
    // The preview floats above the Kiosk, so cut off any part that's
    // scrolled out of its panel, or it would cover the rest of the Kiosk
    const frame = slot.closest('.ytkn-kiosk-panel')?.getBoundingClientRect() ?? rect
    const clip = [
      frame.top - rect.top,
      rect.right - frame.right,
      rect.bottom - frame.bottom,
      frame.left - rect.left,
    ].map(edge => Math.max(0, Math.round(edge)))
    const size = [rect.width, rect.height].map(Math.round).join(',')
    const key = [rect.top, rect.left].map(Math.round).join(',') + `,${size},${clip.join(',')}`
    if (key === KioskPreview.lastRect) return
    const resized = !KioskPreview.lastRect.includes(`,${size},`)
    KioskPreview.lastRect = key
    const root = document.documentElement
    root.style.setProperty('--ytkn-preview-top', `${Math.round(rect.top)}px`)
    root.style.setProperty('--ytkn-preview-left', `${Math.round(rect.left)}px`)
    root.style.setProperty('--ytkn-preview-width', `${Math.round(rect.width)}px`)
    root.style.setProperty('--ytkn-preview-height', `${Math.round(rect.height)}px`)
    root.style.setProperty('--ytkn-preview-clip', `inset(${clip.map(edge => `${edge}px`).join(' ')} round 12px)`)
    // YouTube sizes its video when the window resizes (not needed for scrolling)
    if (KioskPreview.player && resized) window.dispatchEvent(new Event('resize'))
  },

  /**
   * Moves the preview towards the target. Returns whether the video is showing.
   * @param {HTMLElement} slot
   * @param {YTKNPreviewTarget | null} target
   * @returns {boolean}
   */
  sync(slot, target) {
    KioskPreview.position(slot)
    // (Turned off by the website's file, if it's started doing harm: see remote-config.mjs)
    if (!target || RemoteConfig.isOff('preview')) {
      KioskPreview.release()
      return false
    }

    // Open the song on this tab's page
    const watchId = window.location.pathname === '/watch' ? Utils.urlToID() : null
    if (watchId !== target.videoId) {
      const now = Date.now()
      if (KioskPreview.navigating?.id !== target.videoId || now - KioskPreview.navigating.at > 5000) {
        KioskPreview.navigating = { id: target.videoId, at: now }
        // Still marked as the Kiosk (see markAddress in kiosk.mjs)
        Utils.youtubeNavigate(`/watch?v=${target.videoId}#${Config.KIOSK_HASH}`)
      }
      KioskPreview.release()
      return false
    }

    const player = YouTubeDom.watchPlayer()
    const video = player ? YouTubeDom.mainVideo(player) : null
    const loadedId = YouTubeDom.loadedVideoId()
    if (!player || !video || loadedId !== target.videoId) {
      KioskPreview.release()
      return false
    }

    if (KioskPreview.player !== player) {
      KioskPreview.release()
      KioskPreview.player = player
      player.classList.add('ytkn-preview-player')
      document.documentElement.classList.add('ytkn-kiosk-previewing')
      KioskPreview.lastRect = ''
      KioskPreview.position(slot)
    }
    // For the styles that lift it out of YouTube's layout (see ytkn-kiosk.css)
    Utils.markAncestors(player, 'ytkn-around-preview')
    KioskPreview.video = video
    video.muted = true

    // Let adverts on this page play (muted) so the song can load after them
    if (KioskPreview.isAdShowing()) {
      if (video.paused) video.play().catch(() => {})
      return true
    }

    if (video.playbackRate !== target.rate) video.playbackRate = target.rate
    if (target.paused && !video.paused) video.pause()
    if (!target.paused && video.paused) video.play().catch(() => {})

    if (Math.abs(video.currentTime - target.time) > MAX_DRIFT && Date.now() - KioskPreview.lastSeek > 2000) {
      KioskPreview.lastSeek = Date.now()
      video.currentTime = target.time
    }
    return true
  },

  /** (By YouTube's class or the advert's UI: see YouTubeDom.advertSigns) */
  isAdShowing() {
    const signs = YouTubeDom.advertSigns()
    return signs.byClass || signs.byUi
  },

  /** Puts YouTube's player back where it was */
  release() {
    if (!KioskPreview.player) return
    KioskPreview.player.classList.remove('ytkn-preview-player')
    document.documentElement.classList.remove('ytkn-kiosk-previewing')
    Utils.markAncestors(null, 'ytkn-around-preview')
    KioskPreview.video?.pause()
    KioskPreview.player = null
    KioskPreview.video = null
    window.dispatchEvent(new Event('resize'))
  },
}
