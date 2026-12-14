/**
 * Pixel art singing animals, drawn from a number (the seed): singers' avatars,
 * and the stage picture (see tools/make-stage-art.mjs).
 *
 * The seed picks a species, a music genre (which dresses them: a cowboy hat
 * for country, a mohawk for punk...), colours, eyes and mouth. The same seed
 * always draws the same animal.
 *
 * They're bitmaps (shown with image-rendering: pixelated), not SVG rects,
 * which leave hairlines between rows when scaled.
 *
 * Only imageURL() uses browser APIs, so the rest also runs in Node.
 */

/** Avatars are SIZE x SIZE pixels */
const SIZE = 20
const INK = '#1c1628'
const WHITE = '#fbf8ff'

// --- Randomness ------------------------------------------------------------

/**
 * A seeded random number generator (mulberry32)
 * @param {number} seed
 * @returns {() => number} Numbers from 0 to 1
 */
function randomFrom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * @template T
 * @param {() => number} random
 * @param {T[]} list
 * @returns {T}
 */
const pick = (random, list) => list[Math.floor(random() * list.length)]

/** @returns {number} A new seed */
function newSeed() {
  return Math.floor(Math.random() * 2 ** 31)
}

// --- Colours ----------------------------------------------------------------

/** @typedef {[number, number, number] | string} Colour HSL, or any CSS colour */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/**
 * @param {Colour} colour
 * @param {number} lighter Lightness to add (negative for darker)
 * @param {number=} saturate
 * @returns {Colour}
 */
function tone(colour, lighter, saturate = 0) {
  if (typeof colour === 'string') return colour
  const [h, s, l] = colour
  return [h, clamp(s + saturate, 0, 100), clamp(l + lighter, 4, 97)]
}

/**
 * @param {Colour} colour
 * @returns {string} Hex
 */
function css(colour) {
  if (typeof colour === 'string') return colour
  const [h, s, l] = [colour[0], colour[1] / 100, colour[2] / 100]
  const f = n => {
    const k = (n + h / 30) % 12
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(value * 255).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

/**
 * Some natural colours, and sometimes a wild one
 * @param {() => number} random
 * @param {Colour[]} natural
 * @returns {Colour}
 */
function furColour(random, natural) {
  if (random() < 0.45) return [Math.floor(random() * 360), 45 + random() * 30, 55 + random() * 15]
  return pick(random, natural)
}

/** A bright colour, for hair, hats and such */
const bright = random => /** @type {Colour} */ ([Math.floor(random() * 360), 70 + random() * 25, 52 + random() * 12])

// --- Drawing ----------------------------------------------------------------

/** Pixels drawn together, outlined together */
class Layer {
  constructor() {
    /** @type {Map<number, Colour>} */
    this.pixels = new Map()
  }

  dot(x, y, colour) {
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) this.pixels.set(y * SIZE + x, colour)
    return this
  }

  /** A row from x0 to x1 */
  row(y, x0, x1, colour) {
    for (let x = x0; x <= x1; x++) this.dot(x, y, colour)
    return this
  }

  rect(x, y, width, height, colour) {
    for (let row = y; row < y + height; row++) this.row(row, x, x + width - 1, colour)
    return this
  }

  /** A dot and its mirror image on the other side */
  pair(x, y, colour) {
    return this.dot(x, y, colour).dot(SIZE - 1 - x, y, colour)
  }

  /** A row and its mirror image */
  rows(y, x0, x1, colour) {
    return this.row(y, x0, x1, colour).row(y, SIZE - 1 - x1, SIZE - 1 - x0, colour)
  }

  /**
   * Pixel art from strings: each character is a key of the palette, anything
   * else is left empty
   * @param {number} x
   * @param {number} y
   * @param {string[]} art
   * @param {Record<string, Colour>} palette
   * @param {boolean=} mirror Draw it on the other side too
   */
  art(x, y, art, palette, mirror = false) {
    art.forEach((line, row) => [...line].forEach((char, column) => {
      if (!(char in palette)) return
      this.dot(x + column, y + row, palette[char])
      if (mirror) this.dot(SIZE - 1 - (x + column), y + row, palette[char])
    }))
    return this
  }
}

class Picture {
  constructor() {
    /** @type {(string | null)[]} */
    this.pixels = new Array(SIZE * SIZE).fill(null)
    /**
     * The row above the picture, for the outline of anything that reaches
     * its top (ears, hats): shown where there's room for it (see
     * PixelAnimals.pixels' headroom)
     * @type {(string | null)[]}
     */
    this.above = new Array(SIZE).fill(null)
    /** @type {Set<number>} The sparkle or note in the corner: not the animal */
    this.decor = new Set()
  }

  /**
   * @param {Layer} layer
   * @param {boolean=} outline Draw a dark line around it
   */
  add(layer, outline = false) {
    if (outline) {
      for (const index of layer.pixels.keys()) {
        const x = index % SIZE
        const y = Math.floor(index / SIZE)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx
          const ny = y + dy
          if (ny === -1 && nx >= 0 && nx < SIZE) this.above[nx] = INK
          if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue
          if (!layer.pixels.has(ny * SIZE + nx)) this.set(ny * SIZE + nx, INK)
        }
      }
    }
    for (const [index, colour] of layer.pixels) this.set(index, css(colour))
  }

  /** (Anything drawn over the decor is the animal's) */
  set(index, colour) {
    this.pixels[index] = colour
    this.decor.delete(index)
  }

  /**
   * A dark line along the top of the animal, wherever it hasn't one: over
   * what isn't outlined (a flower crown, a headband), and what reaches the
   * top of the picture (in the row above)
   */
  closeTop() {
    const open = []
    this.pixels.forEach((colour, index) => {
      if (!colour || colour === INK || this.decor.has(index)) return
      const above = index - SIZE
      if (above < 0 ? !this.above[index] : !this.pixels[above] || this.decor.has(above)) open.push(above)
    })
    for (const index of open) {
      if (index < 0) this.above[index + SIZE] = INK
      else this.set(index, INK)
    }
  }
}

