/**
 * Draws extension/assets/singing-animals.png, the picture in the popup and the welcome
 * and empty queue modals: a band of pixel animals singing on a lit stage.
 *
 * It's tiny (one pixel per art pixel): show it with image-rendering: pixelated.
 *
 *   node tools/make-stage-art.mjs
 */
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'

const WIDTH = 76
const HEIGHT = 40

/** Seeds picked for a good mix, left to right */
const BAND = [
  { seed: 172, x: -1, y: 21 }, // cat, rock
  { seed: 446, x: 18, y: 19 }, // bear, disco
  { seed: 390, x: 37, y: 20 }, // bunny, pop
  { seed: 22, x: 56, y: 21 }, // frog, country
]

/** @type {number[][]} RGB, a row at a time */
const image = Array.from({ length: WIDTH * HEIGHT }, () => [0, 0, 0])

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const set = (x, y, hex) => {
  if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) image[y * WIDTH + x] = rgb(hex)
}

// Ordered dithering, for smooth pixel gradients
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
const dither = (x, y, amount) => amount * 16 > BAYER[y % 4][x % 4] + 0.5

// Club lights: magenta on the left, blue on the right, darker at the bottom
const SHADES = [
  ['#2a0f45', '#3a1260', '#5a1a85', '#7b22a8'],
  ['#0f1a4a', '#16246a', '#203590', '#2c48b5'],
]

function backdrop() {
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const side = dither(x, y, x / (WIDTH - 1)) ? 1 : 0
      // Brighter towards the top middle, as if lit
      const glow = 1 - Math.hypot((x - WIDTH / 2) / WIDTH, (y + 2) / HEIGHT) * 1.25
      const level = Math.max(0, Math.min(3, Math.floor(glow * 4 + (dither(x + 2, y, (glow * 4) % 1) ? 1 : 0))))
      set(x, y, SHADES[side][level])
    }
  }
}

/** Beams of light from above, widening as they fall */
function beams() {
  for (const [top, lean] of [[12, -8], [38, 0], [64, 8]]) {
    for (let y = 0; y < HEIGHT; y++) {
      const centre = top + (lean * y) / HEIGHT
      const half = 1 + (5 * y) / HEIGHT
      for (let x = Math.ceil(centre - half); x <= Math.floor(centre + half); x++) {
        if (x < 0 || x >= WIDTH) continue
        image[y * WIDTH + x] = image[y * WIDTH + x].map(value => Math.round(value + (255 - value) * 0.08))
      }
    }
  }
}

/** Music notes and sparkles in the air */
function decorations() {
  const shape = points => (x, y, colour) => points.forEach(([dx, dy]) => set(x + dx, y + dy, colour))
  const note = shape([[1, 0], [2, 0], [1, 1], [1, 2], [0, 3], [1, 3], [0, 4], [1, 4]])
  const sparkle = shape([[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]])
  note(4, 5, '#ff7ad9'); note(68, 3, '#7ad7ff'); note(22, 9, '#ffe066'); note(55, 11, '#ff9ae5')
  sparkle(14, 2, '#ffffff'); sparkle(48, 2, '#ff9ae5'); sparkle(60, 14, '#ffe066'); sparkle(10, 14, '#9be7ff'); sparkle(30, 13, '#ffffff')
}

/** A disco ball hanging over the middle */
function discoBall() {
  const [cx, cy] = [37.5, 7]
  set(37, 0, '#8a8a9a')
  set(37, 1, '#8a8a9a')
  for (let y = 2; y <= 12; y++) {
    for (let x = 32; x <= 43; x++) {
      const dx = x + 0.5 - cx
      const dy = y + 0.5 - cy
      if (Math.hypot(dx, dy) > 5.6) continue
      // Mirror tiles, lit from the top left
      set(x, y, (x + y) % 2 ? (dx + dy < -2 ? '#ffffff' : '#c9c9d9') : (dx + dy < 2 ? '#a0a0b8' : '#6c6c88'))
    }
  }
}

function band() {
  const size = PixelAnimals.SIZE
  for (const { seed, x, y } of BAND) {
    PixelAnimals.pixels(seed, false).forEach((colour, index) => {
      if (colour) set(x + (index % size), y + Math.floor(index / size), colour)
    })
  }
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
  for (let y = 0; y < HEIGHT; y++) rows.push(0, ...image.slice(y * WIDTH, (y + 1) * WIDTH).flat())
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

backdrop()
beams()
decorations()
discoBall()
band()

const file = png()
const path = new URL('../extension/assets/singing-animals.png', import.meta.url)
writeFileSync(path, file)
console.log(`Wrote ${path.pathname} (${(file.length / 1024).toFixed(1)} KB)`)
