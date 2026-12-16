/**
 * The video's pictures. Every scene is built once, then placed from the
 * time alone by seek(seconds), which make-video.mjs calls for each frame.
 *
 * The scenes, and when, are in timeline.mjs; the words are in
 * words/<language>.json (served as /words.json); the extension's own
 * screens are at /shots/ (see screens.mjs), with where things are on them
 * in /shots/boxes.json.
 */
import { PixelAnimals } from '../extension/scripts/pixel-animals.mjs'
import { BEAT, LENGTH, SCENES, SEARCH, KEY_CHANGES, at, sung } from './timeline.mjs'
import { THEMES } from './screens.mjs'

const words = await (await fetch('/words.json')).json()
const boxes = await (await fetch('/shots/boxes.json')).json()
const stage = document.querySelector('#stage')
// Right-to-left languages light their words up from the right (see .rtl in video.css), and
// Turkish needs its own lang for its dotted and dotless i when upper-cased
const language = new URLSearchParams(location.search).get('lang') ?? 'en'
if (['ar', 'fa', 'he', 'ur'].includes(language)) document.body.classList.add('rtl')
if (language === 'tr') document.documentElement.lang = 'tr'
// The song, in this language's words, on the same tune
const { CHORUS, HOOK, SEND_OFF } = sung(words.song.lyrics)

// --- Helpers -----------------------------------------------------------------

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))
/** How far t is from `from` to `to`, 0 to 1 */
const span = (t, from, to) => clamp((t - from) / (to - from))
const easeOut = p => 1 - (1 - p) ** 3
const easeInOut = p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2)
const easeBack = p => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2
const mix = (from, to, p) => from + (to - from) * p
/** How far through the beat, 0 to 1 */
const beatPhase = t => ((t / BEAT) % 1 + 1) % 1
/** Up and down once a beat: 0 on the beat, 1 halfway */
const hop = t => Math.sin(Math.PI * beatPhase(t))
/** A kick on each beat: 1 on the beat, falling away */
const kick = t => (1 - beatPhase(t)) ** 4