// --- Species ----------------------------------------------------------------

/**
 * @typedef {Object} Look
 * @property {Colour} fur
 * @property {Colour} dark
 * @property {Colour} light
 * @property {Colour} pink
 * @property {string} markings
 */

/**
 * @typedef {Object} Eyes Where the eyes are, for eyes, sunglasses and such
 * @property {number} x Left eye
 * @property {number} y
 * @property {number} width
 * @property {Colour=} colour
 */

/**
 * @typedef {Object} Species
 * @property {string} name
 * @property {Colour[]} colours
 * @property {(random: () => number) => Partial<Look>=} look Overrides
 * @property {(head: Layer, look: Look) => void} head Ears and head, outlined together
 * @property {((face: Layer, look: Look) => void)=} face Muzzle, nose, markings
 * @property {((back: Layer, look: Look) => void)=} back Behind the head (a mane)
 * @property {((ears: Layer, look: Look) => void)=} tallEars Drawn over hats
 * @property {Eyes=} eyes
 * @property {string=} mouth o, wide, teeth, beak or frog
 * @property {string[]=} markings
 */

/** The usual round head */
function headShape(layer, colour, wide = false) {
  layer.row(5, 6, 13, colour).row(6, 5, 14, colour)
  for (let y = 7; y <= 13; y++) layer.row(y, wide && y >= 8 && y <= 12 ? 3 : 4, wide && y >= 8 && y <= 12 ? 16 : 15, colour)
  layer.row(14, 5, 14, colour).row(15, 6, 13, colour)
}

const muzzle = (face, colour) => face.row(11, 8, 11, colour).row(12, 7, 12, colour).row(13, 7, 12, colour).row(14, 8, 11, colour)
const nose = (face, colour) => face.row(11, 9, 10, colour)

