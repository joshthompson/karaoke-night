/**
 * The application state
 * @typedef {Object} YTKNState
 * @property {boolean} on - Is the karaoke mode active or not
 * @property {Array.<string>} singers - List of singers that can be selected
 * @property {boolean} titleCards - Show the intro title card before each song
 * @property {string} cardTheme - How the intro title card looks: 'auto' (Automatic: the season's, or the classic card), or a theme's ID (see CardThemes in card-themes.mjs)
 * @property {boolean} voice - Announce the singer (and now and then the song) out loud on the intro title card, and ask for more songs when the queue runs out
 * @property {string} voiceName - The voice to announce with (see voice.mjs), or '' for the best one available
 * @property {boolean} upNextBanner - Show who's up next on the stage
 * @property {boolean} stageAnimals - The singers' animals on the Player during songs (see stage-animals.mjs)
 * @property {number} volume - Player volume, 0 to 1
 * @property {boolean} timeLeft - The Kiosk shows how long's left of the song after its progress bar, not how long it is
 * @property {'system' | 'light' | 'dark'} theme - The Kiosk's colour scheme
 * @property {Record<string, number>} avatars - Each singer's pixel animal (see pixel-animals.mjs), by lower case name
 * @property {Record<string, number>} sungResets - When each singer's "sung" count was last cleared, by lower case name
 * @property {boolean} rememberOffsets - Keep each video's Delay for the next time it's queued (see LyricsMemory)
 * @property {boolean} skipQuietEnds - End a song that goes silent near the end of its video, rather than play the silence out (see songOver in player.mjs)
 * @property {boolean} autoPlaylist - Add each song queued to a playlist of the night on the user's YouTube account (see night-playlist.mjs)
 * @property {boolean} requests - Guests request songs by adding them to a collaborative YouTube playlist, made for the night on the host's account (see requests.mjs)
 * @property {string} requestsLink - Tonight's requests playlist's invite link, once it's made: the Player's QR code
 * @property {string} requestsPlaylist - Tonight's requests playlist's ID, once it's made
 * @property {YTKNRequestsMaking | null} requestsMaking - Tonight's requests playlist while it's being made, or null
 * @property {boolean} requestsCodeOnSong - With song requests on, their QR code stays on the Player, small in its top corner, while songs play (not just between them)
 * @property {number} requestsCodeSize - How big song requests' QR code is on the Player, against its usual size: 0.5 (small) to 2 (large), 1 for medium
 * @property {boolean} requestsAutoAccept - With song requests on, each song guests request goes straight into the queue, with nobody singing it yet (see acceptRequests in kiosk.mjs)
 * @property {string[]} requestsToDelete - Requests playlists that are done with, still to be deleted from YouTube (see Requests.sync)
 * @property {string[] | null} playlists - The playlists in the search panel, by ID, or null for the defaults (see playlists.mjs)
 * @property {string[]} hiddenPlaylists - Seasonal playlists that have been removed, so they don't come back each year
 * @property {Record<string, number>} playlistsOpened - When each playlist was last opened in the search panel (the most recent first in Playlists)
 * @property {number} sessionStart - When this session started, if the host started one or carried one on (see session.mjs), or 0: songs sung before don't count tonight
 * @property {number} sessionKeptAt - When the host last chose to carry on with the session after a break (see session.mjs), or 0
 * @property {boolean} asleep - The session's had no song for a long while, so the Kiosk and Player have stopped running till someone uses them (see sleep.mjs)
 * @property {number} awakeSince - When the session was last turned on, woken or opened in the Kiosk or Player, or 0
 * @property {boolean} endWithAwards - How the session was last ended: with tonight's awards on the Player, or just ended (see endNight in player.mjs)
 * @property {'two' | 'one'} screens - How karaoke was last started: Karaoke Controls and the Player on two screens, or one screen with Karaoke Controls in a drawer beside the song (see one-screen.mjs). Starting from the popup, or opening Karaoke Controls with none open, does the same again
 * @property {number} drawerWidth - How wide one screen's drawer was made with the handle on its edge (px), or 0 for the usual width (see drawerWidth in one-screen.mjs)
 */

