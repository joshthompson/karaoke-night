/**
 * Draws the Valentine's card theme's pixel art, in extension/themes/valentines/assets/:
 *
 * - scene.png: an evening in the park, 320×180: a rosy sky with a pale moon
 *   and the first stars, the city's lit windows far off, a lamppost glowing
 *   on the left, a heart-shaped hedge on the right, and roses along the
 *   front. The middle's left fairly plain, for the card's sign.
 * - petals-far.png, petals-near.png: rose petals to tile and drift down over it
 * - heart.png: a little heart, for the hearts floating up and the ball
 * - heart-band.png: a headband with hearts on springs, for the singers' animals
 *
 *   node tools/themes/valentines/make-art.mjs
 */
import { assetPath, createCanvas, disc, gradient, mix, outline, polygon, random, shade, stars } from '../scene.mjs'

const THEME = 'valentines'
const W = 320
const H = 180
const INK = '#2a0a1c'

/** Where the lamp is, and the heart-shaped hedge */
export const LAMP = { x: 30, top: 62 }
export const HEDGE = { x: 288, y: 118, r: 26 }

const rand = random(214)
const scene = createCanvas(W, H)

// Sky: plum overhead, rose, then peach low down, a pale moon and the first stars
gradient(scene, [[0, '#2a0f3d'], [0.45, '#7a2a6e'], [0.8, '#d9577f'], [1, '#ffb08a']], 0, 128)
const moon = { x: 250, y: 28, r: 11 }
for (let y = 0; y < 70; y++) {
  for (let x = 190; x < W; x++) {
    const d = Math.hypot(x - moon.x, y - moon.y)
    if (d < moon.r + 16) scene.tint(x, y, '#ffd6e6', 0.3 * Math.min(1, 1 - (d - moon.r) / 16))
  }
}
disc(scene, moon.x, moon.y, moon.r, (x, y) => (Math.hypot(x - moon.x + 4, y - moon.y + 3) < 3 || Math.hypot(x - moon.x - 3, y - moon.y - 4) < 2 ? '#f6dfe6' : '#fff3f6'))
stars(scene, rand, {
  count: 70, top: 0, bottom: 62, colours: ['#ffffff', '#ffd6e6', '#ffe9b0'],
  skip: (x, y) => Math.hypot(x - moon.x, y - moon.y) < moon.r + 4,
})

/** A heart's inside, for (x, y) round (0, 0), about 1 across */
const inHeart = (x, y) => {
  const a = x * 1.2
  const b = -y * 1.2 + 0.25
  return (a * a + b * b - 1) ** 3 - a * a * b * b * b <= 0
}

// The city, far off: towers in the haze, windows lit warm
const skyline = x => 104 + 8 * Math.sin(x / 7.3) * Math.sin(x / 19) + (x % 23 < 9 ? -8 : 0) + (x % 41 < 6 ? -12 : 0)
const ground = x => 128 + 2 * Math.sin(x / 29 + 1) + Math.sin(x / 11)
for (let x = 0; x < W; x++) {
  const top = Math.round(skyline(Math.floor(x / 4) * 4))
  for (let y = top; y < Math.round(ground(x)); y++) scene.set(x, y, mix('#5b2457', '#4a1d4a', (y - top) / 26))
}
for (let i = 0; i < 90; i++) {
  const x = Math.floor(rand() * W / 3) * 3
  const y = Math.round(skyline(Math.floor(x / 4) * 4)) + 3 + Math.floor(rand() * 18)
  if (y < 128) scene.set(x, y, rand() < 0.3 ? '#ffd6a0' : '#ff9ec0')
}

// The park: grass, a path, darker towards us
for (let x = 0; x < W; x++) {
  for (let y = Math.round(ground(x)); y < H; y++) scene.set(x, y, mix('#3d6b3e', '#24432b', Math.min(1, (y - ground(x)) / 40)))
  scene.set(x, Math.round(ground(x)), '#5a8c4e')
}
polygon(scene, [[142, 129], [178, 129], [222, 180], [98, 180]], (x, y) => (rand() < 0.04 ? '#c9a68a' : mix('#e0c1a4', '#b88f74', (y - 129) / 51)))

// The heart-shaped hedge, on a little trunk in a pot
for (let y = HEDGE.y - HEDGE.r - 2; y < HEDGE.y + HEDGE.r; y++) {
  for (let x = HEDGE.x - HEDGE.r - 2; x < HEDGE.x + HEDGE.r + 2; x++) {
    if (!inHeart((x + 0.5 - HEDGE.x) / HEDGE.r, (y + 0.5 - HEDGE.y) / HEDGE.r)) continue
    const lit = x - HEDGE.x < (y - HEDGE.y) * -0.4 - 6
    scene.set(x, y, (x * 7 + y * 3) % 11 === 0 ? '#1e4a2a' : lit ? '#3f8a48' : '#2c6a39')
  }
}
outline(scene, (colour, x, y) => ['#1e4a2a', '#3f8a48', '#2c6a39'].includes(colour ?? '') && y < HEDGE.y + HEDGE.r, INK)
for (let i = 0; i < 9; i++) {
  // Roses in it
  const angle = i / 9 * Math.PI * 2
  const x = Math.round(HEDGE.x + Math.cos(angle) * HEDGE.r * 0.5)
  const y = Math.round(HEDGE.y - 4 + Math.sin(angle) * HEDGE.r * 0.4)
  scene.rect(x, y, 2, 2, '#e0234e')
  scene.set(x, y, '#ff6b8b')
}
scene.rect(HEDGE.x - 1, HEDGE.y + HEDGE.r - 8, 3, 14, '#5a3520')
polygon(scene, [[HEDGE.x - 9, HEDGE.y + HEDGE.r + 4], [HEDGE.x + 10, HEDGE.y + HEDGE.r + 4], [HEDGE.x + 7, HEDGE.y + HEDGE.r + 16], [HEDGE.x - 6, HEDGE.y + HEDGE.r + 16]], '#b5553a')
scene.rect(HEDGE.x - 10, HEDGE.y + HEDGE.r + 3, 21, 3, '#d16f4f')
outline(scene, (colour, x, y) => (colour === '#b5553a' || colour === '#d16f4f') && y > HEDGE.y, INK)

