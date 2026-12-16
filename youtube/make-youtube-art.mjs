/**
 * Draws the YouTube channel's pictures:
 *
 * - youtube/channel-icon.png, 800x800: the extension's pixel microphone on
 *   its purple, filling the square. YouTube shows it in a circle, so the art
 *   keeps well inside one.
 * - youtube/channel-banner.png, 2560x1440: the title card's synthwave night
 *   (a disco ball, spotlights, a setting sun and the neon grid) with a line
 *   of pixel animals singing, and a neon sign with the logo and name in the
 *   middle. Everything that matters is in YouTube's safe area, the middle
 *   1546x423, the only part phones show (see SAFE).
 * - youtube/video-watermark.png, 150x150: the extension's logo, rounded
 *   square and all, see-through around it, for the corner of every video
 *
 * The banner's art is 320x180, one pixel per art pixel, and blown up 8 times
 * in banner.html, which adds the sign; headless Chrome takes the picture.
 * It needs Google Chrome (or set CHROME to another Chrome or Chromium).
 *
 *   node youtube/make-youtube-art.mjs
 */
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createCanvas, dither, hex, rgb } from '../tools/pixel-canvas.mjs'
import { LOGO_PIXELS } from '../extension/scripts/svg.mjs'
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** The logo's colours (as in tools/make-icons.mjs) */
const SQUARE_TOP = '#6a2fb5'
const SQUARE_BOTTOM = '#3a1873'
const LOGO_COLOURS = { m: '#ece6f7', h: '#ffffff', d: '#a99cc9', g: '#5b4a85', b: '#ff5c86', s: '#ffe066' }

/** Mixes two '#rrggbb' colours */
const mix = (from, to, amount) => hex(rgb(from).map((value, i) => value + (rgb(to)[i] - value) * amount))

// --- The channel icon ------------------------------------------------------

/**
 * The logo's art without its rounded square, on a grid GRID art pixels wide,
 * the purple fading top to bottom a row at a time, as the icon does
 */
function drawIcon() {
  const GRID = 20
  const SCALE = 40
  const offset = (GRID - LOGO_PIXELS.length) / 2
  const icon = createCanvas(GRID * SCALE, GRID * SCALE)
  for (let y = 0; y < GRID; y++) {
    const square = mix(SQUARE_TOP, SQUARE_BOTTOM, y / (GRID - 1))
    for (let x = 0; x < GRID; x++) {
      const character = LOGO_PIXELS[y - offset]?.[x - offset]
      const colour = LOGO_COLOURS[character] ?? square
      icon.rect(x * SCALE, y * SCALE, SCALE, SCALE, colour)
    }
  }
  icon.write(new URL('channel-icon.png', import.meta.url))
}

// --- The video watermark ----------------------------------------------------

/**
 * The whole logo, rounded square and all, see-through around it: 9 image
 * pixels per art pixel (144), with 3 clear pixels around it to make 150
 */
function drawWatermark() {
  const SIZE = 150
  const SCALE = 9
  const padding = (SIZE - LOGO_PIXELS.length * SCALE) / 2
  const watermark = createCanvas(SIZE, SIZE, { alpha: true })
  LOGO_PIXELS.forEach((row, y) => {
    const square = mix(SQUARE_TOP, SQUARE_BOTTOM, y / (LOGO_PIXELS.length - 1))
    ;[...row].forEach((character, x) => {
      if (character === '.') return
      watermark.rect(padding + x * SCALE, padding + y * SCALE, SCALE, SCALE, LOGO_COLOURS[character] ?? square)
    })
  })
  watermark.write(new URL('video-watermark.png', import.meta.url))
}

// --- The banner's art --------------------------------------------------------

const WIDTH = 320
const HEIGHT = 180
const HORIZON = 104
/** Art pixels per screen pixel in the banner */
const SCALE = 8

/**
 * The part of the banner every screen shows, in art pixels: YouTube's
 * 1546x423 in the middle of 2560x1440
 */
