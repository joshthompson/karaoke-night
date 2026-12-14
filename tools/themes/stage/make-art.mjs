/**
 * Draws the Stage card theme's pixel art, in extension/themes/stage/assets/,
 * after the Player's empty stage (tools/make-empty-stage-art.mjs), bigger:
 *
 * - scene.png: the stage, 320×180: a sparkly backdrop, a wooden floor with
 *   lights along its edge, speakers either side and a rug in the middle
 * - curtain.png: the left curtain, 160×180 (the right's the same, mirrored)
 * - valance.png: the curtain along the top, 320×24
 * - mic.png: the microphone on its stand, to stand in front of the singers
 * - audience.png: the audience from behind, 320×40, in front of it all
 *
 *   node tools/themes/stage/make-art.mjs
 */
import { assetPath, createCanvas, disc, gradient, outline, polygon, random, shade } from '../scene.mjs'

const THEME = 'stage'
const W = 320
const H = 180
const INK = '#1c1628'
const GOLD = '#f5c542'
const GOLD_DARK = '#b8862a'

/** Where the floor starts, its front edge, and the rug's middle */
export const FLOOR = { top: 112, front: 140, rug: 127 }

const rand = random(2001)
const scene = createCanvas(W, H)

// The backdrop: deep purple, lighter in the middle, with sparkles
gradient(scene, [[0, '#12082a'], [0.6, '#2b1356'], [1, '#3a1d6b']], 0, FLOOR.top)
for (let y = 0; y < FLOOR.top; y++) {
  for (let x = 0; x < W; x++) {
    const glow = Math.max(0, 1 - Math.hypot((x - W / 2) / 120, (y - 70) / 70))
    if (glow > 0) scene.tint(x, y, '#7a4fd0', glow * 0.35)
  }
}
for (let i = 0; i < 120; i++) {
  const x = Math.floor(rand() * W)
  const y = Math.floor(rand() * (FLOOR.top - 4))
  scene.set(x, y, rand() < 0.3 ? '#fff3c4' : '#b9a0ff')
  if (rand() < 0.15) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) scene.tint(x + dx, y + dy, '#fff3c4', 0.5)
}
// Lights hanging from the top, on a bar
scene.rect(0, 26, W, 2, '#120a1c')
for (let x = 40; x < W - 30; x += 40) {
  scene.rect(x, 28, 6, 5, '#2a2235')
  scene.rect(x + 1, 33, 4, 1, '#ffe9a8')
}

// The floor: planks, a lip at the front with lights along it, then dark
for (let y = FLOOR.top; y < FLOOR.front; y++) {
  const row = Math.floor((y - FLOOR.top) / 4)
  for (let x = 0; x < W; x++) {
    const joint = (x + row * 37) % 52 === 0
    const base = row % 2 ? '#7a4e27' : '#8a5a2e'
    scene.set(x, y, joint || (y - FLOOR.top) % 4 === 3 ? shade(base, 0.72) : base)
  }
}
scene.rect(0, FLOOR.top, W, 1, '#a8733d')
scene.rect(0, FLOOR.front, W, 4, '#b07a40')
scene.rect(0, FLOOR.front + 4, W, 1, '#5a3a1c')
scene.rect(0, FLOOR.front + 5, W, H - FLOOR.front - 5, '#1a0d14')
for (let x = 8; x < W; x += 16) {
  scene.rect(x, FLOOR.front + 1, 2, 2, '#ffd84a')
  scene.tint(x - 1, FLOOR.front + 1, '#ffd84a', 0.4)
  scene.tint(x + 2, FLOOR.front + 1, '#ffd84a', 0.4)
}

// The rug, where the singers stand
for (let y = FLOOR.rug - 7; y <= FLOOR.rug + 7; y++) {
  for (let x = W / 2 - 60; x <= W / 2 + 60; x++) {
    const d = Math.hypot((x - W / 2) / 58, (y - FLOOR.rug) / 7)
    if (d <= 1) scene.set(x, y, d > 0.82 ? '#d6a43a' : d > 0.74 ? '#5a1430' : (x + y) % 6 === 0 ? '#9a2a4a' : '#7a1d3a')
  }
}

// Speakers, either side
const speakers = createCanvas(W, H, { alpha: true })
for (const x of [38, W - 38 - 26]) {
  speakers.rect(x, 82, 26, 46, '#1b1720')
  speakers.rect(x + 1, 83, 24, 1, '#3a3442')
  for (const [cy, r] of [[94, 6], [114, 9]]) {
    disc(speakers, x + 13, cy, r, (px, py, d) => (d > 0.8 ? '#4a4452' : d < 0.3 ? '#5a5462' : '#0e0b12'))
  }
}
outline(speakers, colour => !!colour, INK)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (speakers.get(x, y)) scene.set(x, y, speakers.get(x, y))
scene.write(assetPath(THEME, 'scene.png'))

