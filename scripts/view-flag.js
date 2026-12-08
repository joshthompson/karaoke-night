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
