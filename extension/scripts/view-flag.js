/**
 * Runs at document_start, before YouTube can rewrite the URL, and remembers
 * which karaoke view this tab was opened as. Must match Config.KIOSK_HASH,
 * Config.PLAYER_HASH, Config.ONE_SCREEN_HASH and the Config.*_STORAGE_KEY
 * values used by ViewMode.
 *
 * - #ytkn-kiosk (from the extension menu): the karaoke Kiosk
 * - #ytkn-play (from the Kiosk): the Player. A one screen Player goes to
 *   each song with it too, and stays one screen.
 * - #ytkn-one (from the extension menu): one screen, the Player with
 *   Karaoke Controls in a drawer beside the song (see one-screen.mjs)
 */
if (window.location.hash === '#ytkn-kiosk') {
  sessionStorage.setItem('ytkn-kiosk', '1')
  sessionStorage.removeItem('ytkn-player')
  sessionStorage.removeItem('ytkn-one')
  // The hash stays: the Kiosk keeps it on the address (see markAddress in kiosk.mjs)
} else if (window.location.hash === '#ytkn-play') {
  // A window opened from the Kiosk starts with a copy of the Kiosk's
  // sessionStorage, so the hash wins
  sessionStorage.setItem('ytkn-player', '1')
  sessionStorage.removeItem('ytkn-kiosk')
} else if (window.location.hash === '#ytkn-one') {
  sessionStorage.setItem('ytkn-player', '1')
  sessionStorage.setItem('ytkn-one', '1')
  sessionStorage.removeItem('ytkn-kiosk')
}

// The Player: YouTube starts playing the song as soon as it loads, before the
// Player's own script has loaded to start it properly (and show the intro
// title card first). Hold it paused until then: hold() in player.mjs takes
// over, and plays any advert this paused before it was known to be one.
if (sessionStorage.getItem('ytkn-player') === '1' && sessionStorage.getItem('ytkn-kiosk') !== '1') {
  globalThis.ytknEarlyHold = event => {
    const video = event.target
    if (!(video instanceof HTMLVideoElement)) return
    video.ytknHeld = true
    video.pause()
  }
  document.addEventListener('play', globalThis.ytknEarlyHold, true)
}
