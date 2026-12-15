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
 * Change who's singing mid-song and they shuffle: anyone taken off walks
 * off the nearest side, anyone added walks on from the side with fewer,
 * and the rest stay on their side, shuffling along to make room (one only
 * crosses over to keep the sides even).
 */

/** How long they take to walk on as a song starts (ms; the walk itself is in ytkn-player.css) */
const ENTER_FOR = 1800
/** The most animals on stage, half in each corner */
const MOST = 8
/** How fast they walk, when who's singing changes (stage widths a second) */
const WALK_SPEED = 0.35
/** The shortest and longest walk (ms) */
const WALK_MIN = 500
const WALK_MAX = 2500
/** For Everyone, with nobody on the roster yet (as Singers.avatarURL draws them) */
const STAND_INS = ['Alto', 'Bass', 'Tenor']

/** @type {HTMLElement | null} */
let element = null
/** What's drawn (see draw) */
let drawn = ''
/** @type {string | null} The song it's drawn for */
let drawnFor = null
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
/** @type {WeakMap<HTMLImageElement, Animation>} Each one's walk, while they're walking (see walk) */
const walks = new WeakMap()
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
   * @param {boolean} now.finishing It's finishing (see songFinishing in player.mjs): they cheer.
   * (Before it ends, as the next song's title card or the empty stage comes straight after.)
   */
  update(overlay, state, { item, playing, covered, finishing }) {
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
    element.classList.toggle('ytkn-stage-animals-cheering', playing && finishing)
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
  drawnFor = null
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
  // The same song, on screen and done walking on: they shuffle (otherwise
  // they're just put in their places)
  const shuffle = drawnFor === item.id && !reducedMotion.matches &&
    !element.classList.contains('ytkn-hidden') && !element.classList.contains('ytkn-stage-animals-entering')
  drawn = key
  drawnFor = item.id

  // Where everyone was (part way along, if they were walking)
  const [start, end] = [element.querySelector('.ytkn-stage-start'), element.querySelector('.ytkn-stage-end')]
  // (And which side, and how far in: each corner's from the edge in)
  /** @type {Map<string, { img: HTMLImageElement, rect: DOMRect, side: number, place: number }>} */
  const was = new Map()
  element.querySelectorAll('.ytkn-stage-corner img').forEach((img, place) => {
    was.set(img.getAttribute('ytkn-animal'), {
      img: /** @type {HTMLImageElement} */ (img), rect: img.getBoundingClientRect(), side: img.parentElement === start ? 0 : 1, place,
    })
  })
  const stage = element.getBoundingClientRect()
  // Anyone still walking off: put back on, they turn round, at the edge
  // they were heading for
  /** @type {Map<string, { img: HTMLImageElement, rect: DOMRect, side: number, place: number }>} */
  const leaving = new Map()
  element.querySelectorAll(':scope > img').forEach(img => {
    const rect = img.getBoundingClientRect()
    leaving.set(img.getAttribute('ytkn-animal'), {
      img: /** @type {HTMLImageElement} */ (img), rect, side: rect.left + rect.width / 2 < stage.left + stage.width / 2 ? 0 : 1, place: -1,
    })
  })

  // Each animal by name (and which of that name), so the same one stays put
  /** @type {Record<string, number>} */
  const seen = {}
  const placed = animals.map((name, i) => {
    const lower = name.toLowerCase()
    seen[lower] = (seen[lower] ?? 0) + 1
    const id = `${lower}#${seen[lower]}`
    const before = was.get(id) ?? leaving.get(id)
    was.delete(id)
    if (leaving.has(id)) {
      leaving.delete(id)
      before.img.removeAttribute('style')
    }
    const img = before?.img ?? Object.assign(document.createElement('img'), { alt: '' })
    const src = PixelAnimals.standingImageURL(Singers.avatarSeed(name, avatars))
    if (img.getAttribute('src') !== src) img.src = src
    img.setAttribute('ytkn-animal', id)
    img.style.setProperty('--ytkn-i', String(i))
    walks.get(img)?.cancel()
    return { img, before: before?.rect, side: before?.side, place: before?.place ?? 0 }
  })

  /** @type {[typeof placed, typeof placed]} Each corner's, from the edge in */
  const sides = [[], []]
  if (shuffle) {
    // Everyone stays where they were; anyone new joins the side with fewer,
    // nearest the middle
    placed.forEach(animal => { if (animal.side !== undefined) sides[animal.side].push(animal) })
    sides.forEach(side => side.sort((a, b) => a.place - b.place))
    placed.forEach(animal => { if (animal.side === undefined) sides[sides[0].length <= sides[1].length ? 0 : 1].push(animal) })
    // (And one crosses over, from the middle, to keep them about even)
    while (Math.abs(sides[0].length - sides[1].length) > 1) {
      const [fuller, other] = sides[0].length > sides[1].length ? [0, 1] : [1, 0]
      sides[other].push(sides[fuller].pop())
    }
  } else {
    // The first half in the corner where the lines start, the rest in the other
    const half = Math.ceil(animals.length / 2)
    sides[0].push(...placed.slice(0, half))
    sides[1].push(...placed.slice(half))
  }
  start.replaceChildren(...sides[0].map(({ img }) => img))
  end.replaceChildren(...sides[1].map(({ img }) => img))

  // (Anyone still walking off from before: gone, unless they're shuffling)
  if (!shuffle) leaving.forEach(({ img }) => {
    walks.get(img)?.cancel()
    img.remove()
  })
  // Anyone taken off: off they go, out of the nearest side
  was.forEach(({ img, rect }) => {
    walks.get(img)?.cancel()
    if (!shuffle) return
    Object.assign(img.style, {
      position: 'absolute', margin: '0',
      left: `${rect.left - stage.left}px`, top: `${rect.top - stage.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    })
    element.append(img)
    walk(img, 0, offstage(rect, stage), stage, () => img.remove())
  })
  if (!shuffle) return

  placed.forEach(({ img, before }) => {
    const rect = img.getBoundingClientRect()
    // Anyone added: on from the nearest side
    if (!before) walk(img, offstage(rect, stage), 0, stage)
    // The rest: over to their new places
    else if (Math.abs(before.left - rect.left) >= 1) walk(img, before.left - rect.left, 0, stage)
  })
}

/**
 * How far along to be just out of sight, past the nearest side of the stage
 * @param {DOMRect} rect Where they are
 * @param {DOMRect} stage
 */
function offstage(rect, stage) {
  const middle = rect.left + rect.width / 2
  return middle < stage.left + stage.width / 2 ? stage.left - rect.right - 8 : stage.right - rect.left + 8
}

/**
 * Walks one of them along, at walking pace, bobbing as they go (see
 * .ytkn-stage-walking in ytkn-player.css)
 * @param {HTMLImageElement} img
 * @param {number} from How far along they start (px)
 * @param {number} to And finish
 * @param {DOMRect} stage
 * @param {() => void=} then Once they get there
 */
function walk(img, from, to, stage, then) {
  const pace = Math.max(1, stage.width * WALK_SPEED) / 1000
  const duration = Math.min(WALK_MAX, Math.max(WALK_MIN, Math.abs(to - from) / pace))
  img.classList.add('ytkn-stage-walking')
  // (Along with translate, so their bobbing doesn't tip the whole walk)
  const walking = img.animate([{ translate: `${from}px 0` }, { translate: `${to}px 0` }], { duration, easing: 'ease-in-out' })
  walks.set(img, walking)
  // (Only if they're not off on another walk: a cancelled one says so later)
  const stop = () => {
    if (walks.get(img) !== walking) return
    img.classList.remove('ytkn-stage-walking')
    walks.delete(img)
  }
  walking.onfinish = () => {
    stop()
    then?.()
  }
  walking.oncancel = stop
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
