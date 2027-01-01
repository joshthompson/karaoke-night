import { Config } from './config.mjs'
import { formatDate } from './i18n.mjs'
import { Playlists } from './playlists.mjs'
import { State } from './state.mjs'
import { Storage } from './storage.mjs'
import { YouTubeApi } from './youtube-api.mjs'
import { PlaylistCover } from './playlist-cover.mjs'
import { RemoteConfig } from './remote-config.mjs'
import { parseCollaborators, pictureKey } from './youtube-data.mjs'

/**
 * Song requests: guests add songs to a collaborative
 * YouTube playlist from their phones, by scanning the Player's QR code of
 * its invite link, in YouTube's own app. The Kiosk lists what they've
 * added, for the host to queue (picking who's singing) or turn down.
 *
 * The playlist's made for the night on the host's YouTube account, so it's
 * only for hosts signed in to YouTube: "Karaoke Night Requests - 10 Dec
 * 2026", unlisted (YouTube doesn't let guests add to a private one). It's
 * only ever made when the host asks, with the button in the Kiosk's
 * Requests (see make): never on its own, not even after a new session, or
 * when it's gone from YouTube. It's deleted when the night ends, when a new
 * session starts, or when requests are turned off (see ended and sync).
 * Making it takes a few calls to YouTube, one after another. How far it's
 * got is kept in the state (requestsMaking), so if the page is left partway
 * (switching to one screen and back loads it again), the next one carries on.
 * Like the night's playlist (see
 * night-playlist.mjs), this uses YouTube's internal API, as YouTube's own
 * "New playlist" and Collaborate do, so it can break whenever YouTube
 * changes that: the Kiosk then says it couldn't make the playlist.
 *
 * There's no server: the playlist is the inbox. Its page is fetched like
 * any other playlist's (see Playlists.page) when the Kiosk opens, every two
 * minutes while it's open, and from the host's refresh button (see
 * loadRequests in kiosk.mjs), one at a time with the other playlists.
 *
 * A request the host's queued or turned down is taken off the playlist (see
 * answer), with one call to YouTube each time the host answers: queueing
 * several at once (Auto accept, see acceptRequests in kiosk.mjs) takes them
 * all off in one. The answers are kept too, by playlist, so a request
 * doesn't come back if taking it off fails, or YouTube's page of the
 * playlist hasn't caught up yet. They're kept by video, as the playlist's
 * page doesn't say which time a song was added.
 *
 * Who asked for each song: the playlist's page shows the picture of
 * whoever added it, but not their name. The names are in the playlist's
 * Collaborate panel, which is one more call to YouTube (get_panel, as
 * YouTube's own page makes when its people are tapped). It's only made
 * when a song comes from a picture not seen yet tonight, never twice for
 * the same picture, and the names are kept (see withRequesters). The
 * requesterNames switch in the website's file turns it off.
 */

/** The most answers kept for each playlist: the oldest go first */
const MAX_ANSWERED = 500

/**
 * Any video, for asking YouTube for its "New playlist" form (see
 * collaborationParams), which comes with a video to add: the first video on
 * YouTube, "Me at the zoo", as it's not going anywhere. It's not added.
 */
const FORM_VIDEO = 'jNQXAC9IVRw'

/** If the Collaborate panel of a playlist just made isn't found, how long to wait before asking again, once (ms) */
const PANEL_RETRY_AFTER = 2000

/**
 * Making tonight's playlist, step by step, as the Kiosk shows it: YouTube's
 * "New playlist" form, the playlist, its invite link, then its cover (see
 * PlaylistCover). Each names its message.
 */
export const MAKING_STEPS = ['requestsStepForm', 'requestsStepCreate', 'requestsStepInvite', 'requestsStepCover']

/** A playlist left partway this long ago isn't carried on with, but deleted (ms) */
const CARRY_ON_FOR = 10 * 60 * 1000

/** Held by the page that's making the playlist (see makeNow) */
const MAKING_LOCK = 'ytkn-requests-making'