/** @type {Species[]} */
const SPECIES = [
  {
    name: 'cat',
    colours: [[28, 75, 58], [220, 8, 58], [35, 55, 82], [25, 35, 40], [0, 0, 93], [260, 8, 26]],
    markings: ['none', 'tabby', 'tuxedo', 'patch'],
    head(head, look) {
      headShape(head, look.fur)
      head.art(5, 1, ['#', '##', '#p#', '#pp#'], { '#': look.fur, p: look.pink }, true)
    },
    face(face, look) {
      nose(face, look.pink)
    },
  },
  {
    name: 'fox',
    colours: [[22, 85, 52], [10, 70, 44], [210, 10, 90], [30, 30, 35]],
    head(head, look) {
      headShape(head, look.fur)
      head.art(4, 0, ['#', '##', '#d#', '#dd#', '#ddd#'], { '#': look.fur, d: look.dark }, true)
    },
    face(face, look) {
      face.rows(11, 4, 6, WHITE).rows(12, 5, 8, WHITE).row(12, 9, 10, WHITE).row(13, 5, 14, WHITE).row(14, 6, 13, WHITE).row(15, 7, 12, WHITE)
      nose(face, INK)
    },
  },
  {
    name: 'dog',
    colours: [[38, 60, 60], [25, 45, 38], [40, 25, 92], [0, 0, 22], [210, 10, 62]],
    markings: ['none', 'patch'],
    head(head, look) {
      headShape(head, look.fur)
      head.art(1, 6, ['.dd', 'ddd', 'ddd', 'ddd', 'ddd', 'ddd', '.dd'], { d: look.dark }, true)
    },
    face(face, look) {
      muzzle(face, look.light)
      nose(face, INK)
    },
  },
  {
    name: 'bear',
    colours: [[25, 45, 35], [32, 60, 50], [0, 0, 18], [45, 25, 94]],
    head(head, look) {
      headShape(head, look.fur)
      head.art(4, 3, ['.##', '#d#', '###'], { '#': look.fur, d: look.dark }, true)
    },
    face(face, look) {
      muzzle(face, look.light)
      nose(face, INK)
    },
  },
  {
    name: 'panda',
    colours: [[0, 0, 96]],
    look: random => ({ fur: [0, 0, 96], dark: random() < 0.75 ? [250, 12, 18] : [Math.floor(random() * 360), 55, 40], markings: 'none' }),
    eyes: { x: 7, y: 9, width: 1, colour: WHITE },
    head(head, look) {
      headShape(head, look.fur)
      head.art(4, 3, ['.##', '###', '###'], { '#': look.dark }, true)
    },
    face(face, look) {
      face.art(6, 8, ['.#', '###', '###', '.#'], { '#': look.dark })
      face.art(11, 8, ['.#', '###', '###', '.#'], { '#': look.dark })
      nose(face, INK)
    },
  },
  {
    name: 'bunny',
    colours: [[0, 0, 95], [28, 35, 58], [220, 8, 66], [40, 45, 84]],
    mouth: 'teeth',
    head(head, look) {
      headShape(head, look.fur)
    },
    tallEars(ears, look) {
      ears.art(6, 0, ['##', '#p', '#p', '#p', '#p', '##'], { '#': look.fur, p: look.pink })
      ears.art(12, 0, ['##', 'p#', 'p#', 'p#', 'p#', '##'], { '#': look.fur, p: look.pink })
    },
    face(face, look) {
      nose(face, look.pink)
    },
  },
  {
    name: 'mouse',
    colours: [[230, 8, 66], [28, 30, 50], [0, 0, 94]],
    head(head, look) {
      headShape(head, look.fur)
      head.art(1, 2, ['.##.', '#pp#', '#pp#', '.##.'], { '#': look.fur, p: look.pink }, true)
    },
    face(face, look) {
      nose(face, look.pink)
    },
  },
  {
    name: 'pig',
    colours: [[350, 70, 80], [20, 50, 75], [0, 0, 30]],
    eyes: { x: 7, y: 8, width: 1 },
    head(head, look) {
      headShape(head, look.fur)
      head.art(4, 3, ['##', '.##'], { '#': look.dark }, true)
    },
    face(face, look) {
      face.row(10, 7, 12, look.dark).row(11, 7, 12, look.dark).dot(8, 10, INK).dot(11, 10, INK)
    },
  },
  {
    name: 'frog',
    colours: [[110, 55, 48], [85, 60, 52], [200, 65, 55], [50, 85, 55], [0, 65, 52]],
    eyes: { x: 6, y: 4, width: 2 },
    mouth: 'frog',
    head(head, look) {
      headShape(head, look.fur, true)
      head.art(5, 3, ['.##', '####', '####', '####'], { '#': look.fur }, true)
    },
  },
  {
    name: 'owl',
    colours: [[30, 35, 45], [220, 10, 55], [40, 15, 92]],
    eyes: { x: 6, y: 8, width: 2 },
    mouth: 'beak',
    head(head, look) {
      headShape(head, look.fur)
      head.art(4, 2, ['#', '##', '.##'], { '#': look.fur }, true)
    },
    face(face, look) {
      face.rows(7, 5, 8, look.light).rows(8, 5, 8, look.light).rows(9, 5, 8, look.light).rows(10, 6, 8, look.light)
    },
  },
  {
    name: 'penguin',
    colours: [[230, 15, 20], [210, 40, 38], [270, 20, 30]],
    mouth: 'beak',
    head(head, look) {
      headShape(head, look.fur)
    },
    face(face) {
      face.rows(7, 6, 8, WHITE).rows(8, 5, 9, WHITE).row(8, 9, 10, WHITE)
      for (let y = 9; y <= 13; y++) face.row(y, 5, 14, WHITE)
      face.row(14, 6, 13, WHITE)
    },
  },
  {
    name: 'monkey',
    colours: [[25, 40, 35], [35, 55, 48], [15, 30, 25]],
    head(head, look) {
      headShape(head, look.fur)
      head.art(1, 8, ['.##', '#l#', '#l#', '.##'], { '#': look.fur, l: look.light }, true)
    },
    face(face, look) {
      face.rows(7, 6, 8, look.light).rows(8, 5, 9, look.light).row(8, 9, 10, look.light)
      for (let y = 9; y <= 13; y++) face.row(y, 6, 13, look.light)
      face.row(14, 7, 12, look.light)
      face.dot(9, 11, look.dark).dot(10, 11, look.dark)
    },
  },
  {
    name: 'lion',
    colours: [[38, 65, 58], [30, 50, 75], [0, 0, 92]],
    back(back, look) {
      for (let y = 1; y <= 18; y++) {
        for (let x = 0; x < SIZE; x++) {
          // Round, with tufts all the way round
          const distance = Math.hypot(x - 9.5, y - 9.5)
          const tuft = Math.cos(Math.atan2(y - 9.5, x - 9.5) * 9) > 0.2 ? 1 : 0
          if (distance <= 7.6 + tuft) back.dot(x, y, look.dark)
        }
      }
    },
    head(head, look) {
      headShape(head, look.fur)
      head.art(5, 4, ['##'], { '#': look.fur }, true)
    },
    face(face, look) {
      muzzle(face, look.light)
      nose(face, [15, 40, 35])
    },
  },
]

// --- Genres -----------------------------------------------------------------

/**
 * @typedef {Object} Style What the genre draws, given the animal
 * @property {Look} look
 * @property {Eyes} eyes
 * @property {() => number} random
 */

/**
 * @typedef {Object} Genre
 * @property {string} name
 * @property {Colour[]} backgrounds
 * @property {Colour[] | ((random: () => number) => Colour)} shirts
 * @property {((back: Layer, style: Style) => void)=} back Behind the head (big hair)
 * @property {((front: Layer, style: Style) => void)=} hat Over the head, outlined
 * @property {((front: Layer, style: Style) => void)=} over Over the head, not outlined
 * @property {((shirt: Layer, colour: Colour, style: Style) => void)=} shirt
 * @property {boolean=} shades Sunglasses instead of eyes
 * @property {string=} decor note or sparkle
 */

