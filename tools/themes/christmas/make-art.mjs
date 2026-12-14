/**
 * Draws the Christmas card theme's pixel art, in extension/themes/christmas/assets/:
 *
 * - scene.png: a snowy night, 320×180: a crescent moon and stars, snowy
 *   hills with pine woods, a village's lit windows, and a Christmas tree
 *   with presents under it on the right. The middle's left fairly plain,
 *   for the card's sign.
 * - snow-far.png, snow-near.png: snowflakes to tile and drift down over it
 * - santa-hat.png: for the singers' animals
 * - star.png: for the top of the tree
 *
 *   node tools/themes/christmas/make-art.mjs
 */
import { assetPath, createCanvas, disc, gradient, mix, outline, polygon, random, shade, stars } from '../scene.mjs'

const THEME = 'christmas'
const W = 320
const H = 180
const INK = '#0b1426'
const SNOW = '#f2f6ff'
const SNOW_SHADE = '#cfdcf3'

/** Where the tree stands, its tip, and its foot */
export const TREE = { x: 288, top: 52, bottom: 150 }

const rand = random(1225)
const scene = createCanvas(W, H)

// Sky, moon, stars
gradient(scene, [[0, '#060b26'], [0.5, '#102056'], [1, '#2a4785']], 0, 132)
const moon = { x: 42, y: 30, r: 12 }
for (let y = 0; y < 70; y++) {
  for (let x = 0; x < 100; x++) {
    const d = Math.hypot(x - moon.x, y - moon.y)
    if (d < moon.r + 14) scene.tint(x, y, '#5a78c0', 0.35 * Math.min(1, 1 - (d - moon.r) / 14))
  }
}
disc(scene, moon.x, moon.y, moon.r, (x, y) => {
  // A crescent: the moon, less a disc to the right of it
  if (Math.hypot(x + 0.5 - (moon.x + 6), y + 0.5 - (moon.y - 4)) < moon.r - 1) return null
  return x < moon.x - 6 ? '#fff4cc' : '#ffeaa8'
})
stars(scene, rand, {
  count: 150, top: 0, bottom: 104, colours: ['#ffffff', '#cfe0ff', '#fff2b0', '#9fb6e8'],
  skip: (x, y) => Math.hypot(x - moon.x, y - moon.y) < moon.r + 4,
})

/** A hill's top, along x */
const far = x => 116 + 5 * Math.sin(x / 23) + 3 * Math.sin(x / 9 + 1)
const near = x => 134 + 4 * Math.sin(x / 31 + 2) + 2 * Math.sin(x / 13)

/** A snowy pine: dark, its tiers tipped with snow */
function pine(x, base, height, colour, snow) {
  const tiers = 3
  for (let i = 0; i < tiers; i++) {
    const top = base - height + i * height / (tiers + 1)
    const bottom = top + height / 2
    const half = (2 + i * 2.2) * height / 14
    polygon(scene, [[x, top], [x + half, bottom], [x - half, bottom]], colour)
    scene.line(Math.round(x - half), Math.round(bottom) - 1, Math.round(x + half) - 1, Math.round(bottom) - 1, snow, 2)
  }
  scene.set(x, Math.round(base - height), snow)
}

// Far hills, with woods
for (let x = 0; x < W; x++) {
  for (let y = Math.round(far(x)); y < H; y++) scene.set(x, y, y - far(x) < 2 ? '#c5d5f2' : mix('#a7bce4', '#8aa2d2', Math.min(1, (y - far(x)) / 20)))
}
for (let i = 0; i < 34; i++) {
  const x = Math.floor(rand() * W)
  if (x > 70 && x < 250 && rand() < 0.6) continue
  pine(x, far(x) + 4, 8 + rand() * 7, '#2c4a72', '#dfe9ff')
}