const SAFE = { left: 64, right: 256, top: 64, bottom: 116 }

/**
 * The singers, left to right, either side of the sign. The inner two are in
 * the safe area; the rest only show on wider screens.
 */
const SINGERS = [
  { seed: 915, x: -6 }, // penguin, reggae
  { seed: 286, x: 18 }, // monkey, reggae
  { seed: 22, x: 42 }, // frog, country
  { seed: 446, x: 68 }, // bear, disco
  { seed: 390, x: 232 }, // bunny, pop
  { seed: 172, x: 258 }, // cat, rock
  { seed: 471, x: 282 }, // lion, '80s
  { seed: 397, x: 306 }, // fox, disco
]
/** Where the singers' feet are */
const FLOOR = SAFE.bottom - 2

/**
 * @param {ReturnType<typeof createCanvas>} canvas
 */
function drawBanner(canvas) {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647

  /** A smooth fade through a list of colours, dithered between neighbours */
  const fade = (stops, amount, x, y) => {
    const position = Math.min(Math.max(amount, 0), 0.9999) * (stops.length - 1)
    const index = Math.floor(position)
    return dither(x, y, position - index) ? stops[index + 1] : stops[index]
  }

  // Sky: night at the top, glowing pink at the horizon
  const SKY = ['#0d0520', '#140832', '#1f0b45', '#341257', '#5c1a6e', '#a3266f', '#ff5c86']
  for (let y = 0; y < HORIZON; y++) {
    for (let x = 0; x < WIDTH; x++) canvas.set(x, y, fade(SKY, (y / HORIZON) ** 1.5, x, y))
  }

  // Stars, where it's dark enough to see them
  for (let i = 0; i < 190; i++) {
    const x = Math.floor(random() * WIDTH)
    const y = Math.floor(random() ** 1.4 * HORIZON * 0.75)
    const bright = random() < 0.2
    canvas.set(x, y, bright ? '#ffffff' : '#b9a8ff')
    if (bright && random() < 0.6) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) canvas.tint(x + dx, y + dy, '#b9a8ff', 0.6)
    }
  }

  // Spotlights from above, sweeping down to the singers
  const BEAMS = [
    { top: 96, bottom: 20, colour: '#ff7ad9' },
    { top: 120, bottom: 78, colour: '#7ad7ff' },
    { top: 200, bottom: 242, colour: '#ffe066' },
    { top: 224, bottom: 300, colour: '#ff7ad9' },
  ]
  for (const { top, bottom, colour } of BEAMS) {
    for (let y = 0; y < FLOOR; y++) {
      const along = y / FLOOR
      const centre = top + (bottom - top) * along
      const half = 1.5 + 11 * along
      for (let x = Math.ceil(centre - half); x <= Math.floor(centre + half); x++) {
        // (Softer at the edges)
        const edge = Math.abs(x - centre) > half - 2
        canvas.tint(x, y, colour, edge ? 0.07 : 0.14)
      }
    }
  }

  // The sun, yellow to pink, with stripes cut out of its lower half. Mostly
  // behind the sign: its top shows over it.
  const SUN_X = WIDTH / 2
  const SUN_RADIUS = 50
  const SUN = ['#fff4a3', '#ffe066', '#ffb35c', '#ff7a7a', '#ff4f9a']
  for (let y = HORIZON - SUN_RADIUS - 14; y < HORIZON; y++) {
    const fromTop = (y - (HORIZON - SUN_RADIUS)) / SUN_RADIUS
    const up = HORIZON - y
    // Gaps between its stripes, wider towards the horizon
    const stripe = up < SUN_RADIUS * 0.55 && up % Math.max(3, Math.round(up / 4)) < Math.max(1, 3 - Math.floor(up / 10))
    for (let x = 0; x < WIDTH; x++) {
      const distance = Math.hypot(x + 0.5 - SUN_X, y + 0.5 - HORIZON)
      if (distance <= SUN_RADIUS && !stripe) canvas.set(x, y, fade(SUN, fromTop, x, y))
      else if (distance <= SUN_RADIUS + 14) canvas.tint(x, y, '#ff7ab0', 0.3 * (1 - (distance - SUN_RADIUS) / 14))
    }
  }

  // The city in front of the sun, with a few lit windows
  const CITY = '#22093a'
  let x = 0
  while (x < WIDTH) {
    const width = 6 + Math.floor(random() * 12)
    const nearMiddle = Math.abs(x + width / 2 - SUN_X) < SUN_RADIUS - 6
    const height = Math.floor(nearMiddle ? 2 + random() * 4 : 8 + random() * 22)
    canvas.rect(x, HORIZON - height, width, height, CITY)
    for (let wy = HORIZON - height + 2; wy < HORIZON - 1; wy += 3) {
      for (let wx = x + 1; wx < x + width - 1; wx += 2) {
        if (random() < 0.22) canvas.set(wx, wy, random() < 0.5 ? '#ffe066' : '#ff8fc7')
      }
    }
    x += width + (random() < 0.3 ? 2 : 0)
  }

  // The floor: dark, with a neon grid running off to the horizon
  const GROUND = ['#2a0b45', '#14062a', '#0b0418']
  for (let y = HORIZON; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) canvas.set(x, y, fade(GROUND, (y - HORIZON) / (HEIGHT - HORIZON), x, y))
  }
  // The sun's reflection, broken up on the floor
  for (let y = HORIZON + 1; y < HORIZON + 20; y += 2) {
    const half = Math.round((SUN_RADIUS - (y - HORIZON) * 1.8) * 0.8)
    for (let dx = -half; dx <= half; dx++) canvas.tint(Math.round(SUN_X + dx), y, '#ff7ab0', 0.4)
  }
  // Lines across, closer together towards the horizon
  for (let i = 1; i < 16; i++) {
    const y = Math.round(HORIZON + (HEIGHT - HORIZON) * (i / 15) ** 2)
    for (let x = 0; x < WIDTH; x++) canvas.tint(x, y, '#ff3fb4', 0.75)
  }
  // Lines running away from us, meeting in the middle of the horizon
  for (let i = -20; i <= 20; i++) {
    const [x0, x1] = [SUN_X + i * 4, SUN_X + i * 30]
    const steps = HEIGHT - HORIZON
    for (let step = 0; step <= steps; step++) {
      canvas.tint(Math.round(x0 + (x1 - x0) * step / steps), HORIZON + step, '#6fe3ff', 0.7)
    }
  }
  canvas.rect(0, HORIZON, WIDTH, 1, '#ff8fc7')

  // A disco ball hanging over the middle, glinting
  const [ballX, ballY, ballRadius] = [160, 24, 12.5]
  canvas.rect(159, 0, 2, ballY - 11, '#8a8a9a')
  for (let y = ballY - 13; y <= ballY + 13; y++) {
    for (let x = ballX - 13; x <= ballX + 13; x++) {
      const [dx, dy] = [x + 0.5 - ballX, y + 0.5 - ballY]
      if (Math.hypot(dx, dy) > ballRadius) continue
      const tile = (Math.floor(x / 2) + Math.floor(y / 2)) % 2
      const lit = -(dx + dy) / (ballRadius * 1.4)
      const shades = tile ? ['#4c4c6a', '#8888a8', '#c9c9dd', '#ffffff'] : ['#3a3a56', '#6c6c88', '#a0a0b8', '#e4e4f0']
      canvas.set(x, y, shades[Math.max(0, Math.min(3, Math.floor((lit + 1) * 2)))])
      if (x % 2 === 0 || y % 2 === 0) canvas.tint(x, y, '#1c1628', 0.35)
    }
  }
  const glint = (x, y, colour, size) => {
    for (let i = -size; i <= size; i++) {
      canvas.set(x + i, y, colour)
      canvas.set(x, y + i, colour)
    }
  }
  glint(154, 18, '#ffffff', 2)
  glint(168, 30, '#ffe066', 1)
  // Its sparkles thrown around the sky
  for (let i = 0; i < 26; i++) {
    const angle = random() * Math.PI * 2
    const distance = 22 + random() * 40
    const sx = Math.round(ballX + Math.cos(angle) * distance * 2)
    const sy = Math.round(ballY + Math.sin(angle) * distance * 0.7)
    if (sy > SAFE.top - 2) continue
    canvas.set(sx, sy, ['#ff9ae5', '#9be7ff', '#ffe066', '#ffffff'][i % 4])
  }

  // The singers, bobbing up and down, each with a shadow at their feet
  SINGERS.forEach(({ seed, x: left }, i) => {
    const size = PixelAnimals.SIZE
    const top = FLOOR - PixelAnimals.STANDING_HEIGHT + 1 - (i % 2)
    for (let dx = -1; dx <= size; dx++) {
      const edge = Math.abs(dx - (size - 1) / 2) / (size / 2)
      canvas.tint(left + dx, FLOOR + 1, '#05020c', 0.7 * (1 - edge ** 2))
      canvas.tint(left + dx, FLOOR, '#05020c', 0.4 * (1 - edge ** 2))
    }
    PixelAnimals.standingPixels(seed).forEach((colour, index) => {
      if (colour) canvas.set(left + (index % size), top + Math.floor(index / size), colour)
    })
  })

  // Music notes and sparkles in the air around them
  const shape = points => (x, y, colour) => points.forEach(([dx, dy]) => canvas.set(x + dx, y + dy, colour))
  const note = shape([[1, 0], [2, 0], [3, 0], [1, 1], [3, 1], [1, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3], [2, 4], [3, 4]])
  const quaver = shape([[1, 0], [2, 0], [1, 1], [3, 1], [1, 2], [0, 3], [1, 3], [0, 4], [1, 4]])
  const sparkle = shape([[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]])
  quaver(90, 70, '#ff7ad9')
  note(57, 72, '#7ad7ff')
  quaver(36, 69, '#ffe066')
  note(13, 73, '#ff9ae5')
  quaver(229, 70, '#7ad7ff')
  note(250, 72, '#ffe066')
  quaver(278, 69, '#ff7ad9')
  note(302, 73, '#7ad7ff')
  sparkle(80, 66, '#ffffff')
  sparkle(28, 76, '#9be7ff')
  sparkle(246, 66, '#ffffff')
  sparkle(296, 64, '#ffe066')
  sparkle(4, 62, '#ffffff')
  sparkle(316, 70, '#ff9ae5')
}

