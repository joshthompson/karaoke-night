/**
 * Draws the Blue Screen card theme's cover background, in
 * extension/themes/blue-screen/assets/ (the card itself is all CSS):
 *
 * - cover.png: an old TV's blue screen, 640×360, brighter in the middle,
 *   with scanlines, in a dark bezel, for its playlists' covers
 *
 *   node tools/themes/blue-screen/make-art.mjs
 */
import { assetPath, createCanvas, mix } from '../scene.mjs'

const W = 640
const H = 360
const cover = createCanvas(W, H)
/** The screen's corners' roundness, and how far in it is from the edge */
const INSET = 14
const ROUND = 40

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    // Outside the screen's rounded corners: the bezel
    const cx = Math.max(INSET + ROUND - x, 0, x - (W - INSET - ROUND - 1))
    const cy = Math.max(INSET + ROUND - y, 0, y - (H - INSET - ROUND - 1))
    if (x < INSET || y < INSET || x >= W - INSET || y >= H - INSET || Math.hypot(cx, cy) > ROUND) {
      cover.set(x, y, '#111318')
      continue
    }
    const d = Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2))
    let colour = mix('#2f45ff', '#0a1494', Math.min(1, d * 0.85))
    if (y % 3 === 0) colour = mix(colour, '#000000', 0.22)
    cover.set(x, y, colour)
  }
}
cover.write(assetPath('blue-screen', 'cover.png'))
