/**
 * Draws the Pride card theme's pixel art, in extension/themes/pride/assets/:
 *
 * - scene.png: a street party at sunset, 320×180: a rainbow arching over
 *   the street, out from behind the houses either side, bunting strung
 *   between them, the crowd far off down the street, and in front a parade
 *   float's deck, in rainbow stripes, for the singers. The middle's left
 *   fairly plain, for the card's sign.
 * - flag-rainbow.png, flag-trans.png: the flags hanging off the houses,
 *   three frames side by side, each waving a little further along (and
 *   -still.png, the first on its own, for the playlists' cover)
 * - hand-flags.png: little flags on sticks, for the singers to wave: the
 *   rainbow, trans, bisexual, pansexual, non-binary and lesbian flags, side
 *   by side
 * - balloons.png: balloons in the rainbow's six colours, side by side
 * - confetti-far.png, confetti-near.png: confetti to tile and fall over it
 * - heart.png: a little rainbow heart, the ball that bounces along the song
 * - crowd-left.png, crowd-right.png: animals at the front, either side of
 *   the float, cheering, flags up
 *
 *   node tools/themes/pride/make-art.mjs
 */
import { PixelAnimals } from '../../../extension/scripts/pixel-animals.mjs'
import { assetPath, createCanvas, disc, gradient, mix, outline, polygon, random, shade, stars } from '../scene.mjs'

const THEME = 'pride'
const W = 320
const H = 180
const INK = '#231433'

/** The rainbow flag's six colours, top to bottom */
export const RAINBOW = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787']
/** Brighter ones, for things in the evening light (balloons, the arch) */
const BRIGHT = ['#ff4b4b', '#ffa531', '#ffe93b', '#3ec95a', '#3d8bff', '#b04cd9']

const FLAGS = {
  rainbow: RAINBOW,
  trans: ['#5bcefa', '#f5a9b8', '#ffffff', '#f5a9b8', '#5bcefa'],
  bi: ['#d60270', '#d60270', '#9b4f96', '#0038a8', '#0038a8'],
  pan: ['#ff218c', '#ffd800', '#21b1ff'],
  nonbinary: ['#fcf434', '#ffffff', '#9c59d1', '#2c2c2c'],
  lesbian: ['#d52d00', '#ff9a56', '#ffffff', '#d362a4', '#a30262'],
}

/** Where the flags hang off the houses (their poles' ends), for theme.css */
export const POLES = { left: { x: 36, y: 46 }, right: { x: 284, y: 58 } }

const rand = random(628)
const scene = createCanvas(W, H)

/* The sky: dusk blue overhead, through violet and pink, to gold low down,
   the first stars up top */
gradient(scene, [[0, '#2b2466'], [0.35, '#6b3a9a'], [0.65, '#e0628f'], [0.85, '#ff9f6b'], [1, '#ffd38a']], 0, 128)
stars(scene, rand, { count: 40, top: 0, bottom: 34, colours: ['#ffffff', '#ffe9f4', '#d9e4ff'] })

/* The rainbow, arching over the street, seen through the evening's glow
   (the sky shows through it a little) */
const ARC = { x: 160, y: 142, r: 124, band: 4 }
for (let y = 0; y < 132; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - ARC.x, (y + 0.5 - ARC.y) * 1.08)
    const band = Math.floor((ARC.r - d) / ARC.band)
    if (band >= 0 && band < 6) scene.tint(x, y, BRIGHT[band], 0.72)
    // (A soft glow just outside it)
    else if (band === -1) scene.tint(x, y, '#fff2c4', 0.18)
  }
}

/* Down the street, far off: houses' rooftops in the haze, windows lit, and
   the crowd, flags up */
