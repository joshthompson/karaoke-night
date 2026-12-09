/**
 * Draws the extension's icons from the pixel logo in extension/scripts/svg.mjs:
 *
 * - extension/icons/icon-16.png, icon-32.png, icon-48.png: the toolbar and extensions
 *   page sizes, filling the whole icon
 * - extension/icons/icon-128.png: the Chrome Web Store size, 96px of art with 16px
 *   of clear space around it, as the store asks
 * - extension/assets/logo.png: one pixel per art pixel, for the popup and setup guide
 *   (shown with image-rendering: pixelated)
 *
 *   node tools/make-icons.mjs
 */
import { createCanvas, hex, rgb } from './pixel-canvas.mjs'
import { LOGO_PIXELS } from '../extension/scripts/svg.mjs'

const SIZE = LOGO_PIXELS.length

/** The square fades from the top colour to the bottom one, a row at a time */
const SQUARE_TOP = '#6a2fb5'
const SQUARE_BOTTOM = '#3a1873'

const COLOURS = {
  m: '#ece6f7',
  h: '#ffffff',
  d: '#a99cc9',
  g: '#5b4a85',
  b: '#ff5c86',
  s: '#ffe066',
}

/**
 * @param {number} x
 * @param {number} y
 * @returns {string | null} The colour of an art pixel, or null if it's clear
 */
function colourAt(x, y) {
  const character = LOGO_PIXELS[y][x]
  if (character === '.') return null
  if (character === '#') {
    const amount = y / (SIZE - 1)
    const top = rgb(SQUARE_TOP)
    const bottom = rgb(SQUARE_BOTTOM)
    return hex(top.map((value, i) => value + (bottom[i] - value) * amount))
  }
  return COLOURS[character]
}

/**
 * @param {URL} file
 * @param {number} scale Image pixels per art pixel
 * @param {number=} padding Clear image pixels around the art
 */
function draw(file, scale, padding = 0) {
  const size = SIZE * scale + padding * 2
  const canvas = createCanvas(size, size, { alpha: true })
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const colour = colourAt(x, y)
      if (colour) canvas.rect(padding + x * scale, padding + y * scale, scale, scale, colour)
    }
  }
  canvas.write(file)
}

draw(new URL('../extension/icons/icon-16.png', import.meta.url), 1)
draw(new URL('../extension/icons/icon-32.png', import.meta.url), 2)
draw(new URL('../extension/icons/icon-48.png', import.meta.url), 3)
draw(new URL('../extension/icons/icon-128.png', import.meta.url), 6, 16)
draw(new URL('../extension/assets/logo.png', import.meta.url), 1)