/** At most how long leaving the page waits for YouTube to say which playlist it's made (ms) */
const LEAVE_AFTER = 8000

/** @type {'signedOut' | 'failed' | 'gone' | null} Why there's no playlist, in this tab: it couldn't be made (signed out, or it failed), or the last one's gone from YouTube. null otherwise */
let status = null
/** @type {Promise<void> | null} The playlist being created on YouTube, until which it is has been kept */
let creating = null
/** Is this page about to go: whatever's stopped by that hasn't failed */
let leaving = false
globalThis.addEventListener?.('pagehide', () => { leaving = true })
globalThis.addEventListener?.('pageshow', () => { leaving = false })
/** @type {Set<() => void>} */
const statusListeners = new Set()
/** Made and deleted one at a time, so two at once can't make two playlists */
let syncing = Promise.resolve()

export const Requests = {
  /**
   * Is it turned on, with a playlist to take requests in
   * @param {YTKNState} state
   */
  isOn(state) {
    return !!state.requests && !!state.requestsLink && !!state.requestsPlaylist
  },

  /** @returns {'signedOut' | 'failed' | 'gone' | null} Why there's no playlist, if something went wrong */
  status() {
    return status
  },

  /**
   * @param {YTKNState} state
   * @returns {number | null} Which of MAKING_STEPS tonight's playlist is on, while it's being made
   */
  making(state) {
    const job = state.requestsMaking
    if (!job || !state.on || !state.requests || state.requestsPlaylist) return null
    return Date.now() - job.startedAt < CARRY_ON_FOR ? job.step : null
  },

  /**
   * @param {() => void} listener Hears when status changes
   * @returns {() => void} Stops listening
   */
  onStatus(listener) {
    statusListeners.add(listener)
    return () => statusListeners.delete(listener)
  },

  /**
   * The changes to the state that end tonight's playlist: it's forgotten,
   * and deleted from YouTube the next time a Kiosk can (see sync). So is
   * one that's still being made. For
   * ending the night, and starting a new session. (The popup, which can't
   * import this, does the same when it ends the night.)
   * @param {YTKNState} state
   * @returns {Partial<YTKNState>}
   */
  ended(state) {
    if (!state.requestsPlaylist && !state.requestsMaking) return {}
    const done = [state.requestsPlaylist, state.requestsMaking?.id].filter(Boolean)
    return {
      requestsPlaylist: '',
      requestsLink: '',
      requestsMaking: null,
      requestsToDelete: [...new Set([...(state.requestsToDelete ?? []), ...done])],
    }
  },

  /**
   * Deletes the playlists that are done with, from the Kiosk (on YouTube,
   * as the user signed in): tonight's, if requests have been turned off or
   * the night's over, and any left from before. Never makes one (see make).
   * When something's changed (the Kiosk's opened, requests turned on or
   * off, the night ended), so it's a request or two at most.
   * @returns {Promise<void>}
   */
  sync() {
    syncing = syncing.then(syncNow).catch(error => console.log('YTKN Requests', error))
    return syncing
  },

  /**
   * Makes tonight's playlist, as the host's asked (the button in the
   * Kiosk's Requests), if requests are on and there isn't one
   * @returns {Promise<void>}
   */
  make() {
    syncing = syncing.then(() => makeNow(true)).catch(error => {
      console.log('YTKN Requests', error)
      setStatus('failed')
    })
    return syncing
  },

  /**
   * Carries on making tonight's playlist, if the page that was making it was
   * left partway (or waits for the one that still is). When Karaoke Controls
   * open, on a page that's just loaded, or that's stayed after all (one
   * screen with no song on goes back to two without loading again).
   * @returns {Promise<void>}
   */
  carryOn() {
    leaving = false
    syncing = syncing.then(() => makeNow(false)).catch(error => console.log('YTKN Requests', error))
    return syncing
  },

  /**
   * Before this page is left for another of ours: if YouTube's being asked to
   * make the playlist right now, its answer first (a second or so), as it
   * says which playlist it is. The next page does the rest.
   * @returns {Promise<void>}
   */
  async beforeLeaving() {
    leaving = true
    if (!creating) return
    let timer
    await Promise.race([creating.catch(() => {}), new Promise(resolve => { timer = setTimeout(resolve, LEAVE_AFTER) })])
    clearTimeout(timer)
  },

  /**
   * Tonight's playlist has gone from YouTube (deleted there, say): it's
   * forgotten, and the Kiosk offers to make another. It's deleted too, in
   * case it's only that its page has changed and it's still there.
   * @param {string} playlistId
   */
  async lost(playlistId) {
    const state = await State.load()
    if (state.requestsPlaylist !== playlistId) return
    await State.update(Requests.ended(state))
    setStatus('gone')
    Requests.sync()
  },

  /**
   * The requests waiting for the host: the playlist's songs that haven't been
   * queued or turned down, the newest first (guests add to the end)
   * @param {string} playlistId
   * @returns {Promise<YTKNVideo[] | null>} null if there's no such playlist, or it's private
   */
  async load(playlistId) {
    const [found, answered] = await Promise.all([Playlists.page(playlistId), loadAnswered()])
    if (!found) return null
    const done = new Set(answered[playlistId] ?? [])
    const seen = new Set()
    const waiting = [...found.page.videos].reverse()
      .filter(video => !done.has(video.id) && !seen.has(video.id) && seen.add(video.id))
    return withRequesters(playlistId, found.page.collaborate, waiting)
  },

  /**
   * The host's queued or turned down requests: they don't come back, and
   * they're taken off the playlist on YouTube
   * @param {string} playlistId
   * @param {string[]} videoIds
   */
  async answer(playlistId, videoIds) {
    if (!videoIds.length) return
    const answered = await loadAnswered()
    const list = (answered[playlistId] ?? []).filter(id => !videoIds.includes(id))
    answered[playlistId] = [...list, ...videoIds].slice(-MAX_ANSWERED)
    await Storage.set({ [Config.REQUESTS_STORAGE_KEY]: answered })
    await removeVideos(playlistId, videoIds)
  },
}