// The village: snowy roofs and warm windows
function house(x, base, width, height, wall) {
  const roof = Math.round(width * 0.55)
  scene.rect(x, base - height, width, height, wall)
  for (let yy = base - height; yy < base; yy += 3) scene.line(x, yy, x + width - 1, yy, shade(wall, 0.85), 1)
  polygon(scene, [[x - 2, base - height + 1], [x + width / 2, base - height - roof], [x + width + 2, base - height + 1]], SNOW)
  polygon(scene, [[x - 2, base - height + 1], [x + width / 2, base - height - roof], [x + width / 2, base - height + 1]], '#ffffff')
  scene.line(x - 2, base - height + 1, x + width + 1, base - height + 1, SNOW_SHADE)
  scene.rect(x + width - 6, base - height - roof + 2, 3, 5, shade(wall, 0.8))
  scene.rect(x + width - 6, base - height - roof + 1, 3, 1, SNOW)
  const windows = Math.max(1, Math.floor((width - 4) / 7))
  for (let i = 0; i < windows; i++) {
    const wx = x + 3 + i * 7
    scene.rect(wx, base - height + 4, 4, 4, '#ffd36b')
    scene.set(wx + 1, base - height + 5, '#fff3c4')
    scene.line(wx, base - height + 6, wx + 3, base - height + 6, shade(wall, 0.6))
    scene.line(wx + 2, base - height + 4, wx + 2, base - height + 7, shade(wall, 0.6))
  }
  scene.rect(x + Math.floor(width / 2) - 1, base - 6, 3, 6, '#3b2416')
}
house(10, 132, 20, 14, '#7c3a2c')
house(36, 136, 16, 12, '#4d5a7c')
house(222, 133, 16, 12, '#6b4a2e')

// Near hills, then the snow in front
for (let x = 0; x < W; x++) {
  for (let y = Math.round(near(x)); y < H; y++) scene.set(x, y, y - near(x) < 2 ? '#ffffff' : mix(SNOW, SNOW_SHADE, Math.min(1, (y - near(x)) / 30)))
}
for (const x of [6, 62, 244]) pine(x, near(x) + 6, 20, '#1d3a5a', '#f2f6ff')
for (let x = 0; x < W; x++) {
  const top = 152 + 2 * Math.sin(x / 17) + Math.sin(x / 5)
  for (let y = Math.round(top); y < H; y++) scene.set(x, y, y > top + 3 && rand() < 0.03 ? SNOW_SHADE : SNOW)
  scene.set(x, Math.round(top), '#ffffff')
}

// The Christmas tree, tiers of green, snow along each, baubles and tinsel,
// a star on top, and presents under it
const tree = createCanvas(W, H, { alpha: true })
const tiers = [[0, 22, 12], [16, 42, 19], [34, 66, 25], [54, 92, 30]]
for (const [from, to, half] of tiers) {
  polygon(tree, [[TREE.x, TREE.top + from], [TREE.x + half, TREE.top + to], [TREE.x - half, TREE.top + to]], (x, y) => {
    const light = x < TREE.x - (y - TREE.top - from) * 0.15
    return light ? '#2e8a4c' : x > TREE.x + 3 ? '#14502b' : '#1f6b3a'
  })
}
outline(tree, colour => !!colour, INK)
for (const [, to, half] of tiers) {
  for (let x = TREE.x - half + 1; x < TREE.x + half; x++) if ((x + to) % 3) tree.set(x, TREE.top + to - 1, '#e8f0ff')
}
for (let i = 0; i < 4; i++) {
  // Tinsel, sweeping across each tier
  const [, to, half] = tiers[i]
  tree.line(TREE.x - half + 4, TREE.top + to - 6, TREE.x + half - 3, TREE.top + to - 12, '#f5c542', 2)
}
const baubles = ['#e0303a', '#f5c542', '#3a7bd5', '#e9e9f2', '#e0303a']
for (let i = 0; i < 26; i++) {
  const y = TREE.top + 10 + Math.floor(rand() * 80)
  const tier = tiers.find(([from, to]) => y - TREE.top < to - 3 && y - TREE.top > from + 4)
  if (!tier) continue
  const width = tier[2] * (y - TREE.top - tier[0]) / (tier[1] - tier[0]) - 3
  const x = Math.round(TREE.x + (rand() * 2 - 1) * width)
  if (tree.get(x, y) === null || tree.get(x + 1, y + 1) === null) continue
  const colour = baubles[i % baubles.length]
  tree.rect(x, y, 2, 2, colour)
  tree.set(x, y, mix(colour, '#ffffff', 0.6))
}
tree.rect(TREE.x - 3, TREE.top + 93, 6, 6, '#5a3520')
tree.rect(TREE.x - 3, TREE.top + 93, 2, 6, '#6e4428')
// (The star's drawn twinkling by the card: see .xmas-star)
const presents = [[262, 142, 12, 9, '#d62b36', '#f5c542'], [276, 146, 10, 6, '#2e7bd1', '#ffffff'], [302, 140, 13, 11, '#2e8a4c', '#e0303a'], [290, 147, 9, 6, '#f5c542', '#d62b36']]
for (const [x, y, w, h, colour, ribbon] of presents) {
  tree.rect(x, y, w, h, colour)
  tree.rect(x + w - 3, y, 3, h, shade(colour, 0.8))
  tree.rect(x + Math.floor(w / 2) - 1, y, 2, h, ribbon)
  tree.rect(x, y + Math.floor(h / 2) - 1, w, 1, ribbon)
  tree.set(x + Math.floor(w / 2) - 2, y - 1, ribbon)
  tree.set(x + Math.floor(w / 2) + 1, y - 1, ribbon)
}
outline(tree, (colour, x, y) => !!colour && y > 138, INK)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (tree.get(x, y)) scene.set(x, y, tree.get(x, y))

