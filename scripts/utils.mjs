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
    return parent.children[0]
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
  }
}
