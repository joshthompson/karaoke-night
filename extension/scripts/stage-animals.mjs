import { Levels } from './levels.mjs'
import { Singers } from './singers.mjs'

/**
 * Animals on stage (a setting, off to begin with): while a song plays on the
 * Player, the singer's pixel animal stands in the corner bobbing to the
 * music, and the rest of the singers' animals watch from the bottom edge.
 * When a song ends they cheer. They're small and right at the edges, clear
 * of the lyrics, and never over the intro title card or an advert.
 *
 * The bobbing follows the song's sound levels, as measured for the Kiosk's
 * equaliser (see levels.mjs). Until those come (the browser hasn't let the
 * Player measure the sound yet), the singer bobs gently by themselves.
 */

/** How long the audience cheers when a song ends (ms) */
const CHEER_FOR = 3000
/** Levels older than this (ms) have stopped coming: bob by themselves */
const LEVELS_FRESH = 400
/** The most singers in the audience */
const AUDIENCE_MAX = 8

/** @type {HTMLElement | null} */
let element = null
/** What's drawn (see draw) */
let drawn = ''
/** @type {YTKNQueueItem | null} The last song on stage, for the cheer after it */
let lastItem = null
let cheerUntil = 0
let lastLevels = 0
/** @type {(() => void) | null} */
let stopHearing = null

export const StageAnimals = {
  /**
   * On every Player tick
   * @param {HTMLElement | null} overlay The Player's overlay
   * @param {YTKNState} state
   * @param {Object} now
   * @param {YTKNQueueItem | null} now.item The song on screen, if it is
   * @param {boolean} now.playing It's playing (not paused)
   * @param {boolean} now.covered The title card or an advert is on
   */
  update(overlay, state, { item, playing, covered }) {
    if (item) lastItem = item
    const cheering = Date.now() < cheerUntil && !!lastItem
    if (!state.stageAnimals || !overlay || covered || (!item && !cheering)) {
      element?.classList.add('ytkn-hidden')
      return
    }

    if (element?.parentElement !== overlay) create(overlay)
    draw(item ?? lastItem, state)
    element.classList.remove('ytkn-hidden')
    element.classList.toggle('ytkn-stage-animals-cheering', cheering)
    // No levels coming: bobbing by themselves while the song plays
    const idle = playing && Date.now() - lastLevels > LEVELS_FRESH
    element.classList.toggle('ytkn-stage-animals-idle', idle)
    if (!playing || idle) element.style.setProperty('--ytkn-beat', '0')
  },

  /** The song's finished: the audience cheers */
  cheer() {
    cheerUntil = Date.now() + CHEER_FOR
  },
}

/**
 * @param {HTMLElement} overlay
 */
function create(overlay) {
  element?.remove()
  element = document.createElement('div')
  element.className = 'ytkn-stage-animals ytkn-hidden'
  element.setAttribute('aria-hidden', 'true')
  element.innerHTML = '<div class="ytkn-stage-singers"></div><div class="ytkn-stage-audience"></div>'
  // Under the title card (which goes in before the toolbar too) and the toolbar
  overlay.querySelector('.ytkn-stage-toolbar').before(element)
  drawn = ''
  stopHearing ??= Levels.hear(bob)
}

/**
 * Who's singing, and who's watching
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 */
function draw(item, state) {
  const avatars = state.avatars ?? {}
  const names = Singers.split(item.name)
  const roster = (state.singers ?? []).filter(name => !Singers.isEveryone(name))
  const everyone = names.some(name => Singers.isEveryone(name))
  // Everyone's crowd, or up to three singing together
  const singing = everyone ? [Singers.EVERYONE] : names.slice(0, 3)
  const isSinging = name => names.some(singer => singer.toLowerCase() === name.toLowerCase())
  const audience = everyone ? [] : roster.filter(name => !isSinging(name)).slice(0, AUDIENCE_MAX)

  const key = JSON.stringify([singing, audience, avatars])
  if (key === drawn) return
  drawn = key
  const picture = name => Singers.avatarURL(name, avatars, [Singers.EVERYONE, ...roster], false)
  element.querySelector('.ytkn-stage-singers').innerHTML = singing
    .map(name => `<img src="${picture(name)}" alt="" ${Singers.isEveryone(name) ? 'class="ytkn-stage-crowd"' : ''} />`)
    .join('')
  element.querySelector('.ytkn-stage-audience').innerHTML = audience
    .map((name, i) => `<img src="${picture(name)}" alt="" style="--ytkn-i: ${i}" />`)
    .join('')
}

/**
 * The singer bobs with the bass, as the levels come (about 20 times a second)
 * @param {YTKNLevels} levels
 */
function bob({ bars }) {
  if (!element || element.classList.contains('ytkn-hidden')) return
  lastLevels = Date.now()
  const beat = Math.min(1, (bars[0] ?? 0) * 0.65 + (bars[1] ?? 0) * 0.35)
  element.style.setProperty('--ytkn-beat', beat.toFixed(2))
}
