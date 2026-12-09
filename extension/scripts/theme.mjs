/**
 * The Kiosk's light or dark colours, which the add song modal uses too.
 * The host picks one in the Kiosk, or it follows the system until they do.
 *
 * Anything with the ytkn-themed class (or the Kiosk) gets the colours as
 * --c-* variables, and its ytkn-theme attribute picks light or dark (see
 * styles/features/ytkn-kiosk.css).
 */

/** The system's light / dark preference */
const colourScheme = window.matchMedia('(prefers-color-scheme: dark)')

export const Theme = {
  colourScheme,

  /**
   * @param {YTKNState} state
   * @returns {'light' | 'dark'}
   */
  resolve(state) {
    if (state.theme === 'light' || state.theme === 'dark') return state.theme
    return colourScheme.matches ? 'dark' : 'light'
  },
}