// --- Taking the banner's picture ---------------------------------------------

/**
 * Puts the art, the logo and banner.html in a folder of their own, and has
 * headless Chrome take a picture of the page
 */
async function shootBanner() {
  const folder = mkdtempSync(join(tmpdir(), 'karaoke-night-youtube-'))
  try {
    const art = createCanvas(WIDTH, HEIGHT)
    drawBanner(art)
    art.write(pathToFileURL(join(folder, 'art.png')))
    copyFileSync(join(here, 'banner.html'), join(folder, 'banner.html'))
    copyFileSync(join(here, '../extension/assets/logo.png'), join(folder, 'logo.png'))

    const output = join(here, 'channel-banner.png')
    const chrome = spawn(CHROME, [
      '--headless=new', `--user-data-dir=${join(folder, 'profile')}`, '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--force-color-profile=srgb', '--force-device-scale-factor=1',
      `--window-size=${WIDTH * SCALE},${HEIGHT * SCALE}`, '--virtual-time-budget=3000', `--screenshot=${output}`,
      pathToFileURL(join(folder, 'banner.html')).href,
    ], { stdio: 'ignore' })
    const timeout = setTimeout(() => chrome.kill(), 30_000)
    const code = await new Promise(resolve => chrome.once('exit', resolve))
    clearTimeout(timeout)
    if (code !== 0) throw new Error(`Chrome stopped with ${code}`)
    console.log(`Wrote ${output}`)
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  }
}

drawIcon()
drawWatermark()
await shootBanner()
