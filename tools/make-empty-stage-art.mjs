/**
 * Draws extension/assets/empty-stage.png, the Player while it waits for a song:
 * an empty karaoke stage, a microphone in the spotlight, and a few animals in
 * the audience, seen from behind, waiting for someone to get up and sing.
 *
 * It's tiny (one pixel per art pixel) and 16:9: show it with
 * image-rendering: pixelated.
 *
 *   node tools/make-empty-stage-art.mjs
 */
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'

const WIDTH = 128
const HEIGHT = 72

/** Where the stage floor starts, and its front edge */
const FLOOR_TOP = 40
const FLOOR_FRONT = 50
const STAGE_BOTTOM = 56

/** The audience, left to right: seeds picked for a mix of ears */
const AUDIENCE = [
  { seed: 390, x: -3, y: 55 }, // bunny
  { seed: 172, x: 17, y: 58 },
  { seed: 446, x: 38, y: 56 },
  { seed: 22, x: 70, y: 57 },
  { seed: 913, x: 90, y: 55 },
  { seed: 57, x: 110, y: 58 },
]

const INK = '#1c1628'

/** @type {number[][]} RGB, a row at a time */
const image = Array.from({ length: WIDTH * HEIGHT }, () => [0, 0, 0])

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
const set = (x, y, colour) => {
  if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) image[y * WIDTH + x] = rgb(colour)
}
/** Mixes a pixel towards a colour */
const tint = (x, y, colour, amount) => {
  if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return
  const target = rgb(colour)
  image[y * WIDTH + x] = image[y * WIDTH + x].map((value, i) => value + (target[i] - value) * amount)
}

// Ordered dithering, for smooth pixel gradients
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
const dither = (x, y, amount) => amount * 16 > BAYER[y % 4][x % 4] + 0.5

/** The back wall: deep purple, lighter where the spotlight falls */
function backWall() {
  const shades = ['#14082a', '#1d0c3b', '#28104f', '#341565']
  for (let y = 0; y < FLOOR_TOP; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const glow = 1 - Math.hypot((x - WIDTH / 2) / (WIDTH * 0.45), (y - FLOOR_TOP) / (FLOOR_TOP * 1.4))
      const level = Math.max(0, Math.min(3, Math.floor(glow * 4 + (dither(x, y, (glow * 4) % 1) ? 1 : 0))))
      set(x, y, shades[level])
    }
  }
}

/** Red curtains at the sides, gathered in folds, and a valance across the top */
function curtains() {
  const folds = ['#7a0f24', '#9c1630', '#b81d3a', '#9c1630']
  const side = (from, to, flip) => {
    for (let x = from; x < to; x++) {
      const fold = folds[Math.floor((flip ? to - 1 - x : x - from) / 2) % folds.length]
      for (let y = 0; y < FLOOR_FRONT; y++) set(x, y, fold)
    }
    // Tie-back
    const tieX = flip ? from : to - 3
    for (let x = tieX; x < tieX + 3; x++) set(x, 30, '#f2b544')
  }
  side(0, 14, false)
  side(WIDTH - 14, WIDTH, true)
  for (let x = 0; x < WIDTH; x++) {
    for (let y = 0; y < 5; y++) set(x, y, y === 4 ? '#5e0b1b' : folds[Math.floor(x / 3) % folds.length])
    // Scalloped hem
    if (x % 8 < 5) set(x, 5, '#7a0f24')
    if (x % 8 === 2) set(x, 6, '#7a0f24')
  }
  for (let x = 0; x < WIDTH; x += 2) set(x, 0, '#f2b544')
}