/**
 * Takes videos off a playlist on YouTube, in one call, as YouTube's own
 * "Save to playlist" does when a playlist's unticked. The host owns the
 * playlist, so it can take off what guests added.
 * @param {string} playlistId
 * @param {string[]} videoIds
 * @returns {Promise<boolean>} Whether they're off
 */
async function removeVideos(playlistId, videoIds) {
  try {
    const result = await YouTubeApi.call('browse/edit_playlist', {
      playlistId,
      actions: videoIds.map(id => ({ action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: id })),
    })
    if (result?.status === 'STATUS_SUCCEEDED') return true
    console.log('YTKN Requests: couldn\'t take requests off the playlist', result)
  } catch (error) {
    console.log('YTKN Requests: couldn\'t take requests off the playlist', error)
  }
  return false
}

/** How long to wait before asking for names again, after asking failed */
const NAMES_RETRY_AFTER = 10 * 60 * 1000

/**
 * The guests' names, by picture (see pictureKey), for tonight's playlist:
 * '' for a picture that wasn't in its Collaborate panel
 * @typedef {{ playlistId: string, names: Record<string, string>, failedAt: number }} YTKNRequesters
 */

/**
 * Each request with who asked for it, as far as YouTube says: their
 * picture, and their name once it's known. Asks YouTube for the names only
 * when a picture's new (see the top of this file).
 * @param {string} playlistId
 * @param {{ panelId: string, params: string } | null | undefined} panel How to ask for the names (see parsePlaylistPage)
 * @param {(YTKNVideo & { addedBy?: string })[]} videos
 * @returns {Promise<YTKNVideo[]>}
 */
