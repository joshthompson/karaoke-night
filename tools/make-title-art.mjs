/**
 * Draws the background for the Player's intro title card,
 * extension/assets/title-card.png: an old-school karaoke video. A striped sun sets
 * behind the city and a neon grid runs off to the horizon. The pixel animals
 * watching from the front are a picture of their own,
 * extension/assets/title-card-audience.png, so they can sit in front of the
 * card's neon frame (see .ytkn-title-card in youtube.css).
 *
 * Tiny (192x108, one pixel per art pixel): show it with
 * image-rendering: pixelated.
 *
 *   node tools/make-title-art.mjs
 */
import { createCanvas, dither } from './pixel-canvas.mjs'

const WIDTH = 192
const HEIGHT = 108
const HORIZON = 66

/** The same animals as the setup art and the stage */
const AUDIENCE = [446, 390, 22, 913, 172, 57, 446, 390, 22]

const canvas = createCanvas(WIDTH, HEIGHT)

/**
 * A smooth fade through a list of colours, dithered between neighbours
 * @param {string[]} stops
 * @param {number} amount 0 to 1
 */
function fade(stops, amount, x, y) {
  const position = Math.min(amount, 0.9999) * (stops.length - 1)
  const index = Math.floor(position)
  return dither(x, y, position - index) ? stops[index + 1] : stops[index]
}

// Sky: night at the top, glowing pink at the horizon
const SKY = ['#0d0520', '#1a0a3a', '#341257', '#5c1a6e', '#a3266f', '#ff5c86']
for (let y = 0; y < HORIZON; y++) {
  for (let x = 0; x < WIDTH; x++) canvas.set(x, y, fade(SKY, (y / HORIZON) ** 1.3, x, y))
}

// Stars, only where it's dark enough to see them
let seed = 11
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (let i = 0; i < 70; i++) {
  const x = Math.floor(random() * WIDTH)
  const y = Math.floor(random() ** 1.6 * HORIZON * 0.6)
  const bright = random() < 0.25
  canvas.set(x, y, bright ? '#ffffff' : '#b9a8ff')
  if (bright && random() < 0.5) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) canvas.tint(x + dx, y + dy, '#b9a8ff', 0.6)
  }
}

// The sun: yellow to pink, with stripes cut out of its lower half
const SUN_X = WIDTH / 2
const SUN_RADIUS = 30
const SUN = ['#fff4a3', '#ffe066', '#ffb35c', '#ff7a7a', '#ff4f9a']
/** Rows above the horizon that are gaps between the sun's stripes */
const SUN_STRIPES = new Set([1, 2, 3, 6, 7, 8, 11, 12, 15, 16, 19, 23])
for (let y = HORIZON - SUN_RADIUS; y < HORIZON; y++) {
  const fromTop = (y - (HORIZON - SUN_RADIUS)) / SUN_RADIUS
  // Stripes across its lower half, thicker towards the horizon
  const stripe = SUN_STRIPES.has(HORIZON - y)
  for (let x = 0; x < WIDTH; x++) {
    const dx = x + 0.5 - SUN_X
    const dy = y + 0.5 - HORIZON
    const distance = Math.hypot(dx, dy)
    if (distance <= SUN_RADIUS && !stripe) canvas.set(x, y, fade(SUN, fromTop, x, y))
    // A soft glow around it
    else if (distance <= SUN_RADIUS + 10) canvas.tint(x, y, '#ff7ab0', 0.25 * (1 - (distance - SUN_RADIUS) / 10))
  }
}

// The city in front of the sun, with a few lit windows
const CITY = '#22093a'
let x = 0
while (x < WIDTH) {
  const width = 6 + Math.floor(random() * 10)
  const nearMiddle = Math.abs(x + width / 2 - SUN_X) < SUN_RADIUS
  // Low in front of the sun, so its stripes show
  const height = Math.floor(nearMiddle ? 2 + random() * 3 : 8 + random() * 16)
  canvas.rect(x, HORIZON - height, width, height, CITY)
  for (let wy = HORIZON - height + 2; wy < HORIZON - 1; wy += 3) {
    for (let wx = x + 1; wx < x + width - 1; wx += 2) {
      if (random() < 0.22) canvas.set(wx, wy, random() < 0.5 ? '#ffe066' : '#ff8fc7')
    }
  }
  x += width + (random() < 0.3 ? 2 : 0)
}

// Floor: dark, with a neon grid running off to the horizon
const FLOOR = ['#2a0b45', '#14062a', '#0b0418']
for (let y = HORIZON; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) canvas.set(x, y, fade(FLOOR, (y - HORIZON) / (HEIGHT - HORIZON), x, y))
}
// The sun's reflection, broken up on the floor
for (let y = HORIZON + 1; y < HORIZON + 14; y += 2) {
  const half = Math.round((SUN_RADIUS - (y - HORIZON) * 1.6) * 0.8)
  for (let dx = -half; dx <= half; dx++) canvas.tint(Math.round(SUN_X + dx), y, '#ff7ab0', 0.45)
}
// Lines across, closer together towards the horizon
for (let i = 1; i < 12; i++) {
  const y = Math.round(HORIZON + (HEIGHT - HORIZON) * (i / 11) ** 2)
  for (let x = 0; x < WIDTH; x++) canvas.tint(x, y, '#ff3fb4', 0.75)
}
// Lines running away from us, meeting at the middle of the horizon
for (let i = -12; i <= 12; i++) {
  const x0 = SUN_X + i * 4
  const x1 = SUN_X + i * 26
  const steps = HEIGHT - HORIZON
  for (let step = 0; step <= steps; step++) {
    const y = HORIZON + step
    canvas.tint(Math.round(x0 + (x1 - x0) * step / steps), y, '#6fe3ff', 0.7)
  }
}
canvas.rect(0, HORIZON, WIDTH, 1, '#ff8fc7')

canvas.write(new URL('../extension/assets/title-card.png', import.meta.url))

// The audience, from behind, along the bottom: the same size as the
// background, clear everywhere else, so the two line up
const audience = createCanvas(WIDTH, HEIGHT, { alpha: true })
const SPACING = WIDTH / AUDIENCE.length
AUDIENCE.forEach((seed, i) => {
  const left = Math.round(i * SPACING + (SPACING - 20) / 2 + (i % 2 ? 2 : -2))
  audience.fromBehind(seed, left, HEIGHT - 16 + (i % 2), { dark: 0.45 })
})
audience.write(new URL('../extension/assets/title-card-audience.png', import.meta.url))
