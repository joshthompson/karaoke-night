export const Config = {
  /**
   * An unpacked build, loaded from the folder (see background.mjs). The
   * Chrome Web Store adds an update_url to the manifest of every build it
   * installs.
   */
  DEV: !('update_url' in chrome.runtime.getManifest()),
  /** The extension's ID on the Chrome Web Store, which an unpacked build turns off (see turnOffStoreCopy in background.mjs) */
  STORE_ID: 'aldjnjfppicbnnoekcadknceoafeaaik',
  /** How often the Kiosk and Player run (ordinary YouTube tabs don't: see youtube.mjs) */
  ON_INTERVAL: 100,
  /**
   * Songs play to the end of their videos now (unless they go quiet first:
   * see songOver in player.mjs). Still read by the Kiosk's time estimates.
   */
  VIDEO_END_BUFFER: 0,
  MIN_SPEED: 0.25,
  MAX_SPEED: 2,
  DEFAULT_DURATION: 240, // Used for time estimates when a video's duration is unknown
  STATE_STORAGE_KEY: 'ytkn-state',
  QUEUE_STORAGE_KEY: 'ytkn-queue',
  HISTORY_STORAGE_KEY: 'ytkn-history',
  LYRICS_STORAGE_KEY: 'ytkn-lyrics',
  PLAYLIST_STORAGE_KEY: 'ytkn-playlist',
  PLAYLIST_INFO_STORAGE_KEY: 'ytkn-playlist-info',
  /** The song requests the host has queued or turned down (see requests.mjs) */
  REQUESTS_STORAGE_KEY: 'ytkn-requests',
  /** The names of the guests asking for songs, by their pictures (see withRequesters in requests.mjs) */
  REQUESTERS_STORAGE_KEY: 'ytkn-requesters',
  PLAYER_HASH: 'ytkn-play',
  KIOSK_HASH: 'ytkn-kiosk',
  KIOSK_STORAGE_KEY: 'ytkn-kiosk',
  PLAYER_TAB_STORAGE_KEY: 'ytkn-player',
  /** One screen: the Player, with Karaoke Controls in a drawer beside the song (see one-screen.mjs) */
  ONE_SCREEN_HASH: 'ytkn-one',
  ONE_SCREEN_STORAGE_KEY: 'ytkn-one',
  PLAYER_STATUS_STORAGE_KEY: 'ytkn-player-status',
  PLAYER_COMMAND_STORAGE_KEY: 'ytkn-player-command',
  PLAYER_POSITION_STORAGE_KEY: 'ytkn-player-position',
  PLAYER_WINDOW_NAME: 'ytkn-player',
  KIOSK_PING_STORAGE_KEY: 'ytkn-kiosk-ping',
  SINGER_LIST_SPLIT: ' + ',
}