async function withRequesters(playlistId, panel, videos) {
  const stored = (await Storage.get(Config.REQUESTERS_STORAGE_KEY))?.[Config.REQUESTERS_STORAGE_KEY]
  /** @type {YTKNRequesters} */
  let known = stored?.playlistId === playlistId ? stored : { playlistId, names: {}, failedAt: 0 }
  const unknown = videos.some(video => video.addedBy && !(pictureKey(video.addedBy) in known.names))
  if (unknown && panel && !RemoteConfig.isOff('requesterNames') && Date.now() - known.failedAt > NAMES_RETRY_AFTER) {
    known = await askNames(panel, known, videos)
    await Storage.set({ [Config.REQUESTERS_STORAGE_KEY]: known })
  }
  return videos.map(({ addedBy, ...video }) => addedBy
    ? { ...video, requester: { picture: addedBy, name: known.names[pictureKey(addedBy)] ?? '' } }
    : video)
}

/**
 * Asks YouTube for the playlist's Collaborate panel, once, for the names of
 * the people adding to it
 * @param {{ panelId: string, params: string }} panel
 * @param {YTKNRequesters} known
 * @param {(YTKNVideo & { addedBy?: string })[]} videos
 * @returns {Promise<YTKNRequesters>}
 */
async function askNames(panel, known, videos) {
  try {
    const people = parseCollaborators(await YouTubeApi.call('get_panel', panel))
    const names = { ...known.names }
    for (const person of people) names[pictureKey(person.picture)] = person.name
    // Not in the panel (gone from it since, say): not asked about again
    for (const video of videos) {
      if (video.addedBy) names[pictureKey(video.addedBy)] ??= ''
    }
    console.log(`YTKN Requests: ${people.length} people add to the playlist`)
    return { ...known, names }
  } catch (error) {
    console.log('YTKN Requests: couldn\'t get the names of who\'s adding songs', error)
    return { ...known, failedAt: Date.now() }
  }
}

/** @returns {Promise<Record<string, string[]>>} The requests answered, by playlist */
async function loadAnswered() {
  return (await Storage.get(Config.REQUESTS_STORAGE_KEY))?.[Config.REQUESTS_STORAGE_KEY] ?? {}
}

/**
 * @param {'signedOut' | 'failed' | 'gone' | null} next
 */
function setStatus(next) {
  if (status === next) return
  status = next
  statusListeners.forEach(listener => listener())
}

async function syncNow() {
  let state = await State.load()
  // Turned off, or the night's over: tonight's playlist's done with
  if ((state.requestsPlaylist || state.requestsMaking) && (!state.requests || !state.on)) {
    await State.update(Requests.ended(state))
    state = await State.load()
  }
  // (Nothing to say about making one once they're off)
  if (!state.requests || !state.on) setStatus(null)
  if (!state.requestsToDelete?.length) return
  // (The playlists are on the account that's signed in, so there's nothing
  // to do without one: those done with are deleted next time)
  if (!(await YouTubeApi.signedIn())) return
  for (const id of state.requestsToDelete) {
    if (!(await deletePlaylist(id))) continue
    const left = (await State.load()).requestsToDelete ?? []
    await State.update({ requestsToDelete: left.filter(other => other !== id) })
  }
}

/**
 * Makes tonight's playlist, or carries on with the one that was being made
 * when its page was left
 * @param {boolean} asked The host's asked for one. Otherwise it only carries on
 */
async function makeNow(asked) {
  const before = await State.load()
  if (!asked && !before.requestsMaking) return
  if (!before.on || !before.requests || before.requestsPlaylist) return setStatus(null)
  if (!(await YouTubeApi.signedIn())) {
    await State.update(dropped(before))
    return setStatus('signedOut')
  }
  setStatus(null)
  // One page at a time. A page that's left or closed lets go of the lock,
  // so the next carries on from what that one saved.
  await navigator.locks.request(MAKING_LOCK, async () => {
    const state = await storedState()
    if (!state.on || !state.requests || state.requestsPlaylist) return
    let job = Requests.making(state) === null ? null : state.requestsMaking
    if (!job) {
      // (Left too long ago to carry on with)
      if (state.requestsMaking) await State.update(dropped(state))
      if (!asked) return syncNow()
      job = { startedAt: Date.now(), step: 0 }
      await State.update({ requestsMaking: job })
    }
    try {
      await makePlaylist(job)
    } catch (error) {
      // (The next page carries on, so what's been made is left alone)
      if (leaving || error instanceof PageLeft) return
      // (Not left on the account, half made)
      if (job.id) await deletePlaylist(job.id)
      const now = await storedState()
      if (now.requestsMaking?.startedAt === job.startedAt) await State.update({ requestsMaking: null })
      if (error instanceof NotWanted) return
      console.log('YTKN Requests', error)
      setStatus('failed')
    }
  })
}

