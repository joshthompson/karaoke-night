/**
 * Draws the pictures for the setup guide (setup.html), into extension/assets/setup/:
 *
 * - room.png: karaoke night at home. The host runs the Kiosk on a laptop,
 *   a projector puts the Player on the wall, someone sings and the
 *   rest sing along from the sofa.
 * - Kiosk.png: the laptop, with the Kiosk on it (the screen to control)
 * - display.png: the TV or projector screen, with a song on it (the screen
 *   to sing along to)
 * - advert.png: an advert on the big screen, and everyone waiting
 *
 * Tiny (one pixel per art pixel): show them with image-rendering: pixelated.
 *
 *   node tools/make-setup-art.mjs
 */
import { mkdirSync } from 'node:fs'
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'
import { commonest, createCanvas, dither, hex, rgb } from './pixel-canvas.mjs'

const OUT = new URL('../extension/assets/setup/', import.meta.url)
mkdirSync(OUT, { recursive: true })

/** The animals: seeds picked for a mix (the same ones as the stage art) */
const CAT = 172
const BEAR = 446
const BUNNY = 390
const FROG = 22
const OTHERS = [913, 57]

/** Bulb colours, for fairy lights and notes */
const BRIGHTS = ['#ff7ad9', '#7ad7ff', '#ffe066', '#9dff8a']

// --- Shared pieces ------------------------------------------------------------

/**
 * An animal standing up: its picture, then a body and legs below it
 * @param {ReturnType<typeof createCanvas>} canvas
 */
function standing(canvas, seed, left, top, legs = 6) {
  const size = PixelAnimals.SIZE
  const pixels = PixelAnimals.pixels(seed, false)
  const shirt = commonest(pixels, 17, 19)
  const shade = hex(rgb(shirt).map(value => value * 0.7))
  // How wide the shoulders are, along the bottom row
  const bottom = [...Array(size).keys()].filter(x => pixels[(size - 1) * size + x])
  const [from, to] = [Math.min(...bottom), Math.max(...bottom)]
  const waist = Math.round((to - from) * 0.15)
  for (let y = 0; y < 5; y++) {
    for (let x = from + waist; x <= to - waist; x++) {
      const edge = x === from + waist || x === to - waist
      canvas.set(left + x, top + size + y, edge ? '#0b0712' : y === 4 ? shade : shirt)
    }
  }
  const middle = Math.round((from + to) / 2)
  for (let y = 5; y < 5 + legs; y++) {
    for (const x of [middle - 3, middle - 2, middle + 1, middle + 2]) canvas.set(left + x, top + size + y, '#2b2340')
  }
  for (const x of [middle - 4, middle - 3, middle - 2, middle + 1, middle + 2, middle + 3]) {
    canvas.set(left + x, top + size + 5 + legs, '#120c1c')
  }
  canvas.animal(seed, left, top)
}

/** A music note */
function note(canvas, x, y, colour) {
  for (const [dx, dy] of [[1, 0], [2, 0], [1, 1], [1, 2], [0, 3], [1, 3], [0, 4], [1, 4]]) canvas.set(x + dx, y + dy, colour)
}

/** A sparkle: a plus with a bright middle */
function sparkle(canvas, x, y, colour) {
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) canvas.set(x + dx, y + dy, colour)
  canvas.set(x, y, '#ffffff')
}

/**
 * A music video: a sunset, a singer, and the words along the bottom with the
 * sung part lit up
 */