const far = x => 112 + 6 * Math.sin(x / 9.1) * Math.sin(x / 23) + (x % 26 < 10 ? -7 : 0) + (x % 37 < 5 ? -9 : 0)
for (let x = 40; x < 280; x++) {
  const top = Math.round(far(Math.floor(x / 5) * 5))
  for (let y = top; y < 130; y++) scene.set(x, y, mix('#7d3f86', '#5e2d6e', (y - top) / 22))
}
for (let i = 0; i < 60; i++) {
  const x = 40 + Math.floor(rand() * 80) * 3
  const y = Math.round(far(Math.floor(x / 5) * 5)) + 3 + Math.floor(rand() * 10)
  if (y < 124 && x < 280) scene.set(x, y, rand() < 0.5 ? '#ffd9a0' : '#ffb3cf')
}
// The crowd: a row of animals' heads (ears up) and shoulders, a few small
// flags held up
const SKIN_FAR = ['#3b2440', '#4a2c4f', '#5a3658']
for (let x = 40; x < 280; x += 4) {
  const top = 124 + Math.floor(rand() * 3)
  const colour = SKIN_FAR[Math.floor(rand() * SKIN_FAR.length)]
  scene.rect(x, top, 3, 3, colour)
  scene.set(x, top - 1, colour)
  scene.set(x + 2, top - 1, colour)
  scene.rect(x - 1, top + 3, 5, 6, colour)
  if (rand() < 0.22) {
    const flag = Object.values(FLAGS)[Math.floor(rand() * 6)]
    scene.line(x + 3, top - 6, x + 3, top + 2, '#2b1a36')
    flag.forEach((stripe, row) => scene.rect(x + 4, top - 6 + Math.floor(row * 4 / flag.length), 4, 1, shade(stripe, 0.85)))
  }
}

/* The street: pavement and road, darker towards us, lit by the sunset */
for (let x = 0; x < W; x++) {
  for (let y = 130; y < H; y++) scene.set(x, y, mix('#8a5a7a', '#3e2846', Math.min(1, (y - 130) / 40)))
}
// The road's markings, in perspective, towards the middle
for (let y = 132; y < H; y += 7) {
  const half = (y - 130) * 0.9
  scene.rect(Math.round(160 - 1 - half * 0.04), y, Math.max(2, Math.round(2 + half * 0.08)), Math.min(3, 1 + Math.floor((y - 130) / 14)), '#c9a0b8')
}
// Kerbs, out from the houses
for (let y = 130; y < H; y++) {
  const spread = (y - 130) * 2.2
  scene.set(Math.round(48 - spread), y, '#b88aa5')
  scene.set(Math.round(272 + spread), y, '#b88aa5')
}

/* The houses either side: brick, with tall lit windows, a door, a cornice,
   a flagpole out from each (the flags are drawn on the card) */
function house(left, width, top, brick, trim) {
  for (let y = top; y < 134; y++) {
    for (let x = left; x < left + width; x++) {
      const course = Math.floor(y / 3)
      const mortar = y % 3 === 0 || (x + (course % 2) * 3) % 6 === 0
      scene.set(x, y, mortar ? shade(brick, 0.82) : brick)
    }
  }
  // Cornice, and a lighter sill under each row of windows
  scene.rect(left, top, width, 3, trim)
  scene.rect(left, top + 3, width, 1, shade(trim, 0.7))
  for (let row = 0; row < 3; row++) {
    const y = top + 10 + row * 26
    for (let col = 0; col < 2; col++) {
      const x = left + 6 + col * Math.floor((width - 12) / 2)
      const lit = (row + col + left) % 3 !== 1
      scene.rect(x - 1, y - 1, 10, 17, shade(trim, 0.8))
      scene.rect(x, y, 8, 15, lit ? '#ffd88a' : '#3b2a52')
      if (lit) scene.rect(x, y, 8, 4, '#ffe9b8')
      scene.rect(x + 3, y, 1, 15, shade(trim, 0.8))
      scene.rect(x, y + 6, 8, 1, shade(trim, 0.8))
      scene.rect(x - 2, y + 15, 12, 2, trim)
    }
  }
}
house(-2, 46, 22, '#a8483f', '#f2d6b3')
house(276, 46, 34, '#6c4a8f', '#e9dcf2')
outline(scene, (colour, x, y) => y < 134 && (x < 44 || x >= 276) && y >= 22 && colour !== null && (x < 44 ? y >= 22 : y >= 34), INK)

// The flagpoles, out from the houses at an angle
for (let i = 0; i < 12; i++) {
  scene.rect(POLES.left.x - 10 + i, POLES.left.y + 6 - Math.round(i / 2), 2, 1, '#3a2b45')
  scene.rect(POLES.right.x + 10 - i, POLES.right.y + 6 - Math.round(i / 2), 2, 1, '#3a2b45')
}
disc(scene, POLES.left.x + 1.5, POLES.left.y + 0.5, 1.5, '#ffd84a')
disc(scene, POLES.right.x - 0.5, POLES.right.y + 0.5, 1.5, '#ffd84a')