/** Requests were turned off, or the night ended, while the playlist was being made */
class NotWanted extends Error {}

/** The page is being left: the next one carries on */
class PageLeft extends Error {}

/** @returns {Promise<YTKNState>} The state as stored right now: another page may have only just changed it */
async function storedState() {
  return { ...State.Default, ...JSON.parse(await State.read() ?? '{}') }
}

/**
 * The changes to the state that give up on a playlist that was being made
 * @param {YTKNState} state
 * @returns {Partial<YTKNState>}
 */
function dropped(state) {
  const id = state.requestsMaking?.id
  return {
    requestsMaking: null,
    ...(id && { requestsToDelete: [...new Set([...(state.requestsToDelete ?? []), id])] }),
  }
}

/**
 * Makes tonight's playlist, open for guests to add to, from wherever the job
 * has got to. What each step finds is kept in the state as it goes (see
 * YTKNRequestsMaking), for the next page to carry on from.
 * @param {YTKNRequestsMaking} job
 */
async function makePlaylist(job) {
  /** Keeps how far it's got, unless it's not wanted any more */
  const reached = async changes => {
    Object.assign(job, changes)
    const now = await storedState()
    if (!now.on || !now.requests || now.requestsPlaylist || now.requestsMaking?.startedAt !== job.startedAt) throw new NotWanted()
    await State.update({ requestsMaking: { ...job } })
  }
  /** (Nothing new's started on a page that's being left) */
  const stillHere = () => {
    if (leaving) throw new PageLeft()
  }

  if (job.id) YouTubeApi.carryOn(job.consistency ?? null)
  else {
    // The one part that can't be carried on from: without YouTube's answer
    // there's no knowing which playlist it made (see beforeLeaving)
    creating = create(job, reached)
    try {
      await creating
    } finally {
      creating = null
    }
  }
  stillHere()

  if (!job.link) {
    const panel = JSON.stringify(job.panel ? await collaboratePanel(job.panel) : {})
    const link = inviteLinkIn(panel)
    if (!link) {
      // (What YouTube sent instead, to see where the link's gone)
      console.log('YTKN Requests: no invite link. Collaborate panel:', JSON.parse(panel))
      throw new Error('No invite link for it')
    }
    await reached({ step: 3, link })
    stillHere()
  }

  // Its cover, in the card theme. (It's fine without: upload never throws,
  // and it keeps YouTube's own if it can't be put on)
  await PlaylistCover.upload(job.id, { theme: (await State.load()).cardTheme, kind: 'requests' })
  // (Stopped by leaving, perhaps: the next page puts it on)
  stillHere()
  await reached({})
  await State.update({ requestsPlaylist: job.id, requestsLink: job.link, requestsMaking: null })
}

/**
 * Makes the playlist itself
 * @param {YTKNRequestsMaking} job
 * @param {(changes: Partial<YTKNRequestsMaking>) => Promise<void>} reached
 */
async function create(job, reached) {
  await reached({ step: 0 })
  const params = await collaborationParams()
  await reached({ step: 1 })
  const title = `Karaoke Night Requests - ${formatDate(new Date())}`
  const made = await YouTubeApi.call('playlist/create', { title, privacyStatus: 'UNLISTED', params })
  if (!made?.playlistId) throw new Error('No playlist made')
  console.log(`YTKN Requests: made "${title}"`)
  // Making it asks to open its Collaborate panel, whose content (with the
  // invite link) is fetched on its own, as YouTube's page does
  const link = inviteLinkIn(JSON.stringify(made))
  await reached({
    id: made.playlistId,
    step: link ? 3 : 2,
    ...(link && { link }),
    panel: panelToOpen(made),
    consistency: YouTubeApi.consistency(),
  })
}