/** Sunglasses over wherever the eyes are */
function shades(layer, eyes, lens, frame = INK) {
  const right = SIZE - eyes.x - eyes.width
  for (const x of [eyes.x, right]) layer.rect(x - 1, eyes.y, eyes.width + 2, 2, lens)
  layer.row(eyes.y, eyes.x + eyes.width + 1, right - 2, frame)
  layer.dot(eyes.x - 1, eyes.y, tone(lens, 35)).dot(right - 1, eyes.y, tone(lens, 35))
}

/** Checks, for plaid shirts */
function plaid(shirt, colour) {
  for (let y = 16; y < SIZE; y++) for (let x = 2; x < 18; x++) if ((x + y) % 3 === 0) shirt.dot(x, y, tone(colour, -14))
}

/** @type {Genre[]} */
const GENRES = [
  {
    name: 'rock',
    backgrounds: [[0, 60, 45], [18, 70, 50], [220, 12, 30]],
    shirts: [[260, 10, 18]],
    shades: true,
    shirt(shirt, colour, { random }) {
      shirt.art(12, 17, ['#.#', '.#.'], { '#': pick(random, [[0, 75, 55], [48, 90, 60], WHITE]) })
    },
  },
  {
    name: 'punk',
    backgrounds: [[320, 70, 55], [90, 70, 50], [190, 70, 45]],
    shirts: [[0, 65, 42], [140, 40, 30]],
    shirt: (shirt, colour) => plaid(shirt, colour),
    hat(front, { random }) {
      const colour = bright(random)
      front.art(8, 0, ['.#.#', '.##', '###.', '.###', '.##.', '.##'], { '#': colour })
    },
  },
  {
    name: 'metal',
    backgrounds: [[270, 40, 25], [350, 45, 25], [210, 25, 22]],
    shirts: [[260, 10, 16]],
    back(back, { random }) {
      const hair = pick(random, [[30, 25, 20], [45, 70, 65], [0, 0, 30], [20, 50, 35], bright(random)])
      back.row(4, 6, 13, hair).row(5, 4, 15, hair)
      for (let y = 6; y <= 18; y++) back.rows(y, 2, 4, hair)
    },
    shirt(shirt) {
      shirt.art(5, 18, ['#.#.#'], { '#': [0, 0, 70] }).art(11, 18, ['#.#.#'], { '#': [0, 0, 70] })
    },
  },
  {
    name: 'country',
    backgrounds: [[30, 70, 55], [195, 55, 62], [45, 60, 70]],
    shirts: [[210, 55, 45], [0, 55, 48]],
    shirt(shirt, colour, { random }) {
      plaid(shirt, colour)
      shirt.row(17, 7, 12, pick(random, [[0, 70, 48], [215, 70, 45]])).row(18, 8, 11, pick(random, [[0, 70, 48], [215, 70, 45]]))
    },
    hat(front, { random }) {
      const hat = pick(random, [[28, 50, 35], [35, 45, 62], [40, 20, 90], [0, 0, 20]])
      const band = pick(random, [[0, 65, 45], INK, [45, 80, 55]])
      front.row(1, 7, 8, hat).row(1, 11, 12, hat).row(2, 6, 13, hat).row(3, 6, 13, hat).row(4, 6, 13, band)
      front.row(5, 2, 17, hat).dot(1, 4, hat).dot(18, 4, hat)
    },
  },
  {
    name: 'pop',
    backgrounds: [[330, 70, 78], [270, 60, 78], [195, 70, 78]],
    shirts: random => [Math.floor(random() * 360), 70, 72],
    decor: 'sparkle',
    shirt(shirt, colour) {
      shirt.dot(5, 18, WHITE).dot(13, 19, WHITE).dot(8, 19, WHITE)
    },
    hat(front, { random }) {
      const bow = pick(random, [[330, 85, 60], [280, 70, 60], [0, 80, 55], [195, 80, 55]])
      front.art(12, 2, ['#...#', '##o##', '#...#'], { '#': bow, o: tone(bow, -18) })
    },
  },
  {
    name: 'disco',
    backgrounds: [[280, 55, 38], [230, 55, 38], [310, 60, 40]],
    shirts: [[45, 85, 58], WHITE, [190, 80, 55]],
    shades: true,
    decor: 'sparkle',
    back(back, { random }) {
      const hair = pick(random, [[25, 40, 25], [0, 0, 18], [300, 70, 55], [20, 85, 55], bright(random)])
      for (let y = 0; y <= 15; y++) {
        for (let x = 0; x < SIZE; x++) if (Math.hypot(x - 9.5, y - 7.5) <= 8.6) back.dot(x, y, hair)
      }
    },
    shirt(shirt) {
      shirt.rows(17, 5, 7, WHITE).rows(18, 6, 7, WHITE)
    },
  },
  {
    name: 'hip-hop',
    backgrounds: [[48, 90, 60], [175, 55, 45], [20, 80, 55]],
    shirts: random => pick(random, [WHITE, [0, 0, 20], bright(random)]),
    shirt(shirt) {
      const gold = [45, 90, 55]
      shirt.pair(6, 17, gold).pair(7, 18, gold).row(19, 8, 11, gold)
    },
    hat(front, { random }) {
      const cap = bright(random)
      front.row(3, 7, 12, cap).row(4, 5, 14, cap).row(5, 5, 14, cap).row(5, 1, 4, tone(cap, -15)).dot(9, 2, cap).dot(10, 4, WHITE)
    },
  },
  {
    name: 'jazz',
    backgrounds: [[225, 50, 30], [205, 60, 42], [180, 30, 32]],
    shirts: [[230, 15, 25], [30, 25, 30]],
    decor: 'note',
    shirt(shirt, colour, { random }) {
      const tie = pick(random, [[0, 70, 45], [45, 85, 55], [200, 70, 50]])
      shirt.rows(17, 6, 8, WHITE).rows(17, 7, 8, tie).rows(18, 8, 8, tie)
    },
    hat(front, { random }) {
      const hat = pick(random, [[230, 10, 25], [28, 40, 32], [40, 25, 80]])
      front.row(2, 7, 8, hat).row(2, 11, 12, hat).row(3, 6, 13, hat).row(4, 6, 13, hat).row(5, 6, 13, INK).row(6, 3, 16, hat)
    },
  },
  {
    name: 'reggae',
    backgrounds: [[140, 50, 35], [45, 80, 55], [0, 55, 40]],
    shirts: [[140, 50, 38], [45, 80, 55]],
    hat(front) {
      const [red, gold, green] = [[0, 70, 48], [48, 90, 55], [140, 60, 35]]
      front.row(0, 7, 12, red).row(1, 5, 14, red).row(2, 4, 15, gold).row(3, 3, 16, gold).row(4, 3, 16, green).row(5, 4, 15, green)
    },
  },
  {
    name: 'opera',
    backgrounds: [[345, 50, 32], [0, 55, 38], [280, 35, 30]],
    shirts: [[0, 0, 15]],
    shirt(shirt) {
      shirt.row(17, 7, 12, WHITE).row(18, 8, 11, WHITE).row(19, 9, 10, WHITE)
    },
    hat(front, { random }) {
      const band = pick(random, [[0, 70, 45], [280, 50, 45], [45, 80, 55]])
      front.rect(7, 0, 6, 3, [0, 0, 14]).row(3, 7, 12, band).row(4, 5, 14, [0, 0, 14])
    },
    over(front, { eyes }) {
      const gold = [45, 85, 55]
      const x = SIZE - eyes.x - eyes.width
      front.row(eyes.y - 1, x - 1, x + eyes.width, gold).row(eyes.y + 2, x - 1, x + eyes.width, gold)
      front.dot(x - 1, eyes.y, gold).dot(x - 1, eyes.y + 1, gold).dot(x + eyes.width, eyes.y, gold).dot(x + eyes.width, eyes.y + 1, gold)
      front.dot(x + eyes.width, eyes.y + 3, gold).dot(x + eyes.width + 1, eyes.y + 4, gold)
    },
  },
  {
    name: 'k-pop',
    backgrounds: [[200, 60, 80], [330, 60, 82], [160, 45, 75]],
    shirts: random => [Math.floor(random() * 360), 55, 80],
    decor: 'sparkle',
    hat(front, { random }) {
      const hair = pick(random, [[330, 70, 78], [165, 50, 70], [270, 55, 78], [50, 80, 75], [200, 70, 70]])
      front.row(3, 6, 13, hair).row(4, 4, 15, hair).row(5, 4, 15, hair).row(6, 4, 15, hair)
      front.row(7, 4, 9, hair).row(7, 13, 15, hair).row(8, 4, 7, hair).dot(15, 8, hair).dot(4, 9, hair)
    },
  },
  {
    name: 'electronic',
    backgrounds: [[240, 50, 18], [270, 55, 22], [190, 60, 20]],
    shirts: [[0, 0, 14]],
    decor: 'sparkle',
    shirt(shirt, colour, { random }) {
      shirt.row(18, 3, 16, pick(random, [[160, 100, 50], [300, 100, 60], [190, 100, 55]]))
    },
    hat(front, { random }) {
      const glow = pick(random, [[160, 100, 50], [300, 100, 60], [190, 100, 55], [60, 100, 55]])
      const band = [0, 0, 22]
      front.row(2, 6, 13, band).rows(3, 4, 5, band).rows(4, 3, 3, band).rows(5, 3, 3, band).rows(6, 3, 3, band)
      front.rect(2, 7, 3, 5, band).rect(15, 7, 3, 5, band).rect(2, 8, 1, 3, glow).rect(17, 8, 1, 3, glow)
    },
  },
  {
    name: 'folk',
    backgrounds: [[100, 25, 60], [40, 45, 80], [20, 45, 60]],
    shirts: [[20, 50, 45], [45, 60, 50], [80, 30, 40]],
    over(front, { random }) {
      front.row(5, 5, 14, [110, 45, 38])
      ;[5, 8, 11, 14].forEach(x => {
        const flower = pick(random, [[330, 75, 72], WHITE, [50, 90, 60], [270, 60, 70], [10, 80, 62]])
        front.dot(x, 4, flower).dot(x, 5, [45, 90, 55])
      })
    },
  },
  {
    name: 'emo',
    backgrounds: [[270, 15, 25], [0, 0, 22], [300, 25, 28]],
    shirts: [[0, 0, 12]],
    shirt(shirt, colour, { random }) {
      const stripe = pick(random, [[0, 70, 45], [330, 70, 55], [200, 70, 50]])
      shirt.row(18, 2, 17, stripe)
    },
    hat(front, { random }) {
      const hair = [0, 0, 12]
      const streak = pick(random, [[330, 80, 60], [0, 75, 50], [200, 80, 55], [280, 70, 60]])
      front.row(3, 5, 14, hair).row(4, 4, 15, hair).row(5, 4, 15, hair).row(6, 4, 13, hair).row(7, 4, 12, hair).row(8, 4, 10, hair).row(9, 4, 9, hair).row(10, 4, 8, hair).row(11, 4, 6, hair)
      front.row(5, 6, 9, streak).row(6, 6, 8, streak)
    },
  },
  {
    name: "'80s",
    backgrounds: [[175, 60, 45], [310, 60, 50], [50, 90, 60]],
    shirts: random => bright(random),
    decor: 'note',
    shirt(shirt, colour) {
      shirt.row(18, 2, 17, tone(colour, 25))
    },
    over(front, { random }) {
      const band = pick(random, [[320, 90, 60], [180, 90, 50], [55, 95, 55]])
      front.row(6, 4, 15, band).dot(6, 6, WHITE).dot(13, 6, WHITE)
    },
  },
]