/* Bunting, strung between poles on the houses' roofs, sagging, little
   flags in the rainbow's colours, in turn */
for (const [x, roof] of [[39, 22], [280, 34]]) {
  scene.rect(x - 1, 9, 3, roof - 9, INK)
  scene.rect(x, 9, 1, roof - 9, '#c9b8d6')
  scene.rect(x - 2, roof - 2, 5, 2, INK)
  disc(scene, x + 0.5, 8, 2, (px, py, distance) => (distance > 0.7 ? INK : px === x && py === 7 ? '#fff4c0' : '#ffd84a'))
}
const string = x => 10 + 10 * Math.sin(Math.PI * (x - 40) / 240)
for (let x = 41; x < 280; x++) scene.set(x, Math.round(string(x)), '#f3e6ff')
for (let x = 44, i = 0; x < 278; x += 8, i++) {
  const y = Math.round(string(x + 3)) + 1
  polygon(scene, [[x, y], [x + 7, y], [x + 3.5, y + 7]], BRIGHT[i % 6])
  scene.set(x + 3, y + 1, shade(BRIGHT[i % 6], 1.25))
}

/* The float's deck, across the front, its side in rainbow stripes */
scene.rect(0, 174, W, 1, INK)
RAINBOW.forEach((colour, row) => scene.rect(0, 175 + row, W, 1, colour))
for (let x = 6; x < W; x += 16) scene.rect(x, 175, 1, 5, shade(RAINBOW[0], 0.6))

scene.write(assetPath(THEME, 'scene.png'))

/* The flags hanging off the houses: three frames, side by side, each
   waving further along (the edge by the pole stays put) */
function wavingFlag(name, stripes, width, height) {
  const frames = 3
  // (Each frame a pixel wider either side, and three taller top and bottom,
  // than the flag: room for it to wave, and for its outline)
  const [cell, tall] = [width + 2, height + 6]
  const sheet = createCanvas(cell * frames, tall, { alpha: true })
  for (let frame = 0; frame < frames; frame++) {
    for (let x = 0; x < width; x++) {
      const lift = Math.round(1.6 * Math.sin(x / 3.2 - frame * Math.PI * 2 / frames) * (x / width))
      const light = 1 + 0.12 * Math.cos(x / 3.2 - frame * Math.PI * 2 / frames)
      for (let y = 0; y < height; y++) {
        const stripe = stripes[Math.floor(y * stripes.length / height)]
        sheet.set(frame * cell + 1 + x, y + 3 + lift, shade(stripe, light))
      }
    }
  }
  outline(sheet, colour => colour !== null && colour !== INK, INK)
  sheet.write(assetPath(THEME, name))
  // (Its first frame on its own, for the playlists' cover, which can't crop)
  const still = createCanvas(cell, tall, { alpha: true })
  for (let y = 0; y < tall; y++) {
    for (let x = 0; x < cell; x++) {
      const colour = sheet.get(x, y)
      if (colour) still.set(x, y, colour)
    }
  }
  still.write(assetPath(THEME, name.replace('.png', '-still.png')))
}
wavingFlag('flag-rainbow.png', RAINBOW, 22, 15)
wavingFlag('flag-trans.png', FLAGS.trans, 22, 15)

/* Little flags on sticks, 10×16 each, for the singers: the stick, and the
   flag at its top */
const hand = createCanvas(10 * 6, 16, { alpha: true })
Object.values(FLAGS).forEach((stripes, i) => {
  const left = i * 10
  hand.rect(left + 1, 1, 1, 15, '#7a4a2a')
  hand.set(left + 1, 0, '#ffd84a')
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 7; x++) hand.set(left + 2 + x, 1 + y, stripes[Math.floor(y * stripes.length / 6)])
  }
})
outline(hand, colour => colour !== null && colour !== INK, INK)
hand.write(assetPath(THEME, 'hand-flags.png'))

/* Balloons, 10×16 each, in the rainbow's colours: a shine, a knot, a
   string, and a pixel's room round each for its outline */