/** The same "random" every time */
function randomFrom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let r = state
    r = Math.imul(r ^ (r >>> 15), r | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function el(tag, className, parent, html) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (html != null) element.innerHTML = html
  parent?.append(element)
  return element
}
const style = (element, styles) => Object.assign(element.style, styles)
const escape = text => text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`)
/** *These words* stand out */
const marked = text => escape(text).replace(/\*([^*]+)\*/g, '<em>$1</em>')
const image = (src, className, parent) => {
  const img = el('img', className, parent)
  img.src = src
  return img
}
const seconds = name => SCENES[name].map(bar => at(bar))

// --- Pixel art, drawn each frame -----------------------------------------------

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
const dither = (x, y, amount) => amount * 16 > BAYER[y % 4][x % 4] + 0.5
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

/** Stars twinkling, a canvas 240x135 to fill the screen */
function makeStars(parent, seed = 3) {
  const canvas = el('canvas', 'stars pixel', parent)
  canvas.width = 240
  canvas.height = 135
  const context = canvas.getContext('2d')
  const random = randomFrom(seed)
  const stars = Array.from({ length: 140 }, () => ({
    x: Math.floor(random() * 240), y: Math.floor(random() ** 1.3 * 135), bright: random() < 0.2,
    phase: random() * Math.PI * 2, speed: 1 + random() * 3, colour: random() < 0.5 ? '#b9a8ff' : '#ffffff',
  }))
  return t => {
    context.clearRect(0, 0, 240, 135)
    for (const star of stars) {
      context.globalAlpha = clamp(0.35 + 0.65 * Math.sin(t * star.speed + star.phase))
      context.fillStyle = star.colour
      context.fillRect(star.x, star.y, 1, 1)
      if (star.bright) {
        context.globalAlpha *= 0.5
        context.fillRect(star.x - 1, star.y, 3, 1)
        context.fillRect(star.x, star.y - 1, 1, 3)
      }
    }
    context.globalAlpha = 1
  }
}

const titleArt = image('/extension/assets/title-card.png')

/**
 * The fake karaoke video's picture: the title card's sunset (its own
 * art), with the neon floor rushing towards us and the stars twinkling.
 * 192x108.
 */
function makeVideoArt(parent) {
  const W = 192, H = 108, HORIZON = 66
  const canvas = el('canvas', 'art pixel', parent)
  canvas.width = W
  canvas.height = H
  const context = canvas.getContext('2d')
  const random = randomFrom(11)
  const twinkles = Array.from({ length: 24 }, () => ({ x: Math.floor(random() * W), y: Math.floor(random() * HORIZON * 0.6), phase: random() * 7 }))
  const FLOOR = ['#2a0b45', '#14062a', '#0b0418'].map(rgb)
  const PINK = rgb('#ff3fb4'), CYAN = rgb('#6fe3ff'), GLOW = rgb('#ff7ab0'), EDGE = rgb('#ff8fc7')
  const floor = context.createImageData(W, H - HORIZON)
  return t => {
    context.drawImage(titleArt, 0, 0)
    // The floor, from scratch
    const pixels = Array.from({ length: W * (H - HORIZON) }, (_, i) => {
      const x = i % W, y = Math.floor(i / W) + HORIZON
      const position = Math.min((y - HORIZON) / (H - HORIZON), 0.9999) * (FLOOR.length - 1)
      const index = Math.floor(position)
      return [...(dither(x, y, position - index) ? FLOOR[index + 1] : FLOOR[index])]
    })
    const tint = (x, y, colour, amount) => {
      if (x < 0 || x >= W || y < HORIZON || y >= H) return
      const pixel = pixels[(y - HORIZON) * W + x]
      for (let c = 0; c < 3; c++) pixel[c] += (colour[c] - pixel[c]) * amount
    }
    // The sun's reflection
    for (let y = HORIZON + 1; y < HORIZON + 14; y += 2) {
      const half = Math.round((30 - (y - HORIZON) * 1.6) * 0.8)
      for (let dx = -half; dx <= half; dx++) tint(Math.round(W / 2 + dx), y, GLOW, 0.45)
    }
    // Lines across, coming towards us
    const phase = (t * 1.1) % 1
    for (let i = 0; i < 12; i++) {
      const y = Math.round(HORIZON + (H - HORIZON) * ((i + phase) / 11) ** 2)
      for (let x = 0; x < W; x++) tint(x, y, PINK, 0.75)
    }
    // Lines running away, meeting in the middle of the horizon
    for (let i = -12; i <= 12; i++) {
      const [x0, x1] = [W / 2 + i * 4, W / 2 + i * 26]
      for (let step = 0; step <= H - HORIZON; step++) tint(Math.round(x0 + (x1 - x0) * step / (H - HORIZON)), HORIZON + step, CYAN, 0.7)
    }
    for (let x = 0; x < W; x++) pixels[x] = [...EDGE]
    pixels.forEach((pixel, i) => floor.data.set([...pixel.map(Math.round), 255], i * 4))
    context.putImageData(floor, 0, HORIZON)
    for (const star of twinkles) {
      context.globalAlpha = clamp(Math.sin(t * 3 + star.phase))
      context.fillStyle = '#ffffff'
      context.fillRect(star.x, star.y, 1, 1)
    }
    context.globalAlpha = 1
  }
}

/** A disco ball turning, 28x28 */
function makeDiscoBall(parent) {
  const canvas = el('canvas', 'pixel abs', parent)
  canvas.width = 28
  canvas.height = 28
  const context = canvas.getContext('2d')
  return { canvas, draw: t => {
    context.clearRect(0, 0, 28, 28)
    const turn = Math.floor(t * 8)
    for (let y = 0; y < 28; y++) {
      for (let x = 0; x < 28; x++) {
        const [dx, dy] = [x + 0.5 - 14, y + 0.5 - 14]
        if (Math.hypot(dx, dy) > 13) continue
        const tile = (Math.floor((x + turn) / 2) + Math.floor(y / 2)) % 2
        const lit = -(dx + dy) / 18
        const shades = tile ? ['#4c4c6a', '#8888a8', '#c9c9dd', '#ffffff'] : ['#3a3a56', '#6c6c88', '#a0a0b8', '#e4e4f0']
        context.fillStyle = shades[clamp(Math.floor((lit + 1) * 2), 0, 3)]
        context.fillRect(x, y, 1, 1)
      }
    }
    // A glint, moving round
    const glint = [[8, 8], [12, 6], [17, 9], [10, 13]][Math.floor(t * 2) % 4]
    context.fillStyle = '#ffffff'
    context.fillRect(glint[0] - 2, glint[1], 5, 1)
    context.fillRect(glint[0], glint[1] - 2, 1, 5)
  } }
}

/** Confetti, bursting from a point at a time; a full-screen canvas */
function makeConfetti(parent, bursts) {
  const canvas = el('canvas', 'abs', parent)
  canvas.width = 1920
  canvas.height = 1080
  style(canvas, { left: 0, top: 0, zIndex: 40 })
  const context = canvas.getContext('2d')
  const COLOURS = ['#ff7ad9', '#7ad7ff', '#ffe066', '#9dff8a', '#b98cff', '#ffffff']
  const pieces = bursts.flatMap(({ time, x, y, count = 90, seed = 1 }) => {
    const random = randomFrom(seed)
    return Array.from({ length: count }, () => {
      const angle = -Math.PI / 2 + (random() - 0.5) * Math.PI * 1.1
      const speed = 700 + random() * 1100
      return { time, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 10 + Math.floor(random() * 3) * 4, colour: COLOURS[Math.floor(random() * COLOURS.length)], spin: random() * 10 }
    })
  })
  return t => {
    context.clearRect(0, 0, 1920, 1080)
    for (const piece of pieces) {
      const dt = t - piece.time
      if (dt < 0 || dt > 3) continue
      const drag = 1 - Math.exp(-dt * 2.2)
      const x = piece.x + piece.vx * drag / 2.2
      const y = piece.y + piece.vy * drag / 2.2 + 520 * dt * dt
      if (y > 1100) continue
      // (Flipping over as it falls)
      const width = piece.size * Math.abs(Math.cos(dt * piece.spin))
      context.globalAlpha = 1 - span(dt, 2.2, 3)
      context.fillStyle = piece.colour
      context.fillRect(Math.round(x - width / 2), Math.round(y), Math.max(4, Math.round(width)), piece.size)
    }
    context.globalAlpha = 1
  }
}

/** An animal standing, from its seed, so many screen pixels to its pixel */
function animal(seed, scale, parent) {
  const img = image(PixelAnimals.standingImageURL(seed), 'pixel abs', parent)
  style(img, { width: `${20 * scale}px`, height: `${PixelAnimals.STANDING_HEIGHT * scale}px`, transformOrigin: '50% 100%' })
  return img
}

/** The singers' animals: Jamie, Remi and Link (see fake-extension.js) */
const JAMIE = 172, REMI = 446, LINK = 390
/** Everyone in the band, as on the channel banner */
const BAND = [915, 286, 22, JAMIE, REMI, LINK, 471, 397]

// --- Words that light up -------------------------------------------------------

/**
 * A line of words lit up part by part, karaoke style
 * @param {{ text: string, start: number, end: number }[]} parts
 */
function karaokeLine(parent, parts, className = '') {
  const line = el('div', `karaoke ${className}`, parent)
  const spans = parts.map(part => {
    const element = el('span', 'part', line)
    element.append(part.text)
    el('span', 'sung', element).textContent = part.text
    return { element, part }
  })
  return {
    element: line,
    update(t) {
      for (const { element, part } of spans) element.style.setProperty('--sung', span(t, part.start, part.end))
    },
  }
}

/** Any words, lit up word by word from one time to another (as long as each word is) */
function wiped(text, from, to) {
  const parts = text.match(/\S+\s*/g) ?? [text]
  const total = parts.reduce((sum, part) => sum + part.trim().length + 1, 0)
  let time = from
  return parts.map(part => {
    const length = (to - from) * (part.trim().length + 1) / total
    const timed = { text: part, start: time, end: time + length }
    time += length
    return timed
  })
}

// --- The fake karaoke video ------------------------------------------------------

/**
 * The Player showing a karaoke video: the picture, the lyrics, and the
 * Player's bar of who's up next
 * @param {{ width: number, height: number, slots: { line: number, from: number, to: number, parts: any[] }[][], lyricSize: number, lyricTop: number }} options
 *   slots: each of the lyrics' places (top, bottom), with the lines it shows when
 */
function makeVideo(parent, { width, height, slots, lyricSize, lyricTop }) {
  const video = el('div', 'video', parent)
  style(video, { width: `${width}px`, height: `${height}px` })
  const zoom = el('div', 'layer', video)
  const draw = makeVideoArt(zoom)
  el('div', 'dim', video)
  const lyrics = el('div', 'lyrics', video)
  style(lyrics, { top: `${lyricTop}px`, fontSize: `${lyricSize}px` })
  const places = slots.map(lines => {
    const place = el('div', '', lyrics)
    style(place, { position: 'relative', height: '1.2em', width: '100%', display: 'flex', justifyContent: 'center' })
    return lines.map(line => ({ ...line, ...karaokeLine(place, line.parts) }))
  })
  for (const lines of places) for (const line of lines) style(line.element, { position: 'absolute' })
  const upNext = image('/shots/up-next.png', 'up-next', video)
  return {
    element: video,
    zoom,
    upNext,
    update(t) {
      draw(t)
      for (const lines of places) {
        for (const line of lines) {
          const shown = t >= line.from && t < line.to
          line.element.style.display = shown ? 'block' : 'none'
          if (shown) line.update(t)
        }
      }
    },
  }
}

/** The song's lines in two places, top and bottom, as karaoke videos do: each place shows its next line once it's done with the last */
function songSlots(timed, linesShown, from, to) {
  const byLine = new Map()
  for (const part of timed) byLine.set(part.line, [...(byLine.get(part.line) ?? []), part])
  const lines = linesShown.map(line => ({ line, parts: byLine.get(line), start: byLine.get(line)[0].start, end: byLine.get(line).at(-1).end }))
  const slots = [[], []]
  lines.forEach((line, i) => {
    const slot = slots[i % 2]
    const previous = slot.at(-1)
    if (previous) previous.to = previous.end + 0.4
    slot.push({ ...line, from: previous ? previous.end + 0.4 : from, to })
  })
  return slots
}

// --- Scenes ------------------------------------------------------------------------

/** @type {{ from: number, to: number, element: HTMLElement, update: (t: number) => void }[]} */
const scenes = []
function scene(name, build) {
  const [from, to] = seconds(name)
  const element = el('div', `scene ${name}`, stage)
  const update = build(element, from, to)
  scenes.push({ from, to, element, update })
}

/** The header at the top: a headline and maybe some words under it */
function header(parent, { title, text }) {
  return el('div', 'header', parent, `<h1>${marked(title)}</h1>${text ? `<p>${marked(text)}</p>` : ''}`)
}

/** Headers taking turns: each [from, to] */
function headers(parent, list) {
  const elements = list.map(({ words: header_, from, to }) => ({ element: header(parent, header_), from, to }))
  return t => {
    for (const { element, from, to } of elements) {
      const p = span(t, from, from + 0.3) * (1 - span(t, to - 0.2, to))
      style(element, { opacity: p, transform: `translateY(${(1 - easeOut(span(t, from, from + 0.3))) * 30}px)` })
    }
  }
}

/** The neon sign, the logo and the name (not translated: it's the name) */
function sign(parent) {
  const element = el('div', 'sign', parent, '<div class="brand"><img class="pixel" src="/extension/assets/logo.png" alt=""><h1>Karaoke Night</h1></div>')
  return element
}

// The intro: the synthwave night, a disco ball, the band hopping on, and the sign
scene('intro', (element, from) => {
  const art = el('div', 'layer', element)
  const drawArt = makeVideoArt(art)
  const dim = el('div', 'layer', element)
  const ball = makeDiscoBall(element)
  style(ball.canvas, { width: '224px', height: '224px', left: `${960 - 112}px` })
  const string = el('div', 'abs', element)
  style(string, { left: '957px', width: '6px', background: '#8a8a9a', top: 0 })
  const neon = sign(element)
  const tagline = karaokeLine(element, wiped(words.tagline, at(3), at(3, 3.4)), 'wipe abs')
  style(tagline.element, { left: '50%', top: '680px', fontSize: '64px', translate: '-50% 0' })
  const band = BAND.map(seed => animal(seed, 6, element))
  const drawConfetti = makeConfetti(element, [{ time: at(2), x: 960, y: 520, count: 70, seed: 4 }])
  return t => {
    drawArt(t)
    style(dim, { background: `rgb(10 3 24 / ${mix(0.75, 0.4, span(t, from, at(2)))})` })
    // The ball drops in
    const drop = easeBack(span(t, from + 0.2, from + 1.6))
    const ballTop = mix(-260, 60, drop)
    ball.draw(t)
    style(ball.canvas, { top: `${ballTop}px` })
    style(string, { height: `${Math.max(0, ballTop + 10)}px` })
    // The sign, on the kick
    const shown = easeBack(span(t, at(2), at(2) + 0.45))
    const pulse = t >= at(2) ? 1 + 0.02 * kick(t) : 1
    style(neon, { opacity: span(t, at(2), at(2) + 0.15), transform: `translate(-50%, -50%) scale(${mix(0.3, 1, shown) * pulse})`, top: '470px' })
    tagline.update(t)
    style(tagline.element, { opacity: span(t, at(2, 3), at(3)) })
    // The band hops on, an eighth apart, then hops along to the beat
    band.forEach((img, i) => {
      const enter = at(1) + i * BEAT / 2
      const up = easeBack(span(t, enter, enter + 0.35))
      const bounce = t >= at(2) ? hop(t + (i % 2) * BEAT / 2) * 22 : 0
      style(img, { left: `${40 + i * 235}px`, top: `${1050 - 198 + (1 - up) * 300 - bounce}px` })
    })
    drawConfetti(t)
  }
})

// Two screens: a laptop with Karaoke Controls, a TV with the Player
scene('twoScreens', (element, from) => {
  element.classList.add('night')
  const drawStars = makeStars(element, 5)
  const head = header(element, { title: words.twoScreens.title })

  const laptop = el('div', 'laptop abs', element, '<div class="lid"><img src="/shots/controls.png" alt=""></div><div class="base"></div>')
  style(laptop, { left: '110px', top: '270px', width: '760px' })
  const tv = el('div', 'tv abs', element, '<div class="screen"></div><div class="stand"></div>')
  style(tv, { left: '1000px', top: '230px', width: '820px' })
  const screen = tv.querySelector('.screen')
  const tvVideo = makeVideo(screen, {
    width: 792, height: 433, lyricSize: 40, lyricTop: 250,
    slots: songSlots(HOOK, [0, 1], from, Infinity),
  })

  const controlsLabel = el('div', 'device-label', element, `<b>${escape(words.twoScreens.controls.name)}</b><p>${marked(words.twoScreens.controls.text)}</p>`)
  style(controlsLabel, { left: '490px', top: '850px' })
  const playerLabel = el('div', 'device-label', element, `<b>${escape(words.twoScreens.player.name)}</b><p>${marked(words.twoScreens.player.text)}</p>`)
  style(playerLabel, { left: '1410px', top: '850px' })

  // Jamie at the laptop; Remi and Link singing in front of the TV
  const jamie = animal(JAMIE, 5, element)
  const remi = animal(REMI, 5, element)
  const link = animal(LINK, 5, element)

  return t => {
    drawStars(t)
    tvVideo.update(t)
    style(head, { opacity: span(t, from, from + 0.3) })
    // In they come
    const laptopIn = easeOut(span(t, at(4), at(4, 1.5)))
    const tvIn = easeOut(span(t, at(4, 1), at(4, 2.5)))
    // Then each in the spotlight: the laptop, then the TV, then both
    const laptopLight = t < at(8) ? 1 : t < at(9, 2) ? 1 - 0.55 * span(t, at(8), at(8) + 0.3) : mix(0.45, 1, span(t, at(9, 2), at(9, 2.5)))
    const tvLight = t < at(6) ? 1 : t < at(8) ? 1 - 0.55 * span(t, at(6), at(6) + 0.3) : mix(0.45, 1, span(t, at(8), at(8) + 0.3))
    style(laptop, { opacity: laptopIn, filter: `brightness(${laptopLight})`, transform: `translateX(${(1 - laptopIn) * -700}px) scale(${t >= at(6) && t < at(8) ? 1.03 : 1})` })
    style(tv, { opacity: tvIn, filter: `brightness(${tvLight})`, transform: `translateX(${(1 - tvIn) * 700}px) scale(${t >= at(8) && t < at(9, 2) ? 1.03 : 1})` })
    style(controlsLabel, { opacity: span(t, at(6), at(6) + 0.3), transform: `translate(0, ${(1 - easeOut(span(t, at(6), at(6) + 0.4))) * 30}px)` })
    style(playerLabel, { opacity: span(t, at(8), at(8) + 0.3), transform: `translate(0, ${(1 - easeOut(span(t, at(8), at(8) + 0.4))) * 30}px)` })
    // The animals pop up when their screen's lit, and bob along
    const pop = (img, start, left, top, i) => {
      const up = easeBack(span(t, start, start + 0.35))
      style(img, { left: `${left}px`, top: `${top + (1 - up) * 80 - hop(t + i * BEAT / 2) * 14}px`, opacity: span(t, start, start + 0.1) })
    }
    pop(jamie, at(6), 820, 610, 0)
    pop(remi, at(8), 950, 560, 1)
    pop(link, at(8, 0.5), 1760, 560, 0)
  }
})

// Searching, picking who's singing, and the queue, in Karaoke Controls
scene('search', (element, from, to) => {
  element.classList.add('night')
  const drawStars = makeStars(element, 9)
  const drawHeaders = headers(element, [
    { words: words.search.find, from, to: at(12) },
    { words: words.search.pick, from: at(12), to: at(14) },
    { words: words.search.queue, from: at(14), to },
  ])
  const VIEW = { left: 160, top: 250, width: 1600, height: 830 }
  const window_ = el('div', 'window', element)
  style(window_, { left: `${VIEW.left}px`, top: `${VIEW.top}px`, width: `${VIEW.width}px`, height: `${VIEW.height}px` })
  const camera = el('div', 'camera', window_)
  style(camera, { width: '1440px', height: '900px' })
  const typed = [...words.search.typed].map((_, i) => `typed-${i + 1}.png`)
  const shots = Object.fromEntries(['controls.png', ...typed, 'results.png', 'modal.png', 'picked-1.png', 'picked-2.png', 'added.png']
    .map(name => [name, image(`/shots/${name}`, '', camera)]))
  for (const img of Object.values(shots)) style(img, { width: '1440px', height: '900px' })
  const ring = el('div', 'ring', window_)
  const cursor = image('/video/cursor.svg', 'cursor', window_)
  const ripple = el('div', 'ripple', window_)

  /** Which picture is showing */
  const shotAt = t => {
    if (t >= SEARCH.clickQueue + 0.15) return 'added.png'
    if (t >= SEARCH.clickSingers[1] + 0.05) return 'picked-2.png'
    if (t >= SEARCH.clickSingers[0] + 0.05) return 'picked-1.png'
    if (t >= SEARCH.clickAdd + 0.15) return 'modal.png'
    if (t >= SEARCH.results) return 'results.png'
    for (let i = typed.length - 1; i >= 0; i--) if (t >= SEARCH.typeFrom + i * SEARCH.typeEvery) return typed[i]
    return 'controls.png'
  }

  const centre = box => [box.x + box.width / 2, box.y + box.height / 2]
  // The camera: where it looks (in Karaoke Controls' pixels) and how close
  const FIT = VIEW.width / 1440
  const shots_ = [
    [from, 720, 450, FIT],
    [at(10, 1), 720, 450, FIT],
    [at(10, 1.8), 330, 250, 1.75],
    [at(11, 3), 330, 250, 1.75],
    [at(12), 720, 450, 1.75],
    [at(13, 3), 720, 450, 1.75],
    [at(14, 0.5), ...centre(boxes.added).map((value, i) => i ? value - 60 : value), 1.5],
    [at(15, 2), ...centre(boxes.added).map((value, i) => i ? value - 60 : value), 1.5],
    [to, 720, 450, FIT],
  ]
  const look = t => {
    const next = shots_.findIndex(([time]) => time > t)
    if (next === -1) return shots_.at(-1).slice(1)
    if (next === 0) return shots_[0].slice(1)
    const [a, b] = [shots_[next - 1], shots_[next]]
    const p = easeInOut(span(t, a[0], b[0]))
    return [1, 2, 3].map(i => mix(a[i], b[i], p))
  }
  const transform = t => {
    const [x, y, scale] = look(t)
    const left = clamp(VIEW.width / 2 - x * scale, VIEW.width - 1440 * scale, 0)
    const top = clamp(VIEW.height / 2 - y * scale, VIEW.height - 900 * scale, 0)
    return { left, top, scale }
  }

  // The cursor: from click to click (in Karaoke Controls' pixels)
  const CLICKS = [
    [SEARCH.clickSearch, centre(boxes.search)],
    [SEARCH.clickAdd, centre(boxes.resultAdd)],
    [SEARCH.clickSingers[0], centre(boxes.singer0)],
    [SEARCH.clickSingers[1], centre(boxes.singer1)],
    [SEARCH.clickQueue, centre(boxes.addButton)],
  ]
  const path = [[from, [760, 640]], ...CLICKS.flatMap(([time, point], i) => [
    // (Waiting for the results before heading for the song)
    [i === 1 ? SEARCH.results + 0.3 : time - (i ? 0.7 : 1.2), null],
    [time - 0.05, point],
  ]), [at(14, 1), [centre(boxes.added)[0] + 150, centre(boxes.added)[1] + 10]]]
  // (null: still where it was)
  path.forEach((step, i) => { if (!step[1]) step[1] = path[i - 1][1] })
  const pointer = t => {
    const next = path.findIndex(([time]) => time > t)
    if (next === -1) return path.at(-1)[1]
    if (next === 0) return path[0][1]
    const [a, b] = [path[next - 1], path[next]]
    const p = easeInOut(span(t, a[0], b[0]))
    return [mix(a[1][0], b[1][0], p), mix(a[1][1], b[1][1], p)]
  }

  // Remi and Link hop up as they're picked
  const remi = animal(REMI, 6, element)
  const link = animal(LINK, 6, element)

  return t => {
    drawStars(t)
    drawHeaders(t)
    const showing = shotAt(t)
    for (const [name, img] of Object.entries(shots)) img.style.display = name === showing ? '' : 'none'
    const { left, top, scale } = transform(t)
    style(camera, { transform: `translate(${left}px, ${top}px) scale(${scale})` })
    style(window_, { transform: `translateY(${(1 - easeOut(span(t, from, from + 0.5))) * 200}px)` })

    // The cursor, pressing as it clicks
    const [x, y] = pointer(t)
    const click = CLICKS.find(([time]) => t >= time - 0.06 && t < time + 0.1)
    style(cursor, {
      left: `${left + x * scale - 6}px`, top: `${top + y * scale - 4}px`,
      opacity: span(t, from + 0.2, from + 0.5) * (1 - span(t, at(15, 2), at(15, 3))),
      transform: `scale(${click ? 0.82 : 1})`,
    })
    const last = CLICKS.filter(([time]) => t >= time).at(-1)
    if (last && t - last[0] < 0.45) {
      const p = (t - last[0]) / 0.45
      const [rx, ry] = last[1]
      style(ripple, { display: 'block', left: `${left + rx * scale}px`, top: `${top + ry * scale}px`, opacity: 1 - p, transform: `scale(${mix(0.3, 1.5, easeOut(p))})` })
    } else {
      style(ripple, { display: 'none' })
    }

    // The new song, ringed
    const added = boxes.added
    const ringOn = span(t, at(14), at(14, 0.3)) * (1 - span(t, at(15, 3), at(16)))
    style(ring, {
      left: `${left + added.x * scale - 10}px`, top: `${top + added.y * scale - 10}px`,
      width: `${added.width * scale + 20}px`, height: `${added.height * scale + 20}px`,
      opacity: ringOn * (0.7 + 0.3 * kick(t)),
    })

    const pop = (img, start, left_, i) => {
      const up = easeBack(span(t, start, start + 0.35))
      const down = easeInOut(span(t, at(15, 2), at(15, 3)))
      style(img, { left: `${left_}px`, top: `${1080 - 198 * up + 198 * down + 10 - hop(t + i * BEAT / 2) * 16}px` })
    }
    pop(remi, SEARCH.clickSingers[0], 20, 0)
    pop(link, SEARCH.clickSingers[1], 1780, 1)
  }
})

// The title card, with the extension's fanfare, and a countdown
scene('titleCard', (element, from) => {
  const card = image('/shots/title-card.png', 'layer', element)
  style(card, { width: '1920px', height: '1080px' })
  const pill = el('div', 'pill', element, marked(words.titleCard.title))
  style(pill, { top: '22px' })
  const shade = el('div', 'layer', element)
  style(shade, { background: '#000' })
  const counts = [3, 2, 1].map(n => el('div', 'count', element, String(n)))
  const flash = el('div', 'layer', element)
  style(flash, { background: '#fff' })
  return t => {
    const punch = easeOut(span(t, from, from + 0.6))
    style(card, { transform: `scale(${mix(1.14, 1, punch) * mix(1, 1.04, span(t, from + 0.6, at(18)))})` })
    style(flash, { opacity: 0.6 * (1 - span(t, from, from + 0.3)) })
    style(pill, { opacity: span(t, from + 0.3, from + 0.6) * (1 - span(t, at(17, 0.6), at(17, 1))) })
    // Darker for the countdown
    style(shade, { opacity: 0.55 * span(t, at(17, 0.7), at(17, 1)) })
    counts.forEach((count, i) => {
      const start = at(17, i + 1)
      const p = span(t, start, start + BEAT)
      const shown = t >= start && t < start + BEAT
      style(count, { opacity: shown ? 1 - span(t, start + BEAT * 0.6, start + BEAT) : 0, transform: `translate(-50%, -50%) scale(${mix(1.6, 1, easeOut(span(p, 0, 0.3)))})`, top: '540px' })
    })
  }
})

// The karaoke video, with everyone singing along
scene('karaoke', (element, from, to) => {
  const video = makeVideo(element, {
    width: 1920, height: 1080, lyricSize: 96, lyricTop: 500,
    slots: songSlots(CHORUS, [0, 1, 2, 3], from - 0.2, to),
  })
  style(video.upNext, { opacity: 1 })
  const pill = el('div', 'pill', element, marked(words.karaoke.title))
  style(pill, { top: '130px' })
  const jamie = animal(JAMIE, 8, element)
  const remi = animal(REMI, 8, element)
  const last = CHORUS.at(-1)
  const drawConfetti = makeConfetti(element, [
    { time: from, x: 960, y: 1100, count: 110, seed: 2 },
    { time: last.start, x: 300, y: 1100, count: 80, seed: 5 },
    { time: last.start, x: 1620, y: 1100, count: 80, seed: 6 },
  ])
  return t => {
    video.update(t)
    style(video.zoom, { transform: `scale(${mix(1, 1.08, span(t, from, to))})` })
    style(pill, { opacity: span(t, from, from + 0.3) * (1 - span(t, at(19, 2), at(20))) })
    // Swaying side to side, and a big jump on "night!"
    const jump = Math.sin(Math.PI * span(t, last.start, last.start + 0.6)) * 120
    const sway = (img, left, i) => {
      const side = Math.floor(t / BEAT + i) % 2 ? 1 : -1
      const lean = side * 5 * easeInOut(span(beatPhase(t), 0, 0.5))
      style(img, { left: `${left}px`, top: `${1080 - 264 - 10 - hop(t) * 10 - jump}px`, transform: `rotate(${lean}deg)` })
    }
    sway(jamie, 60, 0)
    sway(remi, 1700, 1)
    drawConfetti(t)
  }
})

// Features: the key, the stats, the card themes
scene('features', (element, from, to) => {
  element.classList.add('night')
  const drawStars = makeStars(element, 13)
  const [keyFrom, statsFrom, themesFrom] = [at(26), at(28), at(30)]
  const drawHeaders = headers(element, [
    { words: words.key, from, to: statsFrom },
    { words: words.stats, from: statsFrom, to: themesFrom },
    { words: words.themes, from: themesFrom, to },
  ])

  // The key, close up: the playing song and its speed, key and delay
  const KEY = { x: boxes.now.x, y: 270, width: boxes.now.width, height: 270 }
  const keyScale = 2.5
  const keyCard = el('div', 'card', element)
  style(keyCard, { width: `${KEY.width * keyScale}px`, height: `${KEY.height * keyScale}px`, left: `${960 - KEY.width * keyScale / 2}px`, top: '290px' })
  const keyShots = [0, 1, 2].map(n => {
    const img = image(`/shots/key-${n}.png`, '', keyCard)
    style(img, { width: `${1440 * keyScale}px`, height: `${900 * keyScale}px`, left: `${-KEY.x * keyScale}px`, top: `${-KEY.y * keyScale}px` })
    return img
  })
  const cursor = image('/video/cursor.svg', 'cursor', element)
  const ripple = el('div', 'ripple', element)
  const plusOnes = [0, 1].map(() => el('div', 'float', element, '+1'))
  const keyPoint = [
    960 - KEY.width * keyScale / 2 + (boxes.keyUp.x + boxes.keyUp.width / 2 - KEY.x) * keyScale,
    290 + (boxes.keyUp.y + boxes.keyUp.height / 2 - KEY.y) * keyScale,
  ]

  // The stats, panning down
  const STATS = { x: boxes.stats.x, width: boxes.stats.width }
  const statsScale = 2.2
  const statsCard = el('div', 'card', element)
  const statsHeight = 760
  style(statsCard, { width: `${STATS.width * statsScale}px`, height: `${statsHeight}px`, left: `${960 - STATS.width * statsScale / 2}px`, top: '290px' })
  const stats = image('/shots/stats.png', '', statsCard)
  style(stats, { width: `${1440 * statsScale}px`, height: `${900 * statsScale}px`, left: `${-STATS.x * statsScale}px` })

  // The card themes, one a beat
  const themes = el('div', 'tv abs', element, '<div class="screen"></div>')
  style(themes, { width: '1300px', left: '310px', top: '280px' })
  const cards = ['title-card.png', ...THEMES.map(theme => `theme-${theme}.png`)].map(name => {
    const img = image(`/shots/${name}`, 'layer', themes.querySelector('.screen'))
    style(img, { width: '100%', height: '100%' })
    return img
  })

  const jamie = animal(JAMIE, 6, element)
  const link = animal(LINK, 6, element)

  return t => {
    drawStars(t)
    drawHeaders(t)
    // Key
    const keyOn = t < statsFrom
    keyCard.style.display = keyOn ? '' : 'none'
    const step = KEY_CHANGES.slice(0, 2).filter(change => t >= change.at).length
    keyShots.forEach((img, n) => { img.style.display = n === step ? '' : 'none' })
    style(keyCard, { transform: `scale(${mix(0.9, 1, easeBack(span(t, from, from + 0.4)))})`, opacity: span(t, from, from + 0.2) })
    const clicks = KEY_CHANGES.slice(0, 2).map(change => change.at)
    const pressing = clicks.some(time => t >= time - 0.06 && t < time + 0.1)
    const arrive = easeInOut(span(t, from + 0.2, clicks[0] - 0.1))
    style(cursor, {
      display: keyOn ? 'block' : 'none',
      left: `${mix(1500, keyPoint[0], arrive) - 6}px`, top: `${mix(980, keyPoint[1], arrive) - 4}px`,
      transform: `scale(${pressing ? 0.82 : 1})`, opacity: 1 - span(t, statsFrom - 0.3, statsFrom),
    })
    const lastClick = clicks.filter(time => t >= time).at(-1)
    if (keyOn && lastClick != null && t - lastClick < 0.45) {
      const p = (t - lastClick) / 0.45
      style(ripple, { display: 'block', left: `${keyPoint[0]}px`, top: `${keyPoint[1]}px`, opacity: 1 - p, transform: `scale(${mix(0.3, 1.5, easeOut(p))})` })
    } else {
      style(ripple, { display: 'none' })
    }
    plusOnes.forEach((plus, i) => {
      const p = span(t, clicks[i], clicks[i] + 0.9)
      style(plus, { display: keyOn && p > 0 && p < 1 ? 'block' : 'none', left: `${keyPoint[0] - 150}px`, top: `${keyPoint[1] - 120 - easeOut(p) * 140}px`, opacity: 1 - p })
    })

    // Stats
    const statsOn = t >= statsFrom && t < themesFrom
    statsCard.style.display = statsOn ? '' : 'none'
    const pan = easeInOut(span(t, statsFrom + 0.3, themesFrom - 0.2))
    style(stats, { top: `${-mix(40, 420, pan) * statsScale}px` })
    style(statsCard, { transform: `scale(${mix(0.9, 1, easeBack(span(t, statsFrom, statsFrom + 0.4)))})` })

    // Themes
    const themesOn = t >= themesFrom
    themes.style.display = themesOn ? '' : 'none'
    const index = clamp(Math.floor((t - themesFrom) / BEAT), 0, cards.length - 1)
    cards.forEach((img, i) => { img.style.display = i === index ? '' : 'none' })
    const pop = easeOut(span(beatPhase(t), 0, 0.35))
    style(themes, { transform: `scale(${mix(1.05, 1, pop)}) rotate(${(index % 2 ? 1 : -1) * mix(1.2, 0, pop)}deg)` })

    // Jamie jumps for joy at each key change; Link joins in
    const joy = clicks.reduce((sum, time) => sum + Math.sin(Math.PI * span(t, time, time + 0.4)), 0)
    style(jamie, { left: '30px', top: `${1080 - 198 + 6 - hop(t) * 14 - joy * 90 + (1 - easeBack(span(t, from, from + 0.4))) * 220}px` })
    style(link, { left: '1770px', top: `${1080 - 198 + 6 - hop(t + BEAT / 2) * 14 + (1 - easeBack(span(t, statsFrom, statsFrom + 0.4))) * 220}px` })
  }
})

// The outro: the sign again, where to get it, and the band's send-off
scene('outro', (element, from, to) => {
  const art = el('div', 'layer', element)
  const drawArt = makeVideoArt(art)
  const dim = el('div', 'layer', element)
  style(dim, { background: 'rgb(10 3 24 / .5)' })
  const sendOff = karaokeLine(element, SEND_OFF, 'abs')
  style(sendOff.element, { left: '50%', top: '90px', fontSize: '96px', translate: '-50% 0' })
  const neon = sign(element)
  const free = el('div', 'pill free', element, escape(words.outro.free))
  style(free, { top: '640px' })
  const find = el('div', 'find abs', element, escape(words.outro.find))
  style(find, { left: 0, right: 0, top: '750px' })
  const band = BAND.map(seed => animal(seed, 6, element))
  const finale = at(34)
  const drawConfetti = makeConfetti(element, [
    { time: finale, x: 480, y: 1100, count: 100, seed: 7 },
    { time: finale, x: 1440, y: 1100, count: 100, seed: 8 },
    { time: finale + 0.15, x: 960, y: 1100, count: 80, seed: 9 },
  ])
  const black = el('div', 'black', element)
  return t => {
    drawArt(t)
    sendOff.update(t)
    style(sendOff.element, { opacity: span(t, from - 0.1, from + 0.1) * (1 - span(t, at(34, 2), at(35))) })
    const shown = easeBack(span(t, from, from + 0.5))
    const big = Math.sin(Math.PI * span(t, finale, finale + 0.5))
    style(neon, { opacity: span(t, from, from + 0.15), transform: `translate(-50%, -50%) scale(${mix(0.4, 1, shown) * (1 + 0.02 * kick(t) * (t < finale ? 1 : 0) + 0.08 * big)})`, top: '420px' })
    style(free, { opacity: span(t, at(33), at(33, 0.3)), transform: `scale(${mix(0.6, 1, easeBack(span(t, at(33), at(33, 0.4))))})` })
    style(find, { opacity: span(t, at(33, 2), at(33, 2.4)) })
    band.forEach((img, i) => {
      const jump = Math.sin(Math.PI * span(t, finale + i * 0.03, finale + 0.6 + i * 0.03)) * 140
      const bounce = t < finale ? hop(t + (i % 2) * BEAT / 2) * 22 : 0
      style(img, { left: `${40 + i * 235}px`, top: `${1050 - 198 - bounce - jump}px` })
    })
    drawConfetti(t)
    style(black, { opacity: span(t, at(35, 1), to) })
  }
})

// --- The thumbnail -----------------------------------------------------------------

/**
 * The thumbnail on YouTube, a still of its own: the name, the two screens
 * with the song on, the singers, and the words that say what it is, big
 * enough to read small. make-video.mjs calls thumbnail() in place of seek().
 */
const thumbnail = el('div', 'scene thumbnail night', stage)
const drawThumbnail = (() => {
  const element = thumbnail
  const drawStars = makeStars(element, 9)
  el('div', 'layer glow', element)

  const tv = el('div', 'tv abs', element, '<div class="screen"></div><div class="stand"></div>')
  style(tv, { left: '930px', top: '96px', width: '930px' })
  const tvVideo = makeVideo(tv.querySelector('.screen'), {
    width: 902, height: 507, lyricSize: 50, lyricTop: 300,
    slots: songSlots(CHORUS, [2, 3], 0, Infinity),
  })
  const laptop = el('div', 'laptop abs', element, '<div class="lid"><img src="/shots/controls.png" alt=""></div><div class="base"></div>')
  style(laptop, { left: '820px', top: '580px', width: '540px' })

  const neon = sign(element)
  style(neon, { left: '70px', top: '64px', transform: 'scale(.62)', transformOrigin: '0 0' })
  const headline = el('h1', 'headline abs', element, marked(words.twoScreens.title))
  const free = el('div', 'sticker abs', element, escape(words.outro.free))

  // Jamie at the laptop; Remi and Link singing in front of the TV
  for (const [seed, left, lean] of [[JAMIE, 660, -4], [REMI, 1390, 3], [LINK, 1650, -3]]) {
    style(animal(seed, 10, element), { left: `${left}px`, top: `${1080 - 330 - 10}px`, transform: `rotate(${lean}deg)` })
  }
  for (const [note, left, top, turn] of [['♪', 1340, 640, -12], ['♫', 1590, 590, 10], ['♪', 1840, 660, 14]]) {
    style(el('div', 'float', element, note), { left: `${left}px`, top: `${top}px`, fontSize: '96px', transform: `rotate(${turn}deg)` })
  }

  return () => {
    element.style.display = 'block'
    drawStars(2)
    // Halfway through the song's last line: "It's karaoke night!"
    const last = CHORUS.at(-1)
    tvVideo.update(mix(CHORUS.find(part => part.line === last.line).start, last.end, 0.6))
    // The words as big as they'll go in two lines, beside the laptop, and the sticker under them
    for (let size = 150; size > 60; size -= 4) {
      style(headline, { fontSize: `${size}px` })
      if (headline.scrollWidth <= headline.clientWidth && headline.offsetHeight < size * 1.02 * 2.5) break
    }
    style(free, { top: `${headline.offsetTop + headline.offsetHeight + 40}px` })
  }
})()

// --- Playing it ------------------------------------------------------------------

/** Shows the frame at a time: the scene (or two, crossing over), as they are then */
window.seek = t => {
  thumbnail.style.display = 'none'
  scenes.forEach(({ from, to, element, update }) => {
    // Each scene fades in over the one before, landing on the beat
    const shown = t >= from - 0.2 && t < to
    element.style.display = shown ? 'block' : 'none'
    if (!shown) return
    element.style.opacity = from === 0 ? 1 : easeOut(span(t, from - 0.2, from))
    update(t)
  })
}
window.videoLength = LENGTH
/** Shows the thumbnail instead of the video */
window.thumbnail = () => {
  for (const { element } of scenes) element.style.display = 'none'
  drawThumbnail()
}

// Ready once everything's loaded, and the first frame's drawn
await Promise.all([titleArt, ...document.images].map(img => img.decode().catch(() => console.error(`Couldn't load ${img.src}`))))
await document.fonts.ready
window.seek(0)
document.body.setAttribute('ready', '')