// The lamppost, its glow on the path and the grass
for (let y = 0; y < H; y++) {
  for (let x = 0; x < 90; x++) {
    const d = Math.hypot((x - LAMP.x) * 0.8, y - LAMP.top - 4)
    if (d < 46) scene.tint(x, y, '#ffd9a0', 0.32 * (1 - d / 46))
  }
}
scene.rect(LAMP.x - 1, LAMP.top + 8, 3, 104, '#2b1a2e')
scene.rect(LAMP.x - 3, LAMP.top + 108, 7, 4, '#2b1a2e')
scene.rect(LAMP.x - 2, LAMP.top + 30, 5, 2, '#2b1a2e')
polygon(scene, [[LAMP.x - 6, LAMP.top + 2], [LAMP.x + 7, LAMP.top + 2], [LAMP.x + 4, LAMP.top + 10], [LAMP.x - 3, LAMP.top + 10]], '#ffe7b0')
scene.rect(LAMP.x - 7, LAMP.top, 15, 2, '#2b1a2e')
scene.rect(LAMP.x - 3, LAMP.top - 3, 7, 3, '#2b1a2e')
scene.set(LAMP.x, LAMP.top - 4, '#2b1a2e')
scene.rect(LAMP.x - 4, LAMP.top + 10, 9, 1, '#2b1a2e')
scene.line(LAMP.x - 4, LAMP.top + 4, LAMP.x + 4, LAMP.top + 4, '#fff6dc')

// Roses along the front, in a dark hedge that slopes down into the grass
// before the path, either side, with a darker edge along its top
const front = x => 158 + 3 * Math.sin(x / 9) + 2 * Math.sin(x / 4.3)
const hedgeTop = x => front(x) + 1.1 * (x < W / 2 ? Math.max(0, x - 66) : Math.max(0, 254 - x))
for (let x = 0; x < W; x++) {
  const top = Math.round(hedgeTop(x))
  for (let y = top; y < H; y++) scene.set(x, y, y === top ? '#163a22' : (x + y) % 5 === 0 ? '#163a22' : '#1f4a2b')
}
for (let i = 0; i < 46; i++) {
  const x = Math.floor(rand() * W)
  const y = Math.round(hedgeTop(x + 1)) + 2 + Math.floor(rand() * 14)
  if (y > H - 3) continue
  const colour = rand() < 0.75 ? '#d61f4a' : '#ff8fb0'
  scene.rect(x, y, 3, 2, colour)
  scene.set(x + 1, y, shade(colour, 1.35))
  scene.set(x + 1, y + 1, shade(colour, 0.7))
}

scene.write(assetPath(THEME, 'scene.png'))

// Rose petals to tile: small far ones, bigger near ones
for (const [name, count, big, seed] of [['petals-far.png', 12, false, 7], ['petals-near.png', 5, true, 11]]) {
  const tile = createCanvas(160, 90, { alpha: true })
  const petals = random(seed)
  for (let i = 0; i < count; i++) {
    const x = Math.floor(petals() * 156)
    const y = Math.floor(petals() * 87)
    const colour = petals() < 0.7 ? '#e8325f' : '#ff9ab5'
    if (big) {
      tile.rect(x, y, 3, 2, colour)
      tile.set(x + 1, y + 2, colour)
      tile.set(x, y, shade(colour, 1.3))
    } else {
      tile.rect(x, y, 2, 1, colour)
    }
  }
  tile.write(assetPath(THEME, name))
}

// A little heart, 9×8
const HEART = [
  '.KK...KK.',
  'KRRK.KRRK',
  'KRWRKRRRK',
  'KRRRRRRDK',
  '.KRRRRDK.',
  '..KRRDK..',
  '...KDK...',
  '....K....',
]
const HEART_COLOURS = { K: INK, R: '#ff3d6e', D: '#c41a4a', W: '#ffd0dc' }
const heart = createCanvas(HEART[0].length, HEART.length, { alpha: true })
HEART.forEach((row, y) => [...row].forEach((char, x) => HEART_COLOURS[char] && heart.set(x, y, HEART_COLOURS[char])))
heart.write(assetPath(THEME, 'heart.png'))

// A headband with two hearts on springs, 17×10
const BAND = [
  '.KK.KK.....KK.KK.',
  'KRRKRRK...KRRKRRK',
  'KRWRRRK...KRWRRRK',
  '.KRRRK.....KRRRK.',
  '..KRK.......KRK..',
  '...K.........K...',
  '...S.........S...',
  '....S.......S....',
  '.KKKKKKKKKKKKKKK.',
  'KPPPPPPPPPPPPPPPK',
]
const BAND_COLOURS = { K: INK, R: '#ff3d6e', W: '#ffd0dc', S: '#cfc6d8', P: '#ff7aa8' }
const band = createCanvas(BAND[0].length, BAND.length, { alpha: true })
BAND.forEach((row, y) => [...row].forEach((char, x) => BAND_COLOURS[char] && band.set(x, y, BAND_COLOURS[char])))
band.write(assetPath(THEME, 'heart-band.png'))
