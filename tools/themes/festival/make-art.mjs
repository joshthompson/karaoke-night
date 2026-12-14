/**
 * Draws the Festival card theme's pixel art, in extension/themes/festival/assets/:
 *
 * - scene.png: a festival at sunset, 320×180: the main stage, its truss
 *   round a big LED screen (left dark: the card shows the song on it),
 *   speaker stacks, a ferris wheel and tents behind, bunting along the top
 * - wheel.png: the ferris wheel's spokes and cars (65×65), to turn
 * - crowd.png: the crowd from behind, 320×48, hands up, glow sticks, in
 *   front of it all
 *
 *   node tools/themes/festival/make-art.mjs
 */
import { assetPath, createCanvas, disc, gradient, mix, outline, polygon, random, thick } from '../scene.mjs'

const THEME = 'festival'
const W = 320
const H = 180
const INK = '#160b24'
const TRUSS = '#9aa3b5'
const TRUSS_DARK = '#4d5466'

/** The LED screen, and the deck the singers stand on */
export const SCREEN = { x: 86, y: 28, width: 148, height: 60 }
export const DECK = { top: 122, front: 132 }
/** The ferris wheel's hub (the card turns its spokes, wheel.png, round it) */
export const WHEEL = { x: 36, y: 78, r: 32 }

const rand = random(707)
const scene = createCanvas(W, H)

// A sunset sky, the sun low, a few early stars
gradient(scene, [[0, '#24164f'], [0.35, '#5a2a78'], [0.65, '#c2457a'], [0.85, '#f2755a'], [1, '#ffbf6b']], 0, 130)
for (let i = 0; i < 40; i++) scene.set(Math.floor(rand() * W), Math.floor(rand() * 40), rand() < 0.5 ? '#ffffff' : '#d9c8ff')
disc(scene, 268, 118, 22, (x, y, d) => (d > 0.85 ? '#ffc766' : y % 4 === 0 && y > 110 ? '#ff9b5a' : '#ffe08a'))

// Hills, tents, and the ferris wheel's frame (its spokes turn: wheel.png)
for (let x = 0; x < W; x++) {
  const top = 116 + 4 * Math.sin(x / 26) + 2 * Math.sin(x / 9)
  for (let y = Math.round(top); y < H; y++) scene.set(x, y, '#3b1f4f')
}
for (const [x, w, colour] of [[250, 26, '#e0485a'], [282, 22, '#f2c14a'], [2, 20, '#4ab0e0']]) {
  polygon(scene, [[x, 124], [x + w / 2, 108], [x + w, 124]], colour)
  for (let i = 0; i < w; i += 4) polygon(scene, [[x + i, 124], [x + w / 2, 108], [x + i + 2, 124]], '#ffffff')
  scene.line(Math.round(x + w / 2), 106, Math.round(x + w / 2), 108, INK)
}
const frame = '#2b1840'
thick(scene, WHEEL.x, WHEEL.y, WHEEL.x - 18, 124, frame)
thick(scene, WHEEL.x, WHEEL.y, WHEEL.x + 18, 124, frame)

// Bunting, in two swags along the top
const FLAGS = ['#ff4d6d', '#ffd23f', '#4dd0ff', '#7dff6a', '#c86bff', '#ff9b3d']
let flag = 0
for (const [from, to] of [[-4, 58], [262, 324]]) {
  for (let x = from; x < to; x++) {
    const t = (x - from) / (to - from)
    scene.set(x, Math.round(6 + 10 * 4 * t * (1 - t)), '#1a0f2a')
  }
  for (let x = from + 8; x < to - 4; x += 10) {
    const t = (x - from) / (to - from)
    const y = Math.round(6 + 10 * 4 * t * (1 - t)) + 1
    polygon(scene, [[x - 3, y], [x + 4, y], [x + 0.5, y + 7]], FLAGS[flag++ % FLAGS.length])
  }
}