/**
 * Tonight's requests playlist, partway through being made, for the next page
 * to carry on from if this one's left (see makePlaylist in requests.mjs)
 * @typedef {Object} YTKNRequestsMaking
 * @property {number} startedAt - When it was asked for
 * @property {number} step - Which of MAKING_STEPS it's on
 * @property {string=} id - The playlist's ID, once YouTube's made it
 * @property {string=} link - Its invite link, once it's known
 * @property {{ panelId: string, params: string } | null=} panel - Its Collaborate panel, which has the invite link
 * @property {import('./youtube-api.mjs').YTKNConsistency | null=} consistency - So the next page's calls to YouTube can see the playlist (see YouTubeApi.carryOn)
 */

/**
 * The queue and data about it
 * @typedef {Object} YTKNQueue
 * @property {Array.<YTKNQueueItem>} items - List of items in the queue
 * @property {number} updatedAt - When the list was last updated
 */

/**
 * An item from the queue
 * @typedef {Object} YTKNQueueItem
 * @property {string} id - Unique ID for this item
 * @property {string} name - Name of singer, or '' when nobody's been picked (shown as the guest who requested it, or Somebody: see Singers.songLabel)
 * @property {boolean=} last - The host's marked it as the last song of the night: while nothing's queued after it, its intro says so, and the night ends with the awards once it's sung (see Queue.isLastSong)
 * @property {boolean=} request - Came from song requests (see requests.mjs): the host announces it as a request while nobody's been picked to sing it
 * @property {number} speed - Playback speed
 * @property {number=} pitch - Key change in semitones (0 or missing for the original key)
 * @property {number=} lyrics - Seconds to move the lyrics against the music: negative for earlier, positive for later (see lyrics.mjs)
 * @property {YTKNVideo} video - YouTube video data
 * @property {boolean} active - Is the item the current active song
 * @property {number} position - The playback position of the song
 */

/**
 * The history
 * @typedef {Object} YTKNHistory
 * @property {Array.<YTKNHistoryItem>} items - List of items in the queue
 * @property {number} updatedAt - When the list was last updated
 */

/**
 * An item from the queue
 * @typedef {Object} YTKNHistoryItem
 * @property {YTKNQueueItem} item - Original queue item
 * @property {number} when - When the item was sang
 */

/**
 * Something the host remembers about tonight, to say before a song (see host-memory.mjs)
 * @typedef {Object} YTKNFact
 * @property {string} key - Its list of lines, e.g. voiceSongCount
 * @property {number=} count - For $COUNT$
 * @property {string=} other - For $OTHER$: who sang the song earlier, as a queue item's name (e.g. "Sam + Priya")
 */

/**
 * Video data
 * @typedef {Object} YTKNVideo
 * @property {string} id - The YouTube video ID
 * @property {string} title - The title of the video
 * @property {string} url - The YouTube video URL
 * @property {string} image - The YouTube video's image URL
 * @property {number | null} duration - The duration in seconds, if known
 * @property {string=} channel - The channel that uploaded the video
 * @property {number=} views - How many times it had been watched on YouTube when it was found, if YouTube said (see viewCount in youtube-data.mjs)
 * @property {YTKNRequester=} requester - A song request's: who asked for it, as far as YouTube says (see withRequesters in requests.mjs)
 */

/**
 * The guest who asked for a song with song requests
 * @typedef {Object} YTKNRequester
 * @property {string} picture - Their YouTube picture
 * @property {string} name - Their YouTube name, or '' if it isn't known
 */

/**
 * The kind of video the Kiosk's search looks for (its dropdown)
 * @typedef {'karaoke' | 'any' | 'lyrics' | 'instrumental'} YTKNSearchKind
 */

/**
 * @typedef {Object} chrome.storage.StorageArea
 * @property {() => Promise<Object>} get - Get values from storage
 * @property {(value: any) => Promise<void>} set - Set a value to storage
 */

/**
 * The callback for when an item is added
 * @callback YTKNQueueItemCallback
 * @param {YTKNQueueItem} item
 */

/**
 * @callback YTKNQueueListener
 * @param {YTKNQueue} newQueue
 * @param {YTKNQueue} oldQueue
 * @return {void}
 */