// The curtain: red velvet in folds, a gold fringe along the bottom
const curtain = createCanvas(160, H, { alpha: true })
for (let x = 0; x < 160; x++) {
  const fold = Math.sin(x / 6.5) * 0.6 + Math.sin(x / 2.7 + 1) * 0.15
  const colour = fold > 0.45 ? '#e0354a' : fold > 0.05 ? '#c41d36' : fold > -0.4 ? '#9a1028' : '#6e0716'
  for (let y = 0; y < H - 6; y++) curtain.set(x, y, colour)
  // The fringe, a tassel at each fold
  for (let y = H - 6; y < H; y++) {
    if (y < H - 3 || x % 3 !== 2) curtain.set(x, y, y === H - 6 ? GOLD_DARK : GOLD)
  }
}
curtain.rect(158, 0, 2, H, '#4a0410')
curtain.write(assetPath(THEME, 'curtain.png'))

// The valance: scalloped, with a gold trim and tassels
const valance = createCanvas(W, 24, { alpha: true })
for (let x = 0; x < W; x++) {
  const scallop = Math.sqrt(Math.max(0, 1 - ((x % 32 - 16) / 16) ** 2)) * 8
  const bottom = Math.round(12 + scallop)
  for (let y = 0; y < bottom; y++) {
    const fold = Math.sin(x / 4) > 0.3 ? '#c41d36' : '#a3142c'
    valance.set(x, y, y >= bottom - 2 ? GOLD : y === bottom - 3 ? GOLD_DARK : fold)
  }
  if (x % 32 === 16) {
    valance.rect(x - 1, bottom, 2, 2, GOLD)
    valance.rect(x - 2, bottom + 2, 4, 2, GOLD_DARK)
  }
}
valance.rect(0, 0, W, 3, '#7a0a1c')
valance.write(assetPath(THEME, 'valance.png'))

// The microphone, on its stand
const MIC = [
  '...KKK...',
  '..KSWSK..',
  '..KSSSK..',
  '..KDSDK..',
  '...KMK...',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '....M....',
  '...KMK...',
  '.KKMMMKK.',
  'KMMMMMMMK',
]
const mic = createCanvas(9, MIC.length, { alpha: true })
const MIC_COLOURS = { K: INK, S: '#c9c9d6', W: '#ffffff', D: '#8a8a9a', M: '#3a3a48' }
MIC.forEach((row, y) => [...row].forEach((char, x) => MIC_COLOURS[char] && mic.set(x, y, MIC_COLOURS[char])))
mic.write(assetPath(THEME, 'mic.png'))

// The audience from behind: heads, with all sorts of ears, lit at the top
// by the stage
const audience = createCanvas(W, 40, { alpha: true })
const crowd = random(77)
const SHADOW = '#0d0612'
for (let x = -6; x < W + 10; x += 17 + Math.floor(crowd() * 8)) {
  const cy = 22 + Math.floor(crowd() * 6)
  const r = 9 + Math.floor(crowd() * 3)
  const ears = Math.floor(crowd() * 4)
  disc(audience, x, cy, r, SHADOW)
  if (ears === 0) {
    // Pointy
    polygon(audience, [[x - r + 1, cy - 2], [x - r + 3, cy - r - 6], [x - 2, cy - r + 1]], SHADOW)
    polygon(audience, [[x + r - 1, cy - 2], [x + r - 3, cy - r - 6], [x + 2, cy - r + 1]], SHADOW)
  } else if (ears === 1) {
    // Round
    disc(audience, x - r + 2, cy - r + 2, 4, SHADOW)
    disc(audience, x + r - 2, cy - r + 2, 4, SHADOW)
  } else if (ears === 2) {
    // Long
    polygon(audience, [[x - 5, cy - r + 2], [x - 6, cy - r - 12], [x - 2, cy - r - 13], [x - 1, cy - r + 2]], SHADOW)
    polygon(audience, [[x + 1, cy - r + 2], [x + 3, cy - r - 12], [x + 7, cy - r - 11], [x + 5, cy - r + 2]], SHADOW)
  }
  audience.rect(x - r - 4, cy + r - 3, r * 2 + 8, 40, SHADOW)
}
// Lit along the top edges
for (let y = 1; y < 40; y++) {
  for (let x = 0; x < W; x++) {
    if (audience.get(x, y) === SHADOW && !audience.get(x, y - 1)) audience.set(x, y, '#4a2a6a')
  }
}
audience.write(assetPath(THEME, 'audience.png'))
