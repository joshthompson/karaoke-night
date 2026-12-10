import { PartySvg } from '../svg.mjs'

/**
 * Clicking the logo at the top of the Kiosk's rail, just for fun: the logo
 * hops and wiggles, and pixel music notes burst out of it. Five clicks in
 * quick succession and it spins, for an encore. No sound: the Kiosk never
 * makes any.
 */

/** Note colours, with the logo's own (the Kiosk's accent) */
const COLOURS = ['#ff5fa2', '#ffc83d', '#35d0ff', '#6ee07a']
/** Clicks closer together than this count towards the encore */
const COMBO_GAP = 700
const ENCORE_AT = 5
/** How far above level the notes fan out from, in radians (30°) */
const ARC_UP = Math.PI / 6

let combo = 0
let lastClick = 0

/**
 * @param {HTMLElement} logo
 */
export function celebrate(logo) {
  const now = Date.now()
  combo = now - lastClick < COMBO_GAP ? combo + 1 : 1
  lastClick = now
  const encore = combo >= ENCORE_AT
  if (encore) combo = 0

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    logo.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 300 })
    return
  }

  logo.getAnimations().forEach(animation => animation.cancel())
  logo.animate(encore ? SPIN : HOP, { duration: encore ? 900 : 600, easing: 'ease-out' })

  const box = logo.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const count = encore ? 18 : 7
  const style = getComputedStyle(logo)
  const colours = [style.color, ...COLOURS]
  // Away from the edge the logo sits against: the left, or in right to left the right
  const side = style.direction === 'rtl' ? -1 : 1
  for (let i = 0; i < count; i++) burst(x, y, i, count, encore, colours, side)
}

/** Squash, hop up, wiggle, land */
const HOP = [
  { transform: 'translateY(0) scale(1, 1) rotate(0)' },
  { transform: 'translateY(0) scale(1.2, 0.8) rotate(0)', offset: 0.12 },
  { transform: 'translateY(-12px) scale(0.9, 1.15) rotate(-10deg)', offset: 0.4 },
  { transform: 'translateY(-6px) scale(1, 1) rotate(8deg)', offset: 0.6 },
  { transform: 'translateY(0) scale(1.1, 0.9) rotate(-3deg)', offset: 0.8 },
  { transform: 'translateY(0) scale(1, 1) rotate(0)' },
]

/** The encore: a jump and a full spin */
const SPIN = [
  { transform: 'translateY(0) scale(1) rotate(0)' },
  { transform: 'translateY(0) scale(1.25, 0.75) rotate(0)', offset: 0.1 },
  { transform: 'translateY(-18px) scale(1.15) rotate(200deg)', offset: 0.5 },
  { transform: 'translateY(0) scale(1.1, 0.9) rotate(360deg)', offset: 0.85 },
  { transform: 'translateY(0) scale(1) rotate(360deg)' },
]

/**
 * One note, flying out from the logo and fading away. They fan out away from
 * the edge of the window and mostly downwards, as the logo is at the top: up
 * and they'd be gone off the top almost at once.
 * @param {number} x
 * @param {number} y
 * @param {number} index
 * @param {number} count
 * @param {boolean} encore
 * @param {string[]} colours
 * @param {number} side 1 to fan out to the right, -1 to the left
 */
function burst(x, y, index, count, encore, colours, side) {
  const note = document.createElement('div')
  note.className = 'ytkn-kiosk-party'
  note.setAttribute('aria-hidden', 'true')
  note.innerHTML = PartySvg()
  note.style.left = `${x}px`
  note.style.top = `${y}px`
  note.style.color = colours[Math.floor(Math.random() * colours.length)]
  const scale = 0.8 + Math.random() * (encore ? 1 : 0.6)
  note.style.scale = String(scale)
  document.body.append(note)

  // From a little above level, round to the side, to straight down
  const angle = -ARC_UP + ((ARC_UP + Math.PI / 2) * (index + Math.random() * 0.8)) / count
  const distance = (encore ? 90 : 55) + Math.random() * (encore ? 110 : 45)
  const dx = Math.cos(angle) * distance * side
  const dy = Math.sin(angle) * distance
  const spin = (Math.random() - 0.5) * 120
  const animation = note.animate([
    { transform: 'translate(0, 0) rotate(0)', opacity: 0 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.35}px) rotate(${spin * 0.3}deg)`, opacity: 1, offset: 0.15 },
    // Drifting up a little as it goes, like a balloon
    { transform: `translate(${dx}px, ${dy - 12}px) rotate(${spin}deg)`, opacity: 0 },
  ], {
    duration: 800 + Math.random() * (encore ? 700 : 400),
    delay: Math.random() * (encore ? 200 : 80),
    easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
    fill: 'backwards',
  })
  animation.finished.catch(() => {}).then(() => note.remove())
}