function musicVideo(canvas, x0, y0, w, h, { singer = BUNNY, words = ['LA LA LAAA', 'OH YEAH!'] } = {}) {
  const inside = (x, y) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h
  const sky = ['#2b1260', '#4a1a78', '#7a2a86', '#b43f83', '#e0607a', '#f39a5b']
  for (let y = 0; y < h; y++) {
    const level = (y / h) * (sky.length - 1)
    for (let x = 0; x < w; x++) {
      const step = Math.min(sky.length - 1, Math.floor(level) + (dither(x, y, level % 1) ? 1 : 0))
      canvas.set(x0 + x, y0 + y, sky[step])
    }
  }
  // A sun going down, and a stage glow
  const sunX = x0 + Math.round(w * 0.72)
  const sunY = y0 + Math.round(h * 0.62)
  for (let y = -6; y <= 6; y++) {
    for (let x = -6; x <= 6; x++) {
      const d = Math.hypot(x, y)
      if (d <= 5.5 && inside(sunX + x, sunY + y)) canvas.set(sunX + x, sunY + y, d < 4 ? '#ffe08a' : '#ffc06a')
    }
  }
  // Small (the Kiosk's preview): just a line of words
  if (!words) {
    canvas.rect(x0 + 3, y0 + h - 3, w - 6, 1, '#ffffff')
    canvas.rect(x0 + 3, y0 + h - 3, Math.round((w - 6) / 2), 1, '#ffe066')
    return
  }
  // Words: a dark band along the bottom, and the singer above it
  const bandTop = y0 + h - 15
  const size = PixelAnimals.SIZE
  const left = x0 + Math.round(w * 0.24) - size / 2
  const top = bandTop - 15
  canvas.animal(singer, left, top, { skip: (x, y) => !inside(left + x, top + y) })
  for (let y = bandTop; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) canvas.tint(x, y, '#000000', 0.55)
  }
  const lineWidth = text => canvas.textWidth(text)
  const [first, second] = words
  const firstX = x0 + Math.round((w - lineWidth(first)) / 2)
  canvas.text(firstX, bandTop + 2, first, '#ffffff')
  canvas.text(firstX, bandTop + 2, first.slice(0, 5), '#ffe066')
  canvas.text(x0 + Math.round((w - lineWidth(second)) / 2), bandTop + 8, second, '#d8d0e8')
}

/** Who's up next: a dark pill with two little faces */
function upNextPill(canvas, cx, y) {
  const label = canvas.textWidth('NEXT')
  const w = 2 + label + 2 + 4 + 1 + 4 + 2
  const x0 = Math.round(cx - w / 2)
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const corner = (dy === 0 || dy === 6) && (dx === 0 || dx === w - 1)
      if (!corner) canvas.set(x0 + dx, y + dy, '#140c22')
    }
  }
  canvas.text(x0 + 2, y + 1, 'NEXT', '#ff5c86')
  // Two little faces
  const faces = x0 + 2 + label + 2
  for (const [dx, colour] of [[0, '#7ad7ff'], [5, '#ffb347']]) {
    canvas.rect(faces + dx, y + 1, 4, 5, colour)
    canvas.set(faces + dx + 1, y + 3, '#140c22')
    canvas.set(faces + dx + 2, y + 3, '#140c22')
  }
}

/** A TV: a frame and a stand, with the screen left for the picture */
function tv(canvas, x0, y0, w, h) {
  canvas.rect(x0, y0, w, h, '#141018')
  for (let x = x0; x < x0 + w; x++) canvas.set(x, y0, '#2c2438')
  // Corners
  for (const [x, y] of [[x0, y0], [x0 + w - 1, y0], [x0, y0 + h - 1], [x0 + w - 1, y0 + h - 1]]) canvas.set(x, y, null)
  const cx = x0 + Math.floor(w / 2)
  canvas.rect(cx - 3, y0 + h, 6, 3, '#2a2a34')
  canvas.rect(cx - 12, y0 + h + 3, 24, 2, '#3a3a48')
  canvas.rect(cx - 12, y0 + h + 3, 24, 1, '#55556a')
  return { x: x0 + 2, y: y0 + 2, w: w - 4, h: h - 4 }
}

// --- The room -----------------------------------------------------------------

