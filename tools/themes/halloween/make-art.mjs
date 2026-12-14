/**
 * Draws the Halloween card theme's pixel art, in extension/themes/halloween/assets/:
 *
 * - scene.png: a spooky night, 320×180: a purple sky going orange at the
 *   bottom, a big orange moon, a haunted house on a hill in front of it,
 *   bare trees, an iron fence, a graveyard, and jack-o'-lanterns. The
 *   middle's left fairly plain, for the card's sign.
 * - bat.png: a bat, its two frames side by side (16×9 each), to flap
 * - witch-hat.png: for the singers' animals
 *
 *   node tools/themes/halloween/make-art.mjs
 */
import { assetPath, createCanvas, disc, dither, gradient, mix, outline, polygon, random, shade, stars, thick } from '../scene.mjs'

const THEME = 'halloween'
const W = 320
const H = 180
const INK = '#0c0614'
const NIGHT = '#140a1f'
const GLOW = '#ffcc4d'

/** Where the jack-o'-lanterns are (the card makes their glow flicker) */
export const PUMPKINS = [[276, 163, 9], [300, 168, 7], [42, 166, 7]]

const rand = random(1031)
const scene = createCanvas(W, H)

// Sky, moon, stars
gradient(scene, [[0, '#0d0420'], [0.45, '#2d0f4d'], [0.75, '#6a1f5e'], [0.92, '#b9474f'], [1, '#e8823a']], 0, 140)
const moon = { x: 258, y: 46, r: 30 }
for (let y = 0; y < 110; y++) {
  for (let x = 180; x < W; x++) {
    const d = Math.hypot(x - moon.x, y - moon.y)
    if (d < moon.r + 22) scene.tint(x, y, '#ff9a4a', 0.3 * Math.min(1, 1 - (d - moon.r) / 22))
  }
}
const craters = [[-9, -8, 6], [8, 4, 8], [-4, 14, 4], [13, -12, 3], [-16, 6, 3]]
disc(scene, moon.x, moon.y, moon.r, (x, y, distance) => {
  const crater = craters.find(([dx, dy, r]) => Math.hypot(x + 0.5 - moon.x - dx, y + 0.5 - moon.y - dy) < r)
  const base = distance > 0.9 ? '#f08a2a' : x - moon.x + y - moon.y > 18 ? '#f59a34' : '#ffb347'
  return crater ? shade(base, 0.86) : base
})
stars(scene, rand, {
  count: 70, top: 0, bottom: 80, colours: ['#ffffff', '#e8d0ff', '#ffd9a8'],
  skip: (x, y) => Math.hypot(x - moon.x, y - moon.y) < moon.r + 6,
})

/** A hill's top, along x */
const far = x => 124 + 4 * Math.sin(x / 19) + 3 * Math.sin(x / 7 + 2)
for (let x = 0; x < W; x++) {
  for (let y = Math.round(far(x)); y < H; y++) scene.set(x, y, '#2a1240')
}

/** A bare tree: a crooked trunk, branching, twigs at the ends */
function tree(x, base, height, lean, seed) {
  const grow = random(seed)
  const branch = (x0, y0, angle, length, width) => {
    const x1 = x0 + Math.cos(angle) * length
    const y1 = y0 - Math.sin(angle) * length
    thick(scene, x0, y0, x1, y1, NIGHT, width)
    if (length < 4) return
    const forks = width > 2 ? 2 : 1 + Math.round(grow())
    for (let i = 0; i <= forks; i++) {
      branch(x1, y1, angle + (grow() - 0.5) * 1.6, length * (0.55 + grow() * 0.2), width * 0.6)
    }
  }
  branch(x, base, Math.PI / 2 + lean, height * 0.45, 4)
}
tree(20, 150, 70, 0.15, 3)
tree(58, 144, 46, -0.2, 8)
tree(222, 136, 38, 0.25, 5)

// The haunted house, on its hill, in front of the moon
for (let x = 150; x < W; x++) {
  const near = Math.exp(-(((x - 262) / 50) ** 4))
  const top = Math.min(far(x), 124 - 28 * near)
  // (Darker the nearer, dithered into the hills behind)
  for (let y = Math.round(top); y < H; y++) scene.set(x, y, dither(x, y, Math.min(1, near * 1.6)) ? '#1d0d2c' : '#2a1240')
}
const house = createCanvas(W, H, { alpha: true })
house.rect(244, 72, 46, 28, NIGHT)
polygon(house, [[240, 73], [267, 54], [294, 73]], NIGHT)
// Its crooked tower, and a chimney
house.rect(280, 52, 12, 48, NIGHT)
polygon(house, [[277, 53], [287, 30], [295, 53]], NIGHT)
house.line(287, 30, 289, 25, NIGHT)
house.rect(252, 56, 4, 10, NIGHT)
house.rect(232, 84, 14, 16, NIGHT)
polygon(house, [[230, 85], [239, 77], [248, 85]], NIGHT)
// Lit windows, some broken, the door ajar
for (const [x, y, w, h] of [[250, 78, 5, 6], [260, 78, 5, 6], [284, 62, 4, 6], [284, 76, 4, 6], [236, 88, 4, 5]]) {
  house.rect(x, y, w, h, GLOW)
  house.set(x + 1, y + 1, '#fff1b8')
  house.line(x, y + Math.floor(h / 2), x + w - 1, y + Math.floor(h / 2), NIGHT)
}
house.rect(271, 78, 4, 5, '#3a1f4d')
house.rect(266, 88, 6, 10, '#8a4f1c')
house.rect(266, 88, 3, 10, GLOW)
house.line(242, 98, 291, 98, NIGHT)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (house.get(x, y)) scene.set(x, y, house.get(x, y))