// --- Avatars ----------------------------------------------------------------

/**
 * @typedef {Object} PixelAnimal
 * @property {string} species
 * @property {string} genre
 * @property {Picture} picture
 * @property {string} background
 */

/**
 * @param {number} seed
 * @param {boolean=} decor Draw a sparkle or note in the corner
 * @returns {PixelAnimal}
 */
function draw(seed, decor = true) {
  const random = randomFrom(seed)
  const species = pick(random, SPECIES)
  const genre = pick(random, GENRES)

  const fur = furColour(random, species.colours)
  /** @type {Look} */
  const look = {
    fur,
    dark: tone(fur, -16),
    light: tone(fur, 22, -10),
    pink: [350, 70, 78],
    markings: pick(random, species.markings ?? ['none']),
    ...species.look?.(random),
  }
  const eyes = species.eyes ?? { x: 7, y: 9, width: 1 }
  /** @type {Style} */
  const style = { look, eyes, random }

  const picture = new Picture()

  // Something in the corner
  const decorLayer = new Layer()
  const background = pick(random, genre.backgrounds)
  const decorColour = tone(background, typeof background !== 'string' && background[2] > 60 ? -18 : 22)
  if (genre.decor === 'sparkle' || (!genre.decor && random() < 0.5)) {
    decorLayer.art(random() < 0.5 ? 0 : 16, 1, ['.#.', '###', '.#.'], { '#': decorColour })
    decorLayer.dot(random() < 0.5 ? 2 : 17, 13, decorColour)
  } else {
    decorLayer.art(random() < 0.5 ? 0 : 16, 1, ['.##', '.#.', '.#.', '##.', '##.'], { '#': decorColour })
  }
  if (decor) {
    picture.add(decorLayer)
    for (const index of decorLayer.pixels.keys()) picture.decor.add(index)
  }

  // Hair and manes, behind everything
  const back = new Layer()
  species.back?.(back, look)
  genre.back?.(back, style)
  if (back.pixels.size) picture.add(back, true)

  // Shoulders
  const shirtColour = typeof genre.shirts === 'function' ? genre.shirts(random) : pick(random, genre.shirts)
  const shirt = new Layer().row(17, 4, 15, shirtColour).row(18, 3, 16, shirtColour).row(19, 3, 16, shirtColour)
  genre.shirt?.(shirt, shirtColour, style)
  picture.add(shirt, true)

  // Head
  const head = new Layer()
  species.head(head, look)
  picture.add(head, true)

  // Face
  const face = new Layer()
  if (look.markings === 'tabby') face.row(6, 9, 10, look.dark).dot(7, 6, look.dark).dot(12, 6, look.dark).row(7, 9, 10, look.dark)
  if (look.markings === 'tuxedo') {
    for (let y = 11; y <= 15; y++) face.row(y, y === 15 ? 6 : y === 14 ? 5 : 4, y === 15 ? 13 : y === 14 ? 14 : 15, WHITE)
  }
  if (look.markings === 'patch') face.row(8, 11, 13, look.dark).row(9, 11, 14, look.dark).row(10, 11, 14, look.dark).row(11, 12, 13, look.dark)
  species.face?.(face, look)
  if (random() < 0.6 && !genre.shades) face.pair(6, 11, [350, 75, 72])
  picture.add(face)

  // Eyes
  const eyeLayer = new Layer()
  if (genre.shades) {
    shades(eyeLayer, eyes, genre.name === 'disco' ? pick(random, [[300, 80, 55], [45, 90, 55], [190, 80, 50]]) : INK)
  } else {
    const kind = pick(random, ['open', 'open', 'happy', 'happy', 'wink'])
    const rightX = SIZE - eyes.x - eyes.width
    ;[eyes.x, rightX].forEach((x, side) => {
      const closed = kind === 'happy' || (kind === 'wink' && side === 1)
      if (closed) {
        eyeLayer.dot(x - 1, eyes.y + 1, INK).row(eyes.y, x, x + eyes.width - 1, INK).dot(x + eyes.width, eyes.y + 1, INK)
      } else if (eyes.width === 2) {
        eyeLayer.rect(x, eyes.y, 2, 2, WHITE).dot(side ? x : x + 1, eyes.y + 1, INK)
      } else {
        eyeLayer.dot(x, eyes.y, eyes.colour ?? INK).dot(x, eyes.y + 1, eyes.colour ?? INK)
      }
    })
  }
  picture.add(eyeLayer)

  // Singing mouth
  const mouth = new Layer()
  const tongue = [355, 75, 65]
  switch (species.mouth ?? pick(random, ['o', 'wide'])) {
    case 'o': mouth.row(12, 9, 10, INK).row(13, 9, 10, tongue); break
    case 'wide': mouth.row(12, 8, 11, INK).row(13, 8, 11, INK).row(13, 9, 10, tongue); break
    case 'teeth': mouth.row(12, 9, 10, WHITE).row(13, 9, 10, INK); break
    case 'frog': mouth.row(11, 6, 13, INK).row(12, 7, 12, INK).row(12, 8, 11, tongue).row(13, 8, 11, INK); break
    case 'beak': {
      const beak = [35, 95, 55]
      mouth.row(10, 9, 10, beak).row(11, 8, 11, beak).row(12, 9, 10, INK).row(13, 9, 10, beak)
      break
    }
  }
  picture.add(mouth)

  // Hats and hair, then ears that poke through them
  const hat = new Layer()
  genre.hat?.(hat, style)
  if (hat.pixels.size) picture.add(hat, true)
  const over = new Layer()
  genre.over?.(over, style)
  picture.add(over)
  if (species.tallEars) {
    const ears = new Layer()
    species.tallEars(ears, look)
    picture.add(ears, true)
  }

  // The microphone, held in both paws
  const mic = pick(random, [[0, 0, 20], [0, 0, 20], [45, 80, 50], [330, 70, 55], [0, 70, 45], [200, 60, 45]])
  const micLayer = new Layer()
    .row(14, 9, 10, [0, 0, 82]).row(15, 9, 10, [0, 0, 62]).dot(10, 14, [0, 0, 92])
    .rect(9, 16, 2, 4, mic)
    .dot(8, 17, look.fur).dot(11, 17, look.fur).dot(8, 18, look.fur).dot(11, 18, look.fur)
  picture.add(micLayer)
  picture.closeTop()

  return { species: species.name, genre: genre.name, picture, background: css(background) }
}

