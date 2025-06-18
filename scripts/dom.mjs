export const Dom = {
  classes: {
    hidden: 'ytkn-dom-remove',
    processed: 'ytkn-processed',
    extra: ['ytkn-selector'],
  },

  /**
   * Hides an element
   * @param {...HTMLElement} elements 
   */
  hideElement(...elements) {
    elements.forEach(
      element => element?.classList.add(Dom.classes.hidden),
    )
  },

  /**
   * Resets everything as if the extension had never touched anything
   */
  cleanup() {
    document.querySelectorAll(`.${Dom.classes.hidden}`).forEach(
      element => element.classList.remove(Dom.classes.hidden),
    )
    document.querySelectorAll(`.${Dom.classes.processed}`).forEach(
      element => element.classList.remove(Dom.classes.processed),
    )
    document.querySelectorAll('[ytkn]').forEach(
      element => element.remove(),
    )
    Dom.classes.extra.forEach(extraClass => {
      document.querySelectorAll(`.${extraClass}`).forEach(
        element => element.classList.remove(extraClass),
      )
    })
  },
}