/** A disco ball, turning slowly, hanging over the stage */
function discoBall() {
  const [cx, cy] = [WIDTH / 2, 12]
  for (let y = 5; y < 8; y++) set(WIDTH / 2, y, '#8a8a9a')
  for (let y = 8; y <= 16; y++) {
    for (let x = cx - 5; x <= cx + 5; x++) {
      const dx = x + 0.5 - cx
      const dy = y + 0.5 - cy
      if (Math.hypot(dx, dy) > 4.6) continue
      set(x, y, (x + y) % 2 ? (dx + dy < -1 ? '#ffffff' : '#c9c9d9') : (dx + dy < 2 ? '#a0a0b8' : '#6c6c88'))
    }
  }
  // Specks of light thrown around the room
  const specks = [[22, 14], [30, 25], [98, 12], [106, 27], [40, 9], [86, 22], [18, 34], [112, 36]]
  specks.forEach(([x, y], i) => set(x, y, ['#ffffff', '#ff9ae5', '#9be7ff', '#ffe066'][i % 4]))
}

/** The stage floor: wooden boards, and the front edge */
function stage() {
  const boards = ['#6b3d22', '#7a4728', '#6b3d22', '#5c3420']
  for (let y = FLOOR_TOP; y < FLOOR_FRONT; y++) {
    for (let x = 0; x < WIDTH; x++) set(x, y, boards[(y - FLOOR_TOP) % boards.length])
  }
  for (let x = 0; x < WIDTH; x++) {
    set(x, FLOOR_FRONT, '#d79a52')
    for (let y = FLOOR_FRONT + 1; y < STAGE_BOTTOM; y++) set(x, y, y === FLOOR_FRONT + 1 ? '#3a1e12' : '#2a160d')
  }
  // Footlights along the lip. (The dark front below is left clear for the
  // Player's message: rows FLOOR_FRONT + 1 to STAGE_BOTTOM - 1.)
  for (let x = 6; x < WIDTH; x += 12) {
    set(x, FLOOR_FRONT, '#fff3b0')
    set(x + 1, FLOOR_FRONT, '#ffe066')
  }
}

/** A cone of light from above, and its pool on the boards */
function spotlight() {
  const cx = WIDTH / 2
  for (let y = 6; y < FLOOR_TOP + 6; y++) {
    const half = 3 + (y - 6) * 0.42
    for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
      const edge = Math.abs(x + 0.5 - cx) / half
      if (edge > 1) continue
      if (y < FLOOR_TOP) tint(x, y, '#fff6d8', dither(x, y, 0.6 - edge * 0.5) ? 0.12 : 0.06)
    }
  }
  // The pool of light
  for (let y = FLOOR_TOP; y < FLOOR_FRONT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const d = Math.hypot((x + 0.5 - cx) / 22, (y + 0.5 - (FLOOR_TOP + 5)) / 4.5)
      if (d < 1) tint(x, y, '#ffd9a0', d < 0.6 ? 0.45 : dither(x, y, 1 - d) ? 0.45 : 0.25)
    }
  }
}

/** Speakers either side of the stage */
function speakers() {
  for (const left of [17, WIDTH - 17 - 11]) {
    for (let y = FLOOR_TOP - 16; y < FLOOR_TOP + 2; y++) {
      for (let x = left; x < left + 11; x++) {
        const border = x === left || x === left + 10 || y === FLOOR_TOP - 16
        set(x, y, border ? '#0b0712' : '#1b1426')
      }
    }
    // Woofer and tweeter
    const cx = left + 5
    for (const [cy, r] of [[FLOOR_TOP - 5, 3.6], [FLOOR_TOP - 12, 1.8]]) {
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          const d = Math.hypot(x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5))
          if (d <= r) set(x, y, d > r - 1 ? '#4a3f5c' : d < 1 ? '#6d6280' : '#2c2338')
        }
      }
    }
  }
}