function room() {
  const W = 192
  const H = 108
  const FLOOR = 75
  const canvas = createCanvas(W, H)

  // Walls: deep purple, warmer towards the lamp on the right
  const wall = ['#160c2c', '#1d1038', '#251445', '#2e1952']
  for (let y = 0; y < FLOOR; y++) {
    for (let x = 0; x < W; x++) {
      const glow = Math.max(0, 1 - Math.hypot((x - 184) / 110, (y - 44) / 60)) * 3
      const level = Math.min(3, Math.floor(glow + (dither(x, y, glow % 1) ? 1 : 0)))
      canvas.set(x, y, wall[level])
    }
  }
  // Floor: boards, then a rug in front of the screen
  for (let y = FLOOR; y < H; y++) {
    for (let x = 0; x < W; x++) canvas.set(x, y, (y - FLOOR) % 4 === 0 ? '#2a170f' : (y % 8 < 4) === (x % 24 < 12) ? '#4a2c1c' : '#43281a')
  }
  for (let x = 0; x < W; x++) canvas.set(x, FLOOR, '#120a20')
  for (let y = FLOOR + 6; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot((x - 100) / 74, (y - 98) / 16)
      if (d < 1) canvas.set(x, y, d > 0.92 ? '#d9a441' : (x + y) % 6 < 3 ? '#6a1f4f' : '#5a1a45')
    }
  }

  // Window, top left: night sky and the moon
  canvas.rect(6, 8, 30, 26, '#3a2a55')
  canvas.rect(8, 10, 26, 22, '#0c1838')
  for (let y = 10; y < 32; y++) for (let x = 8; x < 34; x++) if (dither(x, y, (y - 10) / 40)) canvas.set(x, y, '#13224a')
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.hypot(x, y) <= 3.2) canvas.set(27 + x, 16 + y, '#fff3c4')
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.hypot(x + 1.5, y - 1) <= 2.4) canvas.set(27 + x, 16 + y, '#0c1838')
  for (const [x, y] of [[12, 13], [18, 22], [30, 27], [14, 28], [22, 14]]) canvas.set(x, y, '#ffffff')
  canvas.rect(20, 10, 1, 22, '#3a2a55')
  canvas.rect(8, 21, 26, 1, '#3a2a55')

  // Fairy lights along the top of the wall
  for (let x = 0; x < W; x++) {
    const y = 3 + Math.round(1.6 * Math.sin(x / 9))
    canvas.set(x, y, '#3a2c52')
    if (x % 8 === 4) canvas.set(x, y + 1, BRIGHTS[(x / 8 | 0) % BRIGHTS.length])
  }

  // The projector screen, with a song on it
  const screen = { x: 54, y: 8, w: 92, h: 52 }
  canvas.rect(screen.x - 2, screen.y - 2, screen.w + 4, 2, '#cfcfdb')
  canvas.rect(screen.x - 3, screen.y - 2, 1, 2, '#55556a')
  canvas.rect(screen.x + screen.w + 2, screen.y - 2, 1, 2, '#55556a')
  canvas.rect(screen.x - 1, screen.y, screen.w + 2, screen.h + 1, '#e9e6f2')
  musicVideo(canvas, screen.x, screen.y, screen.w, screen.h, { singer: OTHERS[0] })
  upNextPill(canvas, screen.x + screen.w / 2, screen.y + 3)

  // Light from the projector, spreading up to the screen
  const lens = { x: 100, y: 73 }
  for (let y = screen.y + screen.h + 1; y < lens.y; y++) {
    const t = (lens.y - y) / (lens.y - (screen.y + screen.h))
    const half = 3 + t * (screen.w / 2 - 3)
    for (let x = Math.floor(lens.x - half); x <= Math.ceil(lens.x + half); x++) {
      const edge = Math.abs(x - lens.x) / half
      canvas.tint(x, y, '#fff3d0', dither(x, y, 0.5 - edge * 0.35) ? 0.16 : 0.07)
    }
  }

  // The projector on a little table
  canvas.rect(92, 80, 18, 2, '#6b3d22')
  canvas.rect(93, 82, 2, 8, '#4a2a18')
  canvas.rect(107, 82, 2, 8, '#4a2a18')
  canvas.rect(93, 73, 16, 7, '#d6d6e2')
  canvas.rect(93, 73, 16, 1, '#f0f0f8')
  canvas.rect(93, 79, 16, 1, '#9a9aae')
  canvas.rect(98, 72, 5, 2, '#2a2a34')
  canvas.set(100, 72, '#fff3d0')
  canvas.set(106, 75, '#5cff7a')
  for (let x = 95; x < 104; x += 2) canvas.set(x, 77, '#8a8a9e')

  // The host, at a desk with the laptop running the Kiosk
  standing(canvas, CAT, 12, 38, 6)
  canvas.rect(2, 70, 46, 3, '#7a4728')
  canvas.rect(2, 70, 46, 1, '#a0623a')
  canvas.rect(4, 73, 2, 14, '#4a2a18')
  canvas.rect(44, 73, 2, 14, '#4a2a18')
  // Laptop, turned so we can see the Kiosk
  canvas.rect(18, 55, 24, 15, '#2a2a34')
  canvas.rect(19, 56, 22, 13, '#0f0f0f')
  canvas.rect(19, 56, 2, 13, '#0b0b0b')
  canvas.set(19, 57, '#9455ff')
  for (let y = 58; y < 68; y += 3) {
    canvas.rect(22, y, 3, 2, '#3a3a3a')
    canvas.rect(26, y, 4, 1, '#8a8a8a')
  }
  canvas.rect(31, 57, 5, 2, '#5a1020')
  for (let y = 60; y < 68; y += 3) canvas.rect(31, y, 3, 2, ['#e0607a', '#7ad7ff', '#ffb347'][(y - 60) / 3])
  canvas.rect(37, 57, 4, 3, '#7a2a86')
  canvas.rect(37, 61, 4, 1, '#9455ff')
  canvas.rect(37, 63, 4, 2, '#f1f1f1')
  canvas.rect(16, 69, 28, 1, '#b8b8c8')
  // The cable from the laptop, along the floor to the projector
  canvas.line(43, 70, 47, 76, '#0a0612')
  canvas.line(47, 76, 60, 86, '#0a0612')
  canvas.line(60, 86, 92, 88, '#0a0612')
  canvas.line(92, 88, 94, 79, '#0a0612')

  // A lamp in the corner
  for (let y = 0; y < 8; y++) for (let x = -2 - y / 2; x <= 2 + y / 2; x++) canvas.set(Math.round(184 + x), 36 + y, y < 2 ? '#ffd27a' : '#f2b544')
  canvas.rect(183, 44, 2, 31, '#3a2a20')
  canvas.rect(180, 74, 8, 2, '#2a1d16')

  // The singer, by the screen, in a spotlight
  for (let y = 0; y < FLOOR + 6; y++) {
    const half = 4 + y * 0.18
    for (let x = Math.floor(162 - half); x <= Math.ceil(162 + half); x++) {
      if (Math.abs(x - 162) <= half) canvas.tint(x, y, '#fff6d8', dither(x, y, 0.5) ? 0.12 : 0.05)
    }
  }
  standing(canvas, BEAR, 152, 44, 6)
  note(canvas, 176, 40, '#ffe066')
  note(canvas, 147, 30, '#ff7ad9')
  note(canvas, 172, 26, '#7ad7ff')

  // Everyone else on the sofa, from behind, singing along
  for (const [seed, x] of [[BUNNY, 40], [FROG, 60], [OTHERS[1], 118], [OTHERS[0], 138]]) canvas.fromBehind(seed, x, 78)
  // The back of the sofa
  for (let y = 93; y < H; y++) {
    for (let x = 34; x < 166; x++) {
      const arm = x < 42 || x >= 158
      if (y < (arm ? 89 : 93)) continue
      canvas.set(x, y, y === 93 && !arm ? '#a0407a' : arm ? '#6a2050' : (x % 22 === 0 ? '#5a1a45' : '#7a2a5a'))
    }
  }
  for (let y = 89; y < H; y++) {
    for (const x of [34, 41, 158, 165]) if (y < 93 || x === 34 || x === 165) canvas.set(x, y, '#4a1238')
  }
  for (let x = 35; x < 41; x++) canvas.set(x, 89, '#8a3068')
  for (let x = 159; x < 165; x++) canvas.set(x, 89, '#8a3068')
  // Waving arms in the audience: a light stick and a raised paw
  canvas.rect(84, 72, 1, 6, '#5cff7a')
  canvas.set(84, 71, '#d0ffd8')
  canvas.rect(136, 74, 2, 4, '#c9a27a')

  for (const [x, y, i] of [[44, 18, 0], [40, 40, 1], [178, 14, 2], [150, 66, 3]]) sparkle(canvas, x, y, BRIGHTS[i])

  canvas.write(new URL('room.png', OUT))
}

