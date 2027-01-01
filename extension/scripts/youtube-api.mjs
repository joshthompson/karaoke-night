/**
 * YouTube's internal API (youtubei/v1), as YouTube's own pages call it, for
 * what its pages alone can't do: more of a list (a continuation) and, for
 * the night's playlist, changes to the user's playlists.
 *
 * Calls go from the page with the user's session. When someone's signed in
 * they're signed the way YouTube's web app signs them, with a hash of the
 * SAPISID cookie (SAPISIDHASH). This can break whenever YouTube changes
 * that API, so anything using it should cope when it fails.
 *
 * Like YouTube's web app, each call sends back the consistency token the
 * last one was given (consistencyTokenJar), so a call straight after a
 * change sees it: without it, a playlist just made can be "not found".
 */

/**
 * YouTube's settings for the page, which its API calls need
 * @typedef {Object} YTKNInnertube
 * @property {string} clientVersion
 * @property {boolean} loggedIn
 * @property {string} sessionIndex Which of the signed-in accounts
 * @property {string | null} delegatedSessionId A brand account's, if that's the one in use
 * @property {string} hl
 * @property {string} gl
 */

/**
 * What YouTube gives to send back with the next call, so it sees the last one's change
 * @typedef {{ jar: { encryptedTokenJarContents: string, expirationSeconds?: string }, until: number }} YTKNConsistency
 */

export const YouTubeApi = {
  /**
   * A call to the API
   * @param {string} endpoint e.g. browse, or playlist/create
   * @param {object} body Besides the context, which this adds
   * @param {{ signal?: AbortSignal }=} options
   * @returns {Promise<any>}
   */
  async call(endpoint, body, { signal } = {}) {
    const config = await YouTubeApi.config()
    const headers = { 'Content-Type': 'application/json', 'X-Origin': window.location.origin }
    // As the user, when there's one (their private playlists, say)
    const sapisid = sessionCookie()
    if (config.loggedIn && sapisid) {
      headers.Authorization = await authorization(sapisid)
      headers['X-Goog-AuthUser'] = config.sessionIndex
      if (config.delegatedSessionId) headers['X-Goog-PageId'] = config.delegatedSessionId
    }
    const context = {
      client: { clientName: 'WEB', clientVersion: config.clientVersion, hl: config.hl, gl: config.gl },
      ...(config.delegatedSessionId ? { user: { onBehalfOfUser: config.delegatedSessionId } } : {}),
      ...(consistency && Date.now() < consistency.until ? { request: { consistencyTokenJars: [consistency.jar] } } : {}),
    }
    const response = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ context, ...body }),
      signal,
    })
    if (!response.ok) throw new Error(`${endpoint}: ${response.status}`)
    const result = await response.json()
    const jar = result?.responseContext?.consistencyTokenJar
    if (jar?.encryptedTokenJarContents) {
      consistency = { jar, until: Date.now() + (Number(jar.expirationSeconds) || 600) * 1000 }
    }
    return result
  },

  /**
   * Is someone signed in to YouTube here: both YouTube's own say-so and its
   * session cookie (read afresh, so signing out in another tab counts).
   * Not on YouTube Music, whose pages have an API of their own.
   * @returns {Promise<boolean>}
   */
  async signedIn() {
    if (window.location.hostname !== 'www.youtube.com') return false
    try {
      return (await YouTubeApi.config()).loggedIn && !!sessionCookie()
    } catch {
      return false
    }
  },

  /**
   * YouTube's settings for the page. They're in its ytcfg.set(...) scripts,
   * which this (in the extension's own world) can read but not run, so
   * they're read from the page's scripts, or from the home page's if they're
   * not there. (Signing in or out reloads YouTube's pages, so they stay true.)
   * @returns {Promise<YTKNInnertube>}
   */
  async config() {
    cachedConfig ??= readConfig().catch(error => {
      cachedConfig = null
      throw error
    })
    return cachedConfig
  },

  /** @returns {YTKNConsistency | null} The last consistency token, for another page to carry on with (see carryOn) */
  consistency() {
    return consistency
  },

  /**
   * Carries on from another page's changes: sends back its consistency token,
   * unless this one's been given one of its own since
   * @param {YTKNConsistency | null} from
   */
  carryOn(from) {
    consistency ??= from
  },
}

/** @type {Promise<YTKNInnertube> | null} */
let cachedConfig = null

/** @type {YTKNConsistency | null} The last consistency token YouTube gave, sent back until it runs out */
let consistency = null

/** @returns {Promise<YTKNInnertube>} */
async function readConfig() {
  let text = [...document.scripts].map(script => script.textContent).join('\n')
  if (!text.includes('INNERTUBE_CLIENT_VERSION')) {
    text = await (await fetch('/', { credentials: 'include' })).text()
  }
  const find = pattern => text.match(pattern)?.[1] ?? null
  const clientVersion = find(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)
  if (!clientVersion) throw new Error('No INNERTUBE_CLIENT_VERSION')
  return {
    clientVersion,
    loggedIn: find(/"LOGGED_IN":(true|false)/) === 'true',
    sessionIndex: find(/"SESSION_INDEX":"?(\d+)"?/) ?? '0',
    delegatedSessionId: find(/"DELEGATED_SESSION_ID":"([^"]+)"/),
    hl: find(/"HL":"([^"]+)"/) ?? 'en',
    gl: find(/"GL":"([^"]+)"/) ?? 'US',
  }
}

/**
 * The signed-in session's SAPISID cookie, which only signed-in users have
 * @returns {string | null}
 */
function sessionCookie() {
  const cookies = Object.fromEntries(document.cookie.split('; ').map(cookie => {
    const equals = cookie.indexOf('=')
    return [cookie.slice(0, equals), cookie.slice(equals + 1)]
  }))
  return cookies.SAPISID ?? cookies['__Secure-3PAPISID'] ?? null
}

/**
 * The header that says which user's asking: SAPISIDHASH, a hash of the time,
 * the SAPISID cookie and the page's origin
 * @param {string} sapisid
 * @returns {Promise<string>}
 */
async function authorization(sapisid) {
  const time = Math.floor(Date.now() / 1000)
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${sapisid} ${window.location.origin}`))
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `SAPISIDHASH ${time}_${hash}`
}
