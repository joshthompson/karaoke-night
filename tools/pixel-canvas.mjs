/**
 * A tiny pixel canvas for the art tools: one pixel per art pixel, saved as a
 * PNG (shown with image-rendering: pixelated). Nothing here needs a browser.
 */
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'

export const INK = '#1c1628'

/** @param {string} hex '#rrggbb' */
export const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
/** @param {number[]} colour [r, g, b] */
export const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')

// Ordered dithering, for smooth pixel gradients
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
/** Is this pixel on, for a mix of this much (0 to 1) */
export const dither = (x, y, amount) => amount * 16 > BAYER[y % 4][x % 4] + 0.5

/**
 * @param {number} width
 * @param {number} height
 * @param {{ alpha?: boolean }=} options With alpha, it starts clear
 */
export function createCanvas(width, height, { alpha = false } = {}) {
  /** @type {number[][]} RGBA, a row at a time */
  const image = Array.from({ length: width * height }, () => [0, 0, 0, alpha ? 0 : 255])
  const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height

  const canvas = {
    width,
    height,

    /** @param {string | null} colour null clears it (with alpha) */
    set(x, y, colour) {
      if (!inside(x, y)) return
      image[y * width + x] = colour === null ? [0, 0, 0, alpha ? 0 : 255] : [...rgb(colour), 255]
    },

    /** @returns {string | null} The colour, or null if clear */
    get(x, y) {
      if (!inside(x, y) || image[y * width + x][3] === 0) return null
      return hex(image[y * width + x])
    },

    /** Mixes a pixel towards a colour */
    tint(x, y, colour, amount) {
      if (!inside(x, y)) return
      const pixel = image[y * width + x]
      const target = rgb(colour)
      if (pixel[3] === 0) return
      image[y * width + x] = [...pixel.slice(0, 3).map((value, i) => value + (target[i] - value) * amount), 255]
    },

    rect(x, y, w, h, colour) {
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) canvas.set(x + dx, y + dy, colour)
    },

    /** A line, one pixel at a time */
    line(x0, y0, x1, y1, colour, every = 1) {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
      for (let i = 0; i <= steps; i += every) {
        canvas.set(Math.round(x0 + (x1 - x0) * i / steps), Math.round(y0 + (y1 - y0) * i / steps), colour)
      }
    },

    /** @returns {number} How wide some text is, in the tiny font */
    textWidth(text) {
      return [...text.toUpperCase()].reduce((sum, char) => sum + (FONT[char] ?? FONT[' '])[0].length + 1, -1)
    },

    /** @param {string} text In the tiny font below */
    text(x, y, text, colour) {
      for (const char of text.toUpperCase()) {
        const glyph = FONT[char] ?? FONT[' ']
        glyph.forEach((row, dy) => [...row].forEach((bit, dx) => bit === '1' && canvas.set(x + dx, y + dy, colour)))
        x += glyph[0].length + 1
      }
    },

    /** An animal, facing us */
    animal(seed, left, top, { skip } = {}) {
      const size = PixelAnimals.SIZE
      PixelAnimals.pixels(seed, false).forEach((colour, i) => {
        const x = i % size
        const y = Math.floor(i / size)
        if (colour && !skip?.(x, y)) canvas.set(left + x, top + y, colour)
      })
    },

    /**
     * An animal from behind: its outline with its face and microphone covered
     * over in fur, lit along the top
     */
    fromBehind(seed, left, top, { outline = '#0b0712', light = 0.95, dark = 0.6 } = {}) {
      const size = PixelAnimals.SIZE
      const pixels = PixelAnimals.pixels(seed, false)
      const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? null : pixels[y * size + x])
      const fur = rgb(commonest(pixels, 4, 11))
      const shirt = rgb(commonest(pixels, 17, 19))
      const shade = (colour, amount) => hex(colour.map(value => value * amount))
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const colour = at(x, y)
          if (!colour) continue
          const edge = colour === INK && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !at(x + dx, y + dy))
          if (edge) {
            canvas.set(left + x, top + y, outline)
            continue
          }
          const lit = !at(x, y - 1)
          const base = y >= 16 ? shirt : fur
          canvas.set(left + x, top + y, shade(base, lit ? light : y >= 16 ? dark * 0.75 : dark))
        }
      }
    },

    /** @returns {Buffer} */
    png() {
      const header = Buffer.alloc(13)
      header.writeUInt32BE(width, 0)
      header.writeUInt32BE(height, 4)
      header.set([8, alpha ? 6 : 2, 0, 0, 0], 8) // 8 bit RGBA or RGB
      const rows = []
      for (let y = 0; y < height; y++) {
        rows.push(0)
        for (const pixel of image.slice(y * width, (y + 1) * width)) {
          rows.push(...(alpha ? pixel : pixel.slice(0, 3)).map(Math.round))
        }
      }
      return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(Buffer.from(rows), { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
      ])
    },

    /** @param {URL} path */
    write(path) {
      const file = canvas.png()
      writeFileSync(path, file)
      console.log(`Wrote ${path.pathname} (${(file.length / 1024).toFixed(1)} KB)`)
    },
  }
  return canvas
}

/**
 * The animal's commonest colour in some rows: fur on the head, the shirt on
 * the shoulders
 */
export function commonest(pixels, fromRow, toRow) {
  const size = PixelAnimals.SIZE
  const counts = new Map()
  for (let y = fromRow; y <= toRow; y++) {
    for (let x = 0; x < size; x++) {
      const colour = pixels[y * size + x]
      if (colour && colour !== INK) counts.set(colour, (counts.get(colour) ?? 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#444444'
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

// --- A tiny font: 3 x 5 -----------------------------------------------------

const FONT = {
  ' ': ['000', '000', '000', '000', '000'],
  A: ['010', '101', '111', '101', '101'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  N: ['1001', '1101', '1011', '1001', '1001'],
  O: ['111', '101', '101', '101', '111'],
  P: ['110', '101', '110', '100', '100'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  '!': ['1', '1', '1', '0', '1'],
  ':': ['0', '1', '0', '1', '0'],
  '>': ['100', '010', '001', '010', '100'],
  0: ['111', '101', '101', '101', '111'],
  1: ['01', '11', '01', '01', '01'],
  2: ['110', '001', '010', '100', '111'],
  3: ['111', '001', '011', '001', '111'],
  5: ['111', '100', '110', '001', '110'],
}