// --- The laptop, with the Kiosk ---------------------------------------------

function kioskLaptop() {
  const canvas = createCanvas(96, 64, { alpha: true })
  // Lid and screen
  canvas.rect(8, 2, 80, 52, '#2a2a34')
  for (const [x, y] of [[8, 2], [87, 2]]) canvas.set(x, y, null)
  const [sx, sy, sw, sh] = [11, 5, 74, 46]
  canvas.rect(sx, sy, sw, sh, '#0f0f0f')
  canvas.set(47, 3, '#555566')

  // Rail: the logo, then buttons at the bottom
  canvas.rect(sx + 1, sy + 1, 3, 3, '#9455ff')
  canvas.set(sx + 2, sy + 2, '#ffffff')
  for (const y of [36, 40, 44]) canvas.rect(sx + 1, sy + y, 3, 2, '#3a3a3a')

  // Search: the bar, then results
  const panel = (x, w) => canvas.rect(sx + x, sy + 1, w, sh - 2, '#1a1a1a')
  panel(5, 22)
  canvas.rect(sx + 6, sy + 2, 20, 4, '#272727')
  canvas.rect(sx + 21, sy + 3, 4, 2, '#f1f1f1')
  canvas.rect(sx + 8, sy + 3, 7, 1, '#717171')
  const thumbs = ['#e0607a', '#7ad7ff', '#ffb347', '#9dff8a', '#b77aff', '#ff7ad9']
  for (let i = 0; i < 5; i++) {
    const y = sy + 9 + i * 7
    canvas.rect(sx + 6, y, 7, 5, thumbs[i])
    canvas.rect(sx + 14, y + 1, 9, 1, '#d0d0d0')
    canvas.rect(sx + 14, y + 3, 6, 1, '#717171')
    canvas.rect(sx + 24, y + 1, 2, 2, '#3a3a3a')
  }

  // Queue: tabs, the song on now (highlighted), then up next
  panel(28, 22)
  for (let i = 0; i < 4; i++) canvas.rect(sx + 30 + i * 5, sy + 3, 3, 1, i === 0 ? '#f1f1f1' : '#717171')
  canvas.rect(sx + 30, sy + 5, 3, 1, '#f1f1f1')
  canvas.rect(sx + 29, sy + 8, 20, 7, '#3a1020')
  canvas.rect(sx + 30, sy + 9, 7, 5, thumbs[5])
  canvas.rect(sx + 38, sy + 10, 9, 1, '#f1f1f1')
  canvas.rect(sx + 38, sy + 12, 5, 1, '#ff5c86')
  for (let i = 0; i < 4; i++) {
    const y = sy + 18 + i * 7
    canvas.rect(sx + 30, y, 7, 5, thumbs[(i + 2) % thumbs.length])
    canvas.rect(sx + 38, y + 1, 9, 1, '#d0d0d0')
    canvas.rect(sx + 38, y + 3, 5, 1, '#717171')
  }

  // Player: the preview, the song, controls and settings
  panel(51, 22)
  musicVideo(canvas, sx + 52, sy + 2, 20, 12, { words: null })
  canvas.rect(sx + 52, sy + 16, 14, 1, '#f1f1f1')
  canvas.rect(sx + 52, sy + 18, 20, 1, '#3a3a3a')
  canvas.rect(sx + 52, sy + 18, 8, 1, '#9455ff')
  for (let i = 0; i < 4; i++) canvas.rect(sx + 52 + i * 5, sy + 21, 4, 4, i === 1 ? '#f1f1f1' : '#272727')
  for (let i = 0; i < 3; i++) {
    const y = sy + 28 + i * 5
    canvas.rect(sx + 52, y, 20, 4, '#272727')
    canvas.rect(sx + 53, y + 1, 6, 1, '#aaaaaa')
    canvas.rect(sx + 67, y + 1, 4, 2, i === 2 ? '#3a3a3a' : '#9455ff')
  }

  // A shine across the glass
  for (let i = 0; i < 10; i++) canvas.tint(sx + 60 + i, sy + sh - 1 - i, '#ffffff', 0.08)

  // The keyboard half
  for (let y = 54; y < 60; y++) {
    const inset = Math.max(0, 59 - y - 3)
    canvas.rect(2 + inset, y, 92 - inset * 2, 1, y === 54 ? '#d6d6e2' : y === 59 ? '#7a7a8e' : '#b8b8c8')
  }
  canvas.rect(40, 54, 16, 1, '#9a9aae')
  canvas.write(new URL('kiosk.png', OUT))
}

