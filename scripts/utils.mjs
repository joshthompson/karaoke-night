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
}
