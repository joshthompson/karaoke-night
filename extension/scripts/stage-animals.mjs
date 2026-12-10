import { PixelAnimals } from './pixel-animals.mjs'
import { Singers } from './singers.mjs'

/**
 * Animals on stage (a setting, off to begin with): while a song plays on the
 * Player, the pixel animals of whoever's singing stand along the bottom of
 * the screen, half in each corner, microphones in hand, swaying to the
 * music (for Everyone, up to MOST of the singers, picked at random).
 * As a song finishes they cheer. They're small and in the corners, clear of
 * the lyrics, under the Player's buttons, and never over the intro title
 * card, an advert or the empty stage at the end of the queue. As each song
 * starts, they take the stage: each corner walks on from its own side.
 */

/**
 * They cheer for the song's last seconds (s): before it ends, as songs end
 * early (Config.VIDEO_END_BUFFER) and the next one's title card or the end
 * of the queue's empty stage comes straight after
 */
const CHEER_FOR = 3
/** How long they take to walk on as a song starts (ms; the walk itself is in ytkn-player.css) */
const ENTER_FOR = 1800
/** The most animals on stage, half in each corner */
const MOST = 8
/** For Everyone, with nobody on the roster yet (as Singers.avatarURL draws them) */
const STAND_INS = ['Alto', 'Bass', 'Tenor']

/** @type {HTMLElement | null} */
let element = null
/** What's drawn (see draw) */
let drawn = ''
/** @type {string | null} The song they last walked on for */
let enteredFor = null
let enterTimer = 0

export const StageAnimals = {
  /**
   * On every Player tick
   * @param {HTMLElement | null} overlay The Player's overlay
   * @param {YTKNState} state
   * @param {Object} now
   * @param {YTKNQueueItem | null} now.item The song on screen, if it is
   * @param {boolean} now.playing It's playing (not paused)
   * @param {boolean} now.covered The title card, an advert or the empty stage (nothing queued) is on
   * @param {number} now.left How long's left of the song (s, at its speed; NaN if that's not known)
   */
  update(overlay, state, { item, playing, covered, left }) {
    if (!state.stageAnimals || !overlay || covered || !item) {
      element?.classList.add('ytkn-hidden')
      // Hidden before they'd finished walking on (as the title card comes
      // up just after the song's ready): they walk on again once it's gone
      if (element?.classList.contains('ytkn-stage-animals-entering')) {
        element.classList.remove('ytkn-stage-animals-entering')
        clearTimeout(enterTimer)
        enteredFor = null
      }
      return
    }

    if (element?.parentElement !== overlay) create(overlay)
    draw(item, state)
    element.classList.remove('ytkn-hidden')
    // A new song (once its title card's gone): on they come
    if (item && item.id !== enteredFor) {
      enteredFor = item.id
      enter()
    }
    // (Not for a song that's skipped: they never hear the end of it)
    element.classList.toggle('ytkn-stage-animals-cheering', playing && left < CHEER_FOR)
    // Paused: so are they
    element.classList.toggle('ytkn-stage-animals-still', !playing)
  },
}

/** They walk on (see .ytkn-stage-animals-entering in ytkn-player.css) */
function enter() {
  element.classList.remove('ytkn-stage-animals-entering', 'ytkn-stage-animals-cheering')
  // (Laid out without it, so it starts again from the beginning)
  void element.offsetWidth
  element.classList.add('ytkn-stage-animals-entering')
  clearTimeout(enterTimer)
  enterTimer = setTimeout(() => element?.classList.remove('ytkn-stage-animals-entering'), ENTER_FOR)
}

/**
 * @param {HTMLElement} overlay
 */
function create(overlay) {
  element?.remove()
  element = document.createElement('div')
  element.className = 'ytkn-stage-animals ytkn-hidden'
  element.setAttribute('aria-hidden', 'true')
  element.innerHTML = '<div class="ytkn-stage-corner ytkn-stage-start"></div><div class="ytkn-stage-corner ytkn-stage-end"></div>'
  // Under everything else on the overlay: who's up next, the reminder to
  // click, the title card and the Player's buttons all go after it
  overlay.querySelector('.ytkn-up-next').before(element)
  drawn = ''
}

/**
 * Who's singing, then the rest of the singers, split between the corners
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 */
function draw(item, state) {
  const avatars = state.avatars ?? {}
  const names = Singers.split(item.name)
  // Everyone: some of the roster, picked at random for the song
  const everyone = names.some(name => Singers.isEveryone(name))
  const animals = everyone ? pickEveryone(item, state) : names.slice(0, MOST)

  const key = JSON.stringify([animals, avatars])
  if (key === drawn) return
  drawn = key
  const picture = (name, i) => `<img src="${PixelAnimals.standingImageURL(Singers.avatarSeed(name, avatars))}" alt=""
    style="--ytkn-i: ${i}" />`
  // The first half in the corner where the lines start, the rest in the other,
  // each from the edge in
  const half = Math.ceil(animals.length / 2)
  element.querySelector('.ytkn-stage-start').innerHTML = animals.slice(0, half).map(picture).join('')
  element.querySelector('.ytkn-stage-end').innerHTML = animals.slice(half).map((name, i) => picture(name, half + i)).join('')
}

/** @type {{ key: string, names: string[] } | null} Who's on stage for Everyone (see pickEveryone) */
let picked = null

/**
 * Up to MOST of the roster at random, the same ones all song (picked again
 * if the roster changes)
 * @param {YTKNQueueItem} item
 * @param {YTKNState} state
 * @returns {string[]}
 */
function pickEveryone(item, state) {
  const roster = (state.singers ?? []).filter(name => !Singers.isEveryone(name))
  const key = JSON.stringify([item.id, roster])
  if (picked?.key !== key) {
    const names = roster.length ? [...roster] : [...STAND_INS]
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]]
    }
    picked = { key, names: names.slice(0, MOST) }
  }
  return picked.names
}
