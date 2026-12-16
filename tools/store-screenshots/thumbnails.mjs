/**
 * The made-up songs' thumbnails, as pixel art (no YouTube in the pictures),
 * for the pages that run the extension with a made-up night (see
 * fake-extension.js): /thumbs/song0.png … song9.png. Used by
 * tools/make-store-screenshots.mjs and youtube/video/make-video.mjs.
 */
import { createCanvas, dither } from '../pixel-canvas.mjs'

/** @returns {Map<string, Buffer>} PNGs, by the path they're served at */
export function thumbnails() {
  const made = new Map()
  const W = 64, H = 36, SCALE = 6
  // [animal seed, top colour, bottom colour, light colour]
  const SCENES = [
    [172, '#1b0b3a', '#6a2fb5', '#ffe066'], [446, '#0b2a3a', '#1f8a9a', '#ff8fc7'], [390, '#3a0b25', '#c2306f', '#7ad7ff'],
    [22, '#0e2a12', '#3f9a3a', '#ffe066'], [913, '#2a1a05', '#c27a1a', '#ff7ad9'], [57, '#0b1a3a', '#2f5ad0', '#ffe066'],
    [301, '#2a0b3a', '#9a2fb5', '#9dff8a'], [777, '#3a1a0b', '#d0502f', '#7ad7ff'], [64, '#0b3a33', '#1a9a7a', '#ffb35c'],
    [128, '#1a0b2a', '#5a2fa0', '#ff5c86'],
  ]
  const NOTES = ['#ff7ad9', '#7ad7ff', '#ffe066', '#9dff8a']
  SCENES.forEach(([seed, top, bottom, light], n) => {
    const small = createCanvas(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) small.set(x, y, dither(x, y, y / H) ? bottom : top)
    // A spotlight
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(x - 40) < 4 + y * 0.45) small.tint(x, y, light, 0.18)
    // The stage, a singer and some notes
    small.rect(0, H - 5, W, 5, '#160a22')
    small.rect(0, H - 5, W, 1, light)
    small.animal(seed, 30, H - 23)
    for (let i = 0; i < 4; i++) {
      const x = 6 + i * 6 + (i % 2) * 2, y = 6 + (i % 3) * 5, colour = NOTES[(i + n) % NOTES.length]
      small.rect(x, y + 3, 2, 2, colour)
      small.rect(x + 1, y, 1, 4, colour)
      small.set(x + 2, y, colour)
    }
    small.text(3, H - 11, 'KARAOKE', '#ffffff')
    const big = createCanvas(W * SCALE, H * SCALE)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const colour = small.get(x, y)
      if (colour) big.rect(x * SCALE, y * SCALE, SCALE, SCALE, colour)
    }
    made.set(`/thumbs/song${n}.png`, big.png())
  })
  return made
}
