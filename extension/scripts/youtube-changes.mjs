import { Storage } from './storage.mjs'

/**
 * Signs that YouTube has changed something the extension relies on, noticed
 * by the extension itself while it's used, so Karaoke Controls can tell the
 * host ("YouTube has changed something, so search may not work…") rather
 * than leave them wondering if it's their wifi. See plan/hardening.md.
 *
 * Kinds of sign:
 * - search: a search found nothing, although YouTube's page had its data in it
 * - player: the Player couldn't find YouTube's player on a watch page
 * - menu: a ⋮ menu opened that's none of the kinds the extension knows
 * - songs: a song skipped because it never started, though YouTube didn't
 *   say it had a problem (its own error signs went unnoticed)
 * - advert: the signs of an advert disagreed (see isAdShowing in player.mjs)
 * - fallback: something of YouTube's was only found the second (or later)
 *   way (see youtube-dom.mjs): it works for now
 *
 * They're kept in storage, shared by every tab (the Player's are shown in
 * Karaoke Controls), for KEEP_FOR.
 */

const STORAGE_KEY = 'ytkn-youtube-changes'

/** How long a sign is shown for (ms) */
const KEEP_FOR = 12 * 60 * 60 * 1000

/** The same sign again within this long isn't written again (ms) */
const QUIET_FOR = 10 * 60 * 1000

/**
 * @typedef {'search' | 'player' | 'menu' | 'songs' | 'advert' | 'fallback'} YTKNYouTubeChangeKind
 */

/**
 * @typedef {Object} YTKNYouTubeChange
 * @property {YTKNYouTubeChangeKind} kind
 * @property {string} detail Which thing, for a report (a name from youtube-dom.mjs, say)
 * @property {number} at When it was last seen
 */

/** Which matters most to the host, first */
const ORDER = ['player', 'songs', 'search', 'menu', 'advert', 'fallback']

/** @type {Map<string, number>} When each sign was last written, from this page */
const written = new Map()

export const YouTubeChanges = {
  /**
   * Notes a sign that YouTube has changed something. Cheap to call often:
   * the same sign is only written once in a while.
   * @param {YTKNYouTubeChangeKind} kind
   * @param {string=} detail
   */
  note(kind, detail = '') {
    const key = `${kind}:${detail}`
    const now = Date.now()
    if (now - (written.get(key) ?? 0) < QUIET_FOR) return
    written.set(key, now)
    console.warn('YTKN YouTube has changed something:', kind, detail)
    save(async signs => {
      signs[key] = { kind, detail, at: now }
    })
  },

  /**
   * Recent signs not dismissed, most important first
   * @returns {Promise<YTKNYouTubeChange[]>}
   */
  async recent() {
    const stored = (await Storage.get(STORAGE_KEY))[STORAGE_KEY] ?? {}
    const since = Math.max(Date.now() - KEEP_FOR, stored.dismissedAt ?? 0)
    return Object.values(stored.signs ?? {})
      .filter(sign => sign.at > since)
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.at - a.at)
  },

  /** The host's seen them: hide them, until there's a new one */
  dismiss() {
    return save(async (_signs, stored) => {
      stored.dismissedAt = Date.now()
    })
  },

  /**
   * @param {() => void} listener Called when there's a new sign, or they're dismissed
   * @returns {() => void} Stops listening
   */
  onChange(listener) {
    const onChanged = (changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) listener()
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  },
}

/** One change at a time, so two signs at once don't lose one */
let saving = Promise.resolve()

/**
 * @param {(signs: Record<string, YTKNYouTubeChange>, stored: any) => Promise<void>} change
 */
function save(change) {
  saving = saving.then(async () => {
    const stored = (await Storage.get(STORAGE_KEY))[STORAGE_KEY] ?? {}
    stored.signs ??= {}
    await change(stored.signs, stored)
    // Old ones go
    for (const [key, sign] of Object.entries(stored.signs)) {
      if (Date.now() - sign.at > KEEP_FOR) delete stored.signs[key]
    }
    await Storage.set({ [STORAGE_KEY]: stored })
  }).catch(error => console.debug('YTKN YouTubeChanges', error))
  return saving
}