/** The microphone on its stand, waiting in the spotlight */
function microphone() {
  const x = WIDTH / 2
  // Base
  for (let dx = -4; dx <= 3; dx++) set(x + dx, FLOOR_TOP + 6, '#1a1a22')
  for (let dx = -2; dx <= 1; dx++) set(x + dx, FLOOR_TOP + 5, '#2a2a34')
  // Pole, catching the light down one side
  const top = FLOOR_TOP - 10
  for (let y = top; y < FLOOR_TOP + 5; y++) {
    set(x - 1, y, '#2a2a34')
    set(x, y, '#8d8da0')
  }
  // Clip and microphone
  set(x - 1, top - 1, '#2a2a34')
  set(x, top - 1, '#2a2a34')
  for (let y = top - 7; y < top - 1; y++) {
    set(x - 1, y, y < top - 4 ? '#9a9aae' : '#202028')
    set(x, y, y < top - 4 ? '#d6d6e2' : '#34343f')
  }
  set(x - 1, top - 8, '#7a7a8e')
  set(x, top - 8, '#b6b6c6')
  // A glint
  set(x + 1, top - 6, '#ffffff')
}

/** Music notes floating up from the speakers */
function notes() {
  const shape = points => (x, y, colour) => points.forEach(([dx, dy]) => set(x + dx, y + dy, colour))
  const note = shape([[1, 0], [2, 0], [1, 1], [1, 2], [0, 3], [1, 3], [0, 4], [1, 4]])
  note(26, 12, '#ff7ad9')
  note(100, 9, '#7ad7ff')
  note(34, 18, '#ffe066')
}

/**
 * An audience member from behind: the animal's outline with its face and
 * microphone covered over in fur, lit from the stage along the top.
 * @param {number} seed
 * @param {number} left
 * @param {number} top
 */
function fromBehind(seed, left, top) {
  const size = PixelAnimals.SIZE
  const pixels = PixelAnimals.pixels(seed, false)
  const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? null : pixels[y * size + x])

  // The commonest colours: fur on the head, the shirt on the shoulders
  const commonest = (fromRow, toRow) => {
    const counts = new Map()
    for (let y = fromRow; y <= toRow; y++) {
      for (let x = 0; x < size; x++) {
        const colour = at(x, y)
        if (colour && colour !== INK) counts.set(colour, (counts.get(colour) ?? 0) + 1)
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#444444'
  }
  const fur = rgb(commonest(4, 11))
  const shirt = rgb(commonest(17, 19))
  const shade = (colour, amount) => hex(colour.map(value => value * amount))

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const colour = at(x, y)
      if (!colour) continue
      // The outline stays; eyes, mouths and glasses (on the other side) don't
      const outline = colour === INK && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !at(x + dx, y + dy))
      if (outline) {
        set(left + x, top + y, '#0b0712')
        continue
      }
      // Lit from the stage: brighter where nothing is above
      const lit = !at(x, y - 1)
      const base = y >= 16 ? shirt : fur
      set(left + x, top + y, shade(base, lit ? 0.95 : y >= 16 ? 0.45 : 0.6))
    }
  }
}

function audience() {
  // A little darker towards the bottom of the picture
  for (let y = STAGE_BOTTOM; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) set(x, y, dither(x, y, (y - STAGE_BOTTOM) / (HEIGHT - STAGE_BOTTOM)) ? '#0a0612' : '#130b20')
  }
  for (const { seed, x, y } of AUDIENCE) fromBehind(seed, x, y)
}

// --- PNG --------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = bytes => (bytes.reduce((c, byte) => CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function png() {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(WIDTH, 0)
  header.writeUInt32BE(HEIGHT, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 bit RGB
  const rows = []
  for (let y = 0; y < HEIGHT; y++) rows.push(0, ...image.slice(y * WIDTH, (y + 1) * WIDTH).flat().map(Math.round))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

backWall()
curtains()
stage()
spotlight()
discoBall()
notes()
speakers()
microphone()
audience()

const file = png()
const path = new URL('../extension/assets/empty-stage.png', import.meta.url)
writeFileSync(path, file)
console.log(`Wrote ${path.pathname} (${(file.length / 1024).toFixed(1)} KB)`)