// The ground, an iron fence along it, and the graveyard in front
for (let x = 0; x < W; x++) {
  const top = 146 + 2 * Math.sin(x / 13) + Math.sin(x / 4)
  for (let y = Math.round(top); y < H; y++) scene.set(x, y, y - top < 1 ? '#3b2056' : rand() < 0.05 ? '#2a1540' : '#1f0f30')
}
for (let x = 0; x < W; x += 5) {
  scene.line(x, 136, x, 149, '#0a0510')
  scene.set(x, 135, '#0a0510')
  scene.set(x - 1, 136, '#0a0510')
  scene.set(x + 1, 136, '#0a0510')
}
scene.line(0, 139, W - 1, 139, '#0a0510')
scene.line(0, 146, W - 1, 146, '#0a0510')

const graves = createCanvas(W, H, { alpha: true })
/** A gravestone: rounded or a cross */
function grave(x, base, width, height, cross) {
  const stone = '#6b5a85'
  if (cross) {
    graves.rect(x + Math.floor(width / 2) - 1, base - height, 3, height, stone)
    graves.rect(x, base - height + 3, width, 3, stone)
  } else {
    graves.rect(x, base - height + Math.floor(width / 2), width, height - Math.floor(width / 2), stone)
    disc(graves, x + width / 2, base - height + width / 2, width / 2, stone)
    graves.line(x + 2, base - height + 5, x + width - 3, base - height + 5, '#4c3e63')
    graves.line(x + 2, base - height + 8, x + width - 4, base - height + 8, '#4c3e63')
  }
  graves.line(x, base - height + 2, x, base - 1, '#8f7cab')
}
grave(6, 172, 11, 16, false)
grave(64, 160, 9, 13, true)
grave(232, 164, 12, 17, false)
grave(252, 154, 9, 12, true)
grave(310, 160, 10, 14, false)
outline(graves, colour => !!colour, INK)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (graves.get(x, y)) scene.set(x, y, graves.get(x, y))

// Jack-o'-lanterns, lit up
const pumpkins = createCanvas(W, H, { alpha: true })
for (const [cx, cy, r] of PUMPKINS) {
  for (const dx of [-r * 0.45, r * 0.45, 0]) {
    disc(pumpkins, cx + dx, cy, r * 0.62, (x, y) => (x < cx + dx - r * 0.2 ? '#ff9c2a' : dx === 0 ? '#f07d16' : '#e06a10'))
  }
  pumpkins.rect(Math.round(cx) - 1, Math.round(cy - r * 0.75), 2, 3, '#3f6b22')
  // The face: two eyes, a jagged grin
  const eye = Math.max(1, Math.round(r / 4))
  polygon(pumpkins, [[cx - r * 0.45, cy - 1], [cx - r * 0.45 + eye, cy - 1 - eye * 1.5], [cx - r * 0.45 + eye * 2, cy - 1]], GLOW)
  polygon(pumpkins, [[cx + r * 0.45 - eye * 2, cy - 1], [cx + r * 0.45 - eye, cy - 1 - eye * 1.5], [cx + r * 0.45, cy - 1]], GLOW)
  for (let x = Math.round(cx - r * 0.5); x <= Math.round(cx + r * 0.5); x++) {
    const tooth = (x - Math.round(cx)) % 3 === 0
    pumpkins.line(x, Math.round(cy + 2), x, Math.round(cy + 2 + (tooth ? 1 : 2)), GLOW)
  }
}
outline(pumpkins, colour => !!colour && colour !== GLOW, INK)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (pumpkins.get(x, y)) scene.set(x, y, pumpkins.get(x, y))

scene.write(assetPath(THEME, 'scene.png'))

/** Pixel art from rows of letters */
function sprite(rows, colours) {
  const canvas = createCanvas(Math.max(...rows.map(row => row.length)), rows.length, { alpha: true })
  rows.forEach((row, y) => [...row].forEach((char, x) => colours[char] && canvas.set(x, y, colours[char])))
  return canvas
}

// A bat, wings up, then wings down
const BAT = [
  'K..............K' + '................',
  'KK....K..K....KK' + '................',
  'KKK...KKKK...KKK' + '......K..K......',
  'KKKK.KKRKRK.KKKK' + '......KKKK......',
  '.KKKKKKKKKKKKKK.' + '.....KRKRK......',
  '..KKKKKKKKKKKK..' + '..KKKKKKKKKKKK..',
  '...KK..KK..KK...' + '.KKKKKKKKKKKKKK.',
  '................' + 'KKK.KK.KK.KK.KKK',
  '................' + 'K..............K',
]
sprite(BAT, { K: '#1a0b26', R: '#ff4a3a' }).write(assetPath(THEME, 'bat.png'))

// A witch's hat, its tip bent over, a purple band and a buckle
const HAT = [
  '.............KK.....',
  '...........KKPK.....',
  '..........KPPK......',
  '.........KPPK.......',
  '........KPPPK.......',
  '.......KPPPPPK......',
  '.......KPPPPPK......',
  '......KPPPPPPPK.....',
  '......KVVVYVVVK.....',
  '.....KVVVYKYVVVK....',
  'KKKKKKPPPPPPPPPKKKKK',
  'KPPPPPPPPPPPPPPPPPPK',
  '.KKKKKKKKKKKKKKKKKK.',
]
sprite(HAT, { K: '#0c0614', P: '#3a2058', V: '#8a3cc8', Y: '#ffcc4d' }).write(assetPath(THEME, 'witch-hat.png'))