// The stage: speaker stacks, the deck, the truss round the screen
const stage = createCanvas(W, H, { alpha: true })
for (const x of [66, 236]) {
  for (const [y, h] of [[78, 22], [100, 22]]) {
    stage.rect(x, y, 18, h, '#1b1722')
    disc(stage, x + 9, y + h / 2, 6, (px, py, d) => (d > 0.75 ? '#5a5466' : d < 0.3 ? '#6a6476' : '#0e0b12'))
  }
}
stage.rect(60, DECK.top, 200, DECK.front - DECK.top, '#2a2233')
stage.rect(60, DECK.top, 200, 2, '#4a4058')
for (let x = 64; x < 260; x += 12) stage.rect(x, DECK.top + 4, 6, 1, '#3a3044')
stage.rect(60, DECK.front, 200, 2, '#14101a')
// The screen, dark
stage.rect(SCREEN.x - 2, SCREEN.y - 2, SCREEN.width + 4, SCREEN.height + 4, '#0a0810')
stage.rect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height, '#06040c')
// The truss: two towers and a beam, criss-crossed
const truss = (x, y, w, h) => {
  for (let i = 0; i < (w > h ? w : h); i += 6) {
    if (w > h) {
      stage.line(x + i, y, x + i + 6, y + h - 1, TRUSS_DARK)
      stage.line(x + i + 6, y, x + i, y + h - 1, TRUSS_DARK)
    } else {
      stage.line(x, y + i, x + w - 1, y + i + 6, TRUSS_DARK)
      stage.line(x + w - 1, y + i, x, y + i + 6, TRUSS_DARK)
    }
  }
  stage.line(x, y, x + w - 1, y, TRUSS)
  stage.line(x, y + h - 1, x + w - 1, y + h - 1, TRUSS)
  stage.line(x, y, x, y + h - 1, TRUSS)
  stage.line(x + w - 1, y, x + w - 1, y + h - 1, TRUSS)
}
truss(56, 10, 7, DECK.top - 10)
truss(257, 10, 7, DECK.top - 10)
truss(56, 10, 208, 7)
// Lights hanging from the beam
for (let x = 76; x < 250; x += 24) {
  stage.rect(x, 17, 5, 4, '#2a2235')
  stage.rect(x + 1, 21, 3, 1, '#fff3c4')
}
outline(stage, colour => !!colour, INK)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (stage.get(x, y)) scene.set(x, y, stage.get(x, y))
// The field in front
for (let y = DECK.front + 2; y < H; y++) for (let x = 0; x < W; x++) scene.set(x, y, mix('#2d1840', '#1a0f26', (y - DECK.front) / 40))
scene.write(assetPath(THEME, 'scene.png'))

// The ferris wheel: rim, spokes, and cars, to turn
const size = WHEEL.r * 2 + 1
const wheel = createCanvas(size, size, { alpha: true })
const c = WHEEL.r
for (let a = 0; a < 360; a += 0.5) {
  const r = a * Math.PI / 180
  wheel.set(Math.round(c + Math.cos(r) * (WHEEL.r - 4)), Math.round(c + Math.sin(r) * (WHEEL.r - 4)), frame)
  wheel.set(Math.round(c + Math.cos(r) * (WHEEL.r - 12)), Math.round(c + Math.sin(r) * (WHEEL.r - 12)), frame)
}
const CARS = ['#ff4d6d', '#ffd23f', '#4dd0ff', '#7dff6a', '#c86bff', '#ff9b3d', '#ff4d6d', '#4dd0ff']
CARS.forEach((colour, i) => {
  const r = i * Math.PI / 4
  wheel.line(c, c, Math.round(c + Math.cos(r) * (WHEEL.r - 4)), Math.round(c + Math.sin(r) * (WHEEL.r - 4)), frame)
  const x = Math.round(c + Math.cos(r) * (WHEEL.r - 3))
  const y = Math.round(c + Math.sin(r) * (WHEEL.r - 3))
  wheel.rect(x - 2, y - 2, 5, 4, colour)
  wheel.set(x - 1, y - 1, '#fff6c8')
})
disc(wheel, c + 0.5, c + 0.5, 3, '#ffd23f')
wheel.write(assetPath(THEME, 'wheel.png'))

// The crowd from behind, hands up, some waving glow sticks
const crowd = createCanvas(W, 48, { alpha: true })
const people = random(99)
const BODY = '#0f0818'
for (let x = -4; x < W + 8; x += 11 + Math.floor(people() * 6)) {
  const cy = 22 + Math.floor(people() * 8)
  const r = 6 + Math.floor(people() * 2)
  disc(crowd, x, cy, r, BODY)
  const ears = Math.floor(people() * 3)
  if (ears === 0) {
    polygon(crowd, [[x - r, cy - 1], [x - r + 2, cy - r - 4], [x - 1, cy - r + 1]], BODY)
    polygon(crowd, [[x + r, cy - 1], [x + r - 2, cy - r - 4], [x + 1, cy - r + 1]], BODY)
  } else if (ears === 1) {
    disc(crowd, x - r + 1, cy - r + 1, 3, BODY)
    disc(crowd, x + r - 1, cy - r + 1, 3, BODY)
  }
  crowd.rect(x - r - 3, cy + r - 2, r * 2 + 6, 48, BODY)
  if (people() < 0.45) {
    // An arm up, maybe with a glow stick
    const side = people() < 0.5 ? -1 : 1
    const hx = x + side * (r + 3)
    thick(crowd, x + side * r, cy + r, hx, cy - r - 6, BODY)
    disc(crowd, hx, cy - r - 7, 2, BODY)
    if (people() < 0.6) {
      const glow = FLAGS[Math.floor(people() * FLAGS.length)]
      thick(crowd, hx, cy - r - 9, hx + side * 2, cy - r - 16, glow)
    }
  }
}
for (let y = 1; y < 48; y++) {
  for (let x = 0; x < W; x++) {
    if (crowd.get(x, y) === BODY && !crowd.get(x, y - 1)) crowd.set(x, y, '#5a2f6a')
  }
}
crowd.write(assetPath(THEME, 'crowd.png'))