/** A standing animal's legs, in pixels (see standingPixels) */
const LEGS = 6
/**
 * Standing animals are SIZE wide and this tall: the picture, with its row of
 * headroom (see PixelAnimals.pixels), then a body and legs
 */
const STANDING_HEIGHT = 1 + SIZE + 5 + LEGS + 1

/**
 * The animal's commonest colour in some rows, other than its outline: fur on
 * the head, the shirt on the shoulders
 * @param {(string | null)[]} pixels From PixelAnimals.pixels()
 * @param {number} fromRow
 * @param {number} toRow
 * @returns {string}
 */
function commonest(pixels, fromRow, toRow) {
  const counts = new Map()
  for (let y = fromRow; y <= toRow; y++) {
    for (let x = 0; x < SIZE; x++) {
      const colour = pixels[y * SIZE + x]
      if (colour && colour !== INK) counts.set(colour, (counts.get(colour) ?? 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#444444'
}

/**
 * @param {string} hex '#rrggbb'
 * @param {number} amount 0 to 1
 * @returns {string} '#rrggbb', that much as bright
 */
function darker(hex, amount) {
  return '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * amount).toString(16).padStart(2, '0')).join('')
}

/**
 * Draws pixels onto a new canvas, as a PNG data URL (in the browser only)
 * @param {(string | null)[]} pixels A row at a time
 * @param {number} width
 * @param {number} height
 * @param {string=} background
 * @returns {string}
 */
function pngURL(pixels, width, height, background) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, width, height)
  }
  pixels.forEach((colour, index) => {
    if (!colour) return
    context.fillStyle = colour
    context.fillRect(index % width, Math.floor(index / width), 1, 1)
  })
  return canvas.toDataURL('image/png')
}

/** @type {Map<number | string, string>} Pictures drawn so far */
const imageCache = new Map()

export const PixelAnimals = {
  SIZE,
  newSeed,

  /**
   * @param {number} seed
   * @returns {{ species: string, genre: string }}
   */
  describe(seed) {
    const { species, genre } = draw(seed)
    return { species, genre }
  },

  /**
   * The animal's pixels, a row at a time: hex colours, or null where it's
   * see-through (only without the background). SIZE x SIZE, or with
   * headroom a row taller: a row on top, so the outline along the top of its
   * head (or hat, or ears) is never cut off.
   * @param {number} seed
   * @param {boolean=} background On its coloured square, with a sparkle or note
   * @param {boolean=} headroom
   * @returns {(string | null)[]}
   */
  pixels(seed, background = true, headroom = false) {
    const animal = draw(seed, background)
    const pixels = headroom ? [...animal.picture.above, ...animal.picture.pixels] : animal.picture.pixels
    return background ? pixels.map(colour => colour ?? animal.background) : pixels
  },

  /**
   * A PNG data URL of the animal on its background (in the browser only)
   * @param {number} seed
   * @param {boolean=} headroom A row taller, so the top of its outline shows
   *   (see pixels)
   * @returns {string}
   */
  imageURL(seed, headroom = false) {
    const key = headroom ? `headroom:${seed}` : seed
    let url = imageCache.get(key)
    if (!url) {
      url = pngURL(PixelAnimals.pixels(seed, true, headroom), SIZE, SIZE + (headroom ? 1 : 0))
      imageCache.set(key, url)
    }
    return url
  },

  /**
   * A PNG data URL of three animals singing together: two at the back, one in
   * front, on a stage coloured background (in the browser only). Twice the
   * size of imageURL(), so the animals come out at half the size.
   * @param {number[]} seeds Three seeds: back left, back right, front
   * @returns {string}
   */
  crowdImageURL(seeds) {
    const key = `crowd:${seeds.join(',')}`
    let url = imageCache.get(key)
    if (url) return url
    const canvas = document.createElement('canvas')
    canvas.width = SIZE * 2
    canvas.height = SIZE * 2
    const context = canvas.getContext('2d')
    context.fillStyle = '#5a1a85'
    context.fillRect(0, 0, canvas.width, canvas.height)
    // (Where each animal's top row goes: there's room above it for the row
    // of headroom, its outline)
    const places = [[1, 7], [19, 7], [10, 20]]
    seeds.slice(0, 3).forEach((seed, i) => {
      const [left, top] = [places[i][0], places[i][1] - 1]
      PixelAnimals.pixels(seed, false, true).forEach((colour, index) => {
        if (!colour) return
        context.fillStyle = colour
        context.fillRect(left + (index % SIZE), top + Math.floor(index / SIZE), 1, 1)
      })
    })
    url = canvas.toDataURL('image/png')
    imageCache.set(key, url)
    return url
  },

  /**
   * A PNG data URL of a mystery singer: an animal's silhouette on a stage
   * coloured background, for a song nobody's been picked to sing yet (in
   * the browser only)
   * @returns {string}
   */
  mysteryImageURL() {
    const key = 'mystery'
    let url = imageCache.get(key)
    if (!url) {
      const pixels = PixelAnimals.pixels(PixelAnimals.seedFromName('Somebody'), false).map(colour => colour && '#8e5cc4')
      url = pngURL(pixels, SIZE, SIZE, '#3d1060')
      imageCache.set(key, url)
    }
    return url
  },

  /** Standing animals are SIZE wide and this tall (see standingPixels) */
  STANDING_HEIGHT,

  /**
   * The animal standing up, holding its microphone: its picture, then a body
   * in its shirt and legs below it, cut out. SIZE wide and STANDING_HEIGHT
   * tall, a row at a time: hex colours, or null where it's see-through.
   * @param {number} seed
   * @returns {(string | null)[]}
   */
  standingPixels(seed) {
    // (A row of headroom on top, so it's a row taller)
    const animal = PixelAnimals.pixels(seed, false, true)
    const top = SIZE + 1
    /** @type {(string | null)[]} */
    const pixels = Array(SIZE * STANDING_HEIGHT).fill(null)
    const set = (x, y, colour) => {
      if (x >= 0 && x < SIZE) pixels[y * SIZE + x] = colour
    }
    const shirt = commonest(animal, 18, 20)
    const shade = darker(shirt, 0.7)
    // How wide the shoulders are, along the bottom row
    const bottom = [...Array(SIZE).keys()].filter(x => animal[(top - 1) * SIZE + x])
    const [from, to] = [Math.min(...bottom), Math.max(...bottom)]
    const waist = Math.round((to - from) * 0.15)
    for (let y = 0; y < 5; y++) {
      for (let x = from + waist; x <= to - waist; x++) {
        const edge = x === from + waist || x === to - waist
        set(x, top + y, edge ? '#0b0712' : y === 4 ? shade : shirt)
      }
    }
    const middle = Math.round((from + to) / 2)
    for (let y = 5; y < 5 + LEGS; y++) {
      for (const x of [middle - 3, middle - 2, middle + 1, middle + 2]) set(x, top + y, '#2b2340')
    }
    for (const x of [middle - 4, middle - 3, middle - 2, middle + 1, middle + 2, middle + 3]) {
      set(x, top + 5 + LEGS, '#120c1c')
    }
    animal.forEach((colour, index) => {
      if (colour) pixels[index] = colour
    })
    return pixels
  },

  /**
   * A PNG data URL of the animal standing up, cut out (in the browser only):
   * for the Player's stage (see stage-animals.mjs)
   * @param {number} seed
   * @returns {string}
   */
  standingImageURL(seed) {
    const key = `standing:${seed}`
    let url = imageCache.get(key)
    if (!url) {
      url = pngURL(PixelAnimals.standingPixels(seed), SIZE, STANDING_HEIGHT)
      imageCache.set(key, url)
    }
    return url
  },

  /**
   * A seed for a name, for anyone who hasn't been given one
   * @param {string} name
   * @returns {number}
   */
  seedFromName(name) {
    return [...name.toLowerCase()].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261)
  },

  /**
   * A new seed that doesn't look like any of the others: a different species
   * and genre where it can
   * @param {number[]} taken
   * @returns {number}
   */
  uniqueSeed(taken) {
    const others = taken.map(seed => PixelAnimals.describe(seed))
    let best = newSeed()
    let bestScore = -1
    for (let attempt = 0; attempt < 60; attempt++) {
      const seed = newSeed()
      const { species, genre } = PixelAnimals.describe(seed)
      const score = (others.some(other => other.species === species) ? 0 : 2)
        + (others.some(other => other.genre === genre) ? 0 : 1)
        + (others.some(other => other.species === species && other.genre === genre) ? 0 : 4)
      if (score > bestScore) [best, bestScore] = [seed, score]
      if (score === 7) break
    }
    return best
  },
}