// --- The big screen, with a song on it -------------------------------------

function display() {
  const canvas = createCanvas(96, 64, { alpha: true })
  const screen = tv(canvas, 2, 0, 92, 58)
  musicVideo(canvas, screen.x, screen.y, screen.w, screen.h, { singer: BUNNY })
  upNextPill(canvas, screen.x + screen.w / 2, screen.y + 3)
  sparkle(canvas, 10, 10, '#ffe066')
  sparkle(canvas, 84, 16, '#7ad7ff')
  canvas.write(new URL('display.png', OUT))
}

// --- An advert, and everyone waiting ----------------------------------------

function advert() {
  const canvas = createCanvas(96, 64, { alpha: true })
  const screen = tv(canvas, 2, 0, 92, 58)
  // A loud advert: stripes and a big AD
  for (let y = 0; y < screen.h; y++) {
    for (let x = 0; x < screen.w; x++) canvas.set(screen.x + x, screen.y + y, (x + y) % 12 < 6 ? '#ffd23f' : '#ffc21a')
  }
  const big = (x, y, text, colour, scale) => {
    const tiny = createCanvas(40, 8, { alpha: true })
    tiny.text(0, 0, text, colour)
    for (let ty = 0; ty < 8; ty++) {
      for (let tx = 0; tx < 40; tx++) {
        const pixel = tiny.get(tx, ty)
        if (pixel) canvas.rect(x + tx * scale, y + ty * scale, scale, scale, pixel)
      }
    }
  }
  big(screen.x + 26 + 2, screen.y + 9 + 2, 'AD', '#b8860b', 5)
  big(screen.x + 26, screen.y + 9, 'AD', '#e62117', 5)
  // Time left, and the skip button
  canvas.rect(screen.x, screen.y + screen.h - 2, screen.w, 2, '#3a3a3a')
  canvas.rect(screen.x, screen.y + screen.h - 2, 30, 2, '#ffe066')
  canvas.rect(screen.x + 62, screen.y + 38, 24, 9, '#141018')
  canvas.text(screen.x + 65, screen.y + 40, 'SKIP>', '#ffffff')
  canvas.text(screen.x + 3, screen.y + 3, '0:15', '#141018')

  // Everyone waiting, from behind, and someone who's had enough
  canvas.fromBehind(FROG, 4, 46)
  canvas.fromBehind(CAT, 24, 47)
  // A thought: "..."
  canvas.rect(40, 36, 13, 7, '#ffffff')
  canvas.set(40, 36, null)
  canvas.set(52, 36, null)
  canvas.set(40, 42, null)
  canvas.set(52, 42, null)
  canvas.set(40, 43, '#ffffff')
  canvas.set(39, 44, '#ffffff')
  for (const x of [43, 46, 49]) canvas.set(x, 39, '#141018')
  canvas.write(new URL('advert.png', OUT))
}

room()
kioskLaptop()
display()
advert()
