/** @type {{ url: string, at: number } | null} See Utils.youtubeNavigate */
let lastNavigation = null

export const Utils = {
  /**
   * @param {string} url
   * @returns {string}
   */
  urlToID(
    url = window.location.search
  ) {
    const params = new URLSearchParams(url.split('?')[1])
    return params.get('v')
  },

  /**
   * @returns {YTKNVideo}
   */
  currentVideo() {
    const id = Utils.urlToID()
    return {
      id,
      title: document.querySelector('ytd-watch-metadata h1').textContent.trim(),
      url: `${window.location.pathname}${window.location.search}`,
      image: Utils.videoImage(id),
      duration: Number.isFinite(document.querySelector('#movie_player video')?.duration)
        ? document.querySelector('#movie_player video').duration
        : null,
    }
  },

  /**
   * @param {string} id The ID of the video
   * @param {string=} size hqdefault (4:3) or mqdefault (16:9, smaller)
   * @returns {string} The image URL
   */
  videoImage(id, size = 'hqdefault') {
    return `https://i.ytimg.com/vi/${id}/${size}.jpg`
  },

  /**
   * @param {string} durationString
   * @returns {number}
   */
  durationStringToInt(durationString) {
    const durationSplit = durationString.split(':').map(Number)
    if (durationSplit.length === 3) return durationSplit[0] * 60 * 60 + durationSplit[1] * 60 + durationSplit[2]
    return durationSplit[0] * 60 + durationSplit[1]
  },

  /**
   * @param {number} seconds
   * @return {string} e.g. 3:05
   */
  clockString(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
    const h = Math.floor(seconds / 3600)
    const m = Math.floor(seconds / 60) % 60
    const s = String(Math.floor(seconds) % 60).padStart(2, '0')
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
  },

  /**
   * @param {number} seconds
   * @return {string} e.g. "4 min"
   */
  minutesString(seconds) {
    if (!Number.isFinite(seconds) || seconds < 60) return '<1 min'
    return `${Math.round(seconds / 60)} min`
  },

  /**
   * @param {number} timestamp
   * @return {string} e.g. "12 min ago"
   */
  timeAgoString(timestamp) {
    const minutes = Math.floor((Date.now() - timestamp) / 60000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} min ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours} h ago`
    return new Date(timestamp).toLocaleDateString()
  },

  /**
   * @param {number} time
   * @return {string} 
   */
  timeRemainingString(time) {
    const mins = Math.floor(time / 60)
    const seconds = Math.ceil(time)
    if (seconds <= 0) return '0 seconds'
    return mins === 0
      ? (seconds === 1 ? '1 second' : `${seconds} seconds`)
      : (mins === 1 ? '1 min' : `${mins} mins`)
  },

  /**
   * @param {string} html
   * @returns {HTMLElement}
   */
  stringToDOM(html) {
    const parent = document.createElement('div')
    parent.innerHTML = html
    const element = parent.children[0]
    element.setAttribute('ytkn', '')
    return element
  },

  /**
   * @param {string} text
   * @return {string} 
   */
  safeText(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Goes to another YouTube page without reloading this one, the way
   * YouTube's own links do: with its yt-navigate event. (A pushState and a
   * made-up popstate makes YouTube reload the whole page, which flashes the
   * page under Karaoke Controls and resets them.)
   *
   * If that doesn't work (YouTube may change it), asking for the same page
   * again soon after loads it the ordinary way.
   * @param {string} url e.g. /watch?v=..., or /
   */
  youtubeNavigate(url) {
    const now = Date.now()
    const app = document.querySelector('ytd-app')
    const again = lastNavigation?.url === url && now - lastNavigation.at < 15000
    lastNavigation = { url, at: now }
    if (!app || again) {
      window.location.assign(url)
      return
    }
    const { pathname, searchParams } = new URL(url, window.location.origin)
    const videoId = pathname === '/watch' ? searchParams.get('v') : null
    const endpoint = videoId
      ? {
          commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } },
          watchEndpoint: { videoId },
        }
      : {
          commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 3854 } },
          browseEndpoint: { browseId: 'FEwhat_to_watch' },
        }
    app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, detail: { endpoint } }))
  },

  /**
   * Select a voice
   * @param {string=} langBias The target language voice if available
   * @return {SpeechSynthesisVoice}
   */
  selectRandomVoice(langBias = 'en') {
    const allVoices = window.speechSynthesis.getVoices()
    const langVoices = allVoices.filter(voice => voice.lang.startsWith(langBias))
    const voices = langVoices.length > 0 ? langVoices : allVoices
    return voices[Math.floor(Math.random() * voices.length)]
  },

  /**
   * Speak
   * @param {string} text
   * @param {voice=} SpeechSynthesisVoice
   * @return {SpeechSynthesisUtterance}
   */
  say(text, voice = undefined) {
    const utterance = new SpeechSynthesisUtterance(text)
    if (voice) utterance.voice = voice
    window.speechSynthesis.speak(utterance)
    return utterance
  },

  /**
   * @return {string}
   */
  generateID() {
    return Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
  },
 
  /**
   * @param {string} string
   * @return {string}
   */
  titleCase(string) {
    return string.toLowerCase().replace(/(^\w|\s\w)/g, m => m.toUpperCase());
  },

  /**
   * A key change, for showing to people
   * @param {number=} semitones
   * @return {string} e.g. "+2", "−1" or "0"
   */
  keyString(semitones) {
    const pitch = Math.round(Number(semitones) || 0)
    if (pitch > 0) return `+${pitch}`
    if (pitch < 0) return `−${-pitch}`
    return '0'
  },
}