/**
 * What YouTube's "New playlist" form sends to make a playlist with
 * Collaborate on. It's YouTube's to say, so it's taken from the form, which
 * comes with "Save to playlist" (playlist/get_add_to_playlist).
 * @returns {Promise<string>}
 */
async function collaborationParams() {
  const form = await YouTubeApi.call('playlist/get_add_to_playlist', { videoIds: [FORM_VIDEO] })
  const params = JSON.stringify(form).match(/"createPlaylistParamsCollaborationEnabled":"([^"]+)"/)?.[1]
  if (!params) throw new Error('No way to make a playlist with Collaborate on')
  return params
}

/**
 * The Collaborate panel that making a playlist with Collaborate on asks to
 * open (showEngagementPanelEndpoint, tagged PAplaylist_collaborate)
 * @param {any} made What playlist/create answered
 * @returns {{ panelId: string, params: string } | null} null if it didn't ask to open one
 */
function panelToOpen(made) {
  const open = (made?.actions ?? [])
    .map(action => action.showEngagementPanelEndpoint)
    .find(endpoint => /collaborat/i.test(endpoint?.identifier?.tag ?? endpoint?.panelIdentifier ?? ''))
  const panelId = open?.panelIdentifier ?? open?.identifier?.tag
  const params = open?.globalConfiguration?.params
  return panelId && params ? { panelId, params } : null
}

/**
 * The content of the Collaborate panel, fetched as YouTube's page fetches a
 * panel's: get_panel, with its tag and params
 * @param {{ panelId: string, params: string }} panel
 * @returns {Promise<any>}
 */
async function collaboratePanel(panel) {
  try {
    return await YouTubeApi.call('get_panel', panel)
  } catch (error) {
    // Not there yet, perhaps (just made): once more, in a moment
    if (!/: 404$/.test(error?.message ?? '')) throw error
    await new Promise(resolve => setTimeout(resolve, PANEL_RETRY_AFTER))
    return YouTubeApi.call('get_panel', panel)
  }
}

/**
 * The invite link in what YouTube sent: as Collaborate's "Copy link" has
 * it (collaborationInviteLink), or else any link to a playlist with an
 * invite in it (jct)
 * @param {string} text JSON
 * @returns {string | null}
 */
function inviteLinkIn(text) {
  const unescape = link => link.replace(/\\u0026/g, '&').replace(/\\\//g, '/')
  const named = text.match(/"collaborationInviteLink":"([^"]+)"/)?.[1]
  if (named) return unescape(named)
  const any = text.match(/https?:(?:\/\/|\\\/\\\/)(?:www\.)?youtube\.com(?:\/|\\\/)playlist\?list=[\w-]+(?:&|\\u0026)jct=[\w-]+/)?.[0]
  return any ? unescape(any) : null
}

/**
 * Deletes a playlist that's done with, and the host's answers to it
 * @param {string} id
 * @returns {Promise<boolean>} Whether it's gone: deleted, or YouTube won't (it's gone already, say, or on another account). Not if YouTube couldn't be reached, so it's tried again
 */
async function deletePlaylist(id) {
  try {
    await YouTubeApi.call('playlist/delete', { playlistId: id })
    console.log('YTKN Requests: deleted', id)
  } catch (error) {
    console.log('YTKN Requests: couldn\'t delete', id, error)
    if (!/: \d{3}$/.test(error?.message ?? '')) return false
  }
  const answered = await loadAnswered()
  if (id in answered) {
    delete answered[id]
    await Storage.set({ [Config.REQUESTS_STORAGE_KEY]: answered })
  }
  return true
}
