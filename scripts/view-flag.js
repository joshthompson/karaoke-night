/**
 * Runs at document_start, before YouTube can rewrite the URL, and remembers
 * which karaoke view this tab was opened as. Must match Config.KIOSK_HASH,
 * Config.PLAYER_HASH and the Config.*_STORAGE_KEY values used by ViewMode.
 *
 * - #ytkn-kiosk (from the extension menu): the karaoke Kiosk
 * - #ytkn-play (from the Kiosk): the Player
 */
if (window.location.hash === '#ytkn-kiosk') {
  sessionStorage.setItem('ytkn-kiosk', '1')
  sessionStorage.removeItem('ytkn-player')
  history.replaceState(history.state, '', window.location.pathname + window.location.search)
} else if (window.location.hash === '#ytkn-play') {
  // A window opened from the Kiosk starts with a copy of the Kiosk's
  // sessionStorage, so the hash wins
  sessionStorage.setItem('ytkn-player', '1')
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
