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
      duration: document.querySelector('video').duration,
    }
  },

  /**
   * @param {string} id The ID of the video
   * @returns {string} The image URL
   */
  videoImage(id) {
    return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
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
      .replace(/"/g, '&quot;');
  },

  /**
   * Method for trying to trigger YouTube's SPA navigation :/
   * @param {string} url
   */
  youtubeNavigate(url) {
    history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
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
}