const balloons = createCanvas(10 * 6, 16, { alpha: true })
BRIGHT.forEach((colour, i) => {
  const cx = i * 10 + 5
  for (let y = 1; y < 11; y++) {
    for (let x = i * 10 + 1; x < i * 10 + 9; x++) {
      const d = Math.hypot((x + 0.5 - cx) / 3.8, (y + 0.5 - 6) / 4.8)
      if (d <= 1) balloons.set(x, y, d < 0.7 ? colour : shade(colour, 0.8))
    }
  }
  balloons.set(cx - 2, 2, '#ffffff')
  balloons.set(cx - 2, 3, mix(colour, '#ffffff', 0.6))
  balloons.set(cx - 1, 2, mix(colour, '#ffffff', 0.6))
  balloons.rect(cx - 1, 11, 2, 1, shade(colour, 0.7))
})
outline(balloons, colour => colour !== null && colour !== INK, INK)
BRIGHT.forEach((_, i) => {
  const cx = i * 10 + 5
  for (let y = 13; y < 16; y++) balloons.set(cx + (y % 2 ? 0 : -1), y, '#f3e6ff')
})
balloons.write(assetPath(THEME, 'balloons.png'))

/* Confetti to tile: small far bits, bigger near ones, in every colour */
for (const [name, count, big, seed] of [['confetti-far.png', 16, false, 6], ['confetti-near.png', 7, true, 28]]) {
  const tile = createCanvas(160, 90, { alpha: true })
  const bits = random(seed)
  for (let i = 0; i < count; i++) {
    const x = Math.floor(bits() * 156)
    const y = Math.floor(bits() * 86)
    const colour = [...BRIGHT, '#ffffff', '#ff9ad5'][Math.floor(bits() * 8)]
    if (big) {
      if (bits() < 0.5) tile.rect(x, y, 3, 2, colour)
      else tile.rect(x, y, 2, 3, colour)
      tile.set(x, y, shade(colour, 1.3))
    } else {
      tile.rect(x, y, bits() < 0.5 ? 2 : 1, 1, colour)
    }
  }
  tile.write(assetPath(THEME, name))
}

/* A little heart, 9×8, in rainbow stripes */
const HEART = [
  '.KK...KK.',
  'K11K.K11K',
  'K2W22222K',
  'K3333333K',
  '.K44444K.',
  '..K555K..',
  '...K6K...',
  '....K....',
]
const heart = createCanvas(HEART[0].length, HEART.length, { alpha: true })
HEART.forEach((row, y) => [...row].forEach((char, x) => {
  const colour = char === 'K' ? INK : char === 'W' ? '#ffffff' : /\d/.test(char) ? BRIGHT[Number(char) - 1] : null
  if (colour) heart.set(x, y, colour)
}))
heart.write(assetPath(THEME, 'heart.png'))

/* The crowd at the front, either side of the float: the singers' sort of
   animals (from PixelAnimals), standing, cheering, flags up behind them. Two
   pictures, to bob in turn. */
function crowd(name, from, to, seed) {
  const picture = createCanvas(W, 44, { alpha: true })
  const people = random(seed)
  const places = []
  for (let x = from; x < to; x += 16 + Math.floor(people() * 3)) {
    // (All standing at the bottom, feet on its last row: none floating)
    places.push({ x, top: 44 - PixelAnimals.STANDING_HEIGHT, animal: Math.floor(people() * 100000), flag: people() < 0.7 && Math.floor(people() * 6) })
  }
  // The flags first, so their sticks go down behind the animals
  for (const { x, top, flag } of places) {
    if (flag === false) continue
    const stripes = Object.values(FLAGS)[flag]
    const stick = x + (flag % 2 ? 3 : 16)
    picture.rect(stick, top - 8, 1, 22, '#7a4a2a')
    for (let y = 0; y < 6; y++) {
      for (let dx = 0; dx < 9; dx++) picture.set(stick + 1 + dx, top - 8 + y, stripes[Math.floor(y * stripes.length / 6)])
    }
  }
  outline(picture, colour => colour !== null && colour !== INK, INK)
  // Whole, standing up (as the singers are), their shirts and legs below them
  for (const { x, top, animal } of places) {
    PixelAnimals.standingPixels(animal).forEach((colour, i) => {
      if (colour) picture.set(x + i % PixelAnimals.SIZE, top + Math.floor(i / PixelAnimals.SIZE), colour)
    })
  }
  picture.write(assetPath(THEME, name))
}
crowd('crowd-left.png', -6, 22, 3)
crowd('crowd-right.png', 188, 320, 17)