scene.write(assetPath(THEME, 'scene.png'))

// Snowflakes to tile: small far ones, bigger near ones
for (const [name, count, size, seed] of [['snow-far.png', 60, 1, 7], ['snow-near.png', 16, 2, 11]]) {
  const tile = createCanvas(160, 90, { alpha: true })
  const flakes = random(seed)
  for (let i = 0; i < count; i++) {
    const x = Math.floor(flakes() * 160)
    const y = Math.floor(flakes() * 90)
    tile.rect(x, y, size, size, size > 1 && flakes() < 0.5 ? '#dfe9ff' : '#ffffff')
  }
  tile.write(assetPath(THEME, name))
}

// A Santa hat: a red cone flopping over to the right, its bobble hanging,
// on a white trim
const HAT = [
  '.....KKKKK........',
  '...KKRRRRRKK......',
  '..KRRRRRRRRRK.....',
  '..KRRRRRRRRRRKK...',
  '.KRRRRRRRRRRRRDK..',
  '.KRRRRRRRKKKKRDKK.',
  '.KRRRRRRK...KKDWWK',
  'KWWWWWWWWK..KWWWWK',
  'KWWWWWWWWWK.KWWWWK',
  'KGGGGGGGGGK..KWWK.',
  '.KKKKKKKKK....KK..',
]
const hat = createCanvas(HAT[0].length, HAT.length, { alpha: true })
const HAT_COLOURS = { K: '#2a1015', R: '#d62b36', D: '#a81b28', W: '#ffffff', G: '#d5dbe6' }
HAT.forEach((row, y) => [...row].forEach((char, x) => HAT_COLOURS[char] && hat.set(x, y, HAT_COLOURS[char])))
hat.write(assetPath(THEME, 'santa-hat.png'))

// The star on top of the tree (the card makes it twinkle)
const STAR = [
  '......K......',
  '.....KYK.....',
  '.....KYK.....',
  '....KYWYK....',
  'KKKKKYWYKKKKK',
  'KYYYYWWWYYYYK',
  '.KYYYYWYYYYK.',
  '..KYYYYYYYK..',
  '...KYYYYYK...',
  '...KYYOYYK...',
  '..KYYOKOYYK..',
  '..KYOK.KOYK..',
  '..KKK...KKK..',
]
const star = createCanvas(STAR[0].length, STAR.length, { alpha: true })
const STAR_COLOURS = { K: '#5a3a08', Y: '#ffd84a', W: '#fff6c8', O: '#e0a21c' }
STAR.forEach((row, y) => [...row].forEach((char, x) => STAR_COLOURS[char] && star.set(x, y, STAR_COLOURS[char])))
star.write(assetPath(THEME, 'star.png'))
