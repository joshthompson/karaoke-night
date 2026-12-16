/**
 * The home page's animations: the singers' animals (drawn by the
 * extension's own pixel-animals.mjs, copied in by tools/build-site.sh), the
 * single screen mode demo, the little stage, confetti and the rest. Each
 * one runs only while it's on screen, and none runs at all for anyone
 * who's asked for less motion: they get a still picture of each instead.
 */
import { PixelAnimals } from './pixel-animals.mjs'

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pick = list => list[Math.floor(Math.random() * list.length)]

/** The example singers, with the animals they have in the store's pictures */
const SEEDS = { Jamie: 172, Remi: 446, Link: 390 }

/* --- Animals ------------------------------------------------------------ */

/** @type {Map<number, string>} */
const standing = new Map()

/**
 * An animal on its own, without its coloured square, as a PNG data URL
 * @param {number} seed
 */
function animalURL(seed) {
  if (standing.has(seed)) return standing.get(seed)
  const size = PixelAnimals.SIZE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size + 1
  const context = canvas.getContext('2d')
  PixelAnimals.pixels(seed, false, true).forEach((colour, index) => {
    if (!colour) return
    context.fillStyle = colour
    context.fillRect(index % size, Math.floor(index / size), 1, 1)
  })
  const url = canvas.toDataURL('image/png')
  standing.set(seed, url)
  return url
}

for (const img of document.querySelectorAll('img[data-seed]')) {
  const seed = Number(img.dataset.seed)
  img.src = img.classList.contains('demo-animal') ? animalURL(seed) : PixelAnimals.imageURL(seed, true)
}

/* --- On screen or not --------------------------------------------------- */

/** @type {WeakMap<Element, boolean>} */
const visible = new WeakMap()
/** @type {WeakMap<Element, (() => void)[]>} */
const waiting = new WeakMap()

const watcher = new IntersectionObserver(entries => {
  for (const entry of entries) {
    visible.set(entry.target, entry.isIntersecting)
    if (entry.isIntersecting) {
      entry.target.classList.add('shown')
      ;(waiting.get(entry.target) ?? []).splice(0).forEach(resolve => resolve())
    }
  }
}, { rootMargin: '0px 0px -8% 0px' })

/**
 * Resolves once the element's on screen (at once if it is)
 * @param {Element} element
 */
function onScreen(element) {
  if (visible.get(element)) return Promise.resolve()
  return new Promise(resolve => {
    if (!waiting.has(element)) waiting.set(element, [])
    waiting.get(element).push(resolve)
  })
}

/**
 * Runs a loop over and over, each time round only while it's on screen
 * @param {Element | null} element
 * @param {() => Promise<void>} round
 */
async function loop(element, round) {
  if (!element || calm) return
  watcher.observe(element)
  for (;;) {
    await onScreen(element)
    await round()
  }
}

document.querySelectorAll('.reveal').forEach(element => calm ? element.classList.add('shown') : watcher.observe(element))

/* --- The title and the lead ------------------------------------------- */

const title = document.querySelector('.bouncy')
if (title) {
  let i = 0
  title.innerHTML = title.textContent.split(' ')
    .map(word => `<span class="bouncy-word" aria-hidden="true">${[...word].map(letter => `<span style="--i:${i++}">${letter}</span>`).join('')}</span>`)
    .join(' ')
}

// The lead, sung karaoke style: each word lights up in turn, under a bouncing ball
const lead = document.querySelector('.sing-along')
if (lead && !calm) {
  const words = lead.textContent.trim().split(/\s+/)
  lead.setAttribute('aria-label', lead.textContent.trim())
  lead.innerHTML = words.map(word => `<span class="word" aria-hidden="true">${word}</span>`).join(' ') + '<span class="ball" aria-hidden="true"></span>'
  const spans = [...lead.querySelectorAll('.word')]
  const ball = lead.querySelector('.ball')
  loop(lead, async () => {
    await sleep(900)
    for (const span of spans) {
      const box = span.getBoundingClientRect()
      const parent = lead.getBoundingClientRect()
      ball.style.translate = `${box.left - parent.left + box.width / 2 - 6}px ${box.top - parent.top - 14}px`
      ball.classList.add('on')
      ball.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-12px)', offset: 0.45 }, { transform: 'translateY(0)' }], { duration: 300, easing: 'ease-in-out' })
      span.classList.add('sung')
      await sleep(span.textContent.length > 6 ? 420 : 300)
    }
    ball.classList.remove('on')
    await sleep(3500)
    spans.forEach(span => span.classList.remove('sung'))
  })
}

/* --- Notes floating up around the hero -------------------------------- */

const notes = document.querySelector('.hero-notes')
if (notes && !calm) {
  const colours = ['var(--pink)', 'var(--yellow)', 'var(--blue)', 'var(--purple-light)']
  for (let i = 0; i < 14; i++) {
    const note = document.createElement('span')
    note.textContent = pick(['♪', '♫', '♩', '♬', '✦'])
    note.style.cssText = `left:${Math.random() * 100}%;--size:${16 + Math.random() * 22}px;--colour:${pick(colours)};--delay:${(-Math.random() * 14).toFixed(2)}s;--time:${(9 + Math.random() * 7).toFixed(2)}s;--drift:${(Math.random() * 80 - 40).toFixed(0)}px`
    notes.append(note)
  }
}

/* --- Confetti ----------------------------------------------------------- */

const CONFETTI_COLOURS = ['#ff5c86', '#ffe066', '#7ad7ff', '#b98cff', '#9455ff', '#7dffb2']

/**
 * Confetti bursting out of a point on a canvas, falling until it's off
 * the bottom
 * @param {HTMLCanvasElement} canvas
 * @param {number} x
 * @param {number} y
 * @param {number} count
 */
function burst(canvas, x, y, count = 90) {
  const scale = devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (canvas.width !== Math.round(width * scale)) {
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
  }
  const context = canvas.getContext('2d')
  const bits = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3
    const speed = 4 + Math.random() * 7
    return {
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 4 + Math.random() * 5,
      spin: Math.random() * Math.PI,
      turn: (Math.random() - 0.5) * 0.3,
      colour: pick(CONFETTI_COLOURS),
    }
  })
  canvas.bursts = (canvas.bursts ?? 0) + 1
  const mine = canvas.bursts
  const frame = () => {
    if (canvas.bursts !== mine) return
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, width, height)
    let left = 0
    for (const bit of bits) {
      bit.vy += 0.18
      bit.vx *= 0.99
      bit.x += bit.vx
      bit.y += bit.vy
      bit.spin += bit.turn
      if (bit.y > height + 20) continue
      left++
      context.save()
      context.translate(bit.x, bit.y)
      context.rotate(bit.spin)
      context.scale(1, Math.cos(bit.spin * 2))
      context.fillStyle = bit.colour
      context.fillRect(-bit.size / 2, -bit.size / 4, bit.size, bit.size / 2)
      context.restore()
    }
    if (left) requestAnimationFrame(frame)
  }
  frame()
}

const pageConfetti = document.querySelector('canvas.confetti')
const logo = document.querySelector('.logo-button')
logo?.addEventListener('click', () => {
  logo.classList.remove('boing')
  void logo.offsetWidth
  logo.classList.add('boing')
  if (calm) return
  const box = logo.getBoundingClientRect()
  burst(pageConfetti, box.left + box.width / 2, box.top + box.height / 2, 140)
})

/* --- Single screen mode, played out ----------------------------------- */

const demo = document.querySelector('.demo')
const tv = document.querySelector('.tv')

/**
 * Where the pretend pointer goes, as a fraction of the screen
 * @param {number} x
 * @param {number} y
 */
function pointAt(x, y) {
  demo.style.setProperty('--x', `${x * 100}%`)
  demo.style.setProperty('--y', `${y * 100}%`)
}

/** The pretend pointer presses whatever it's over */
async function press() {
  demo.classList.add('pressing')
  await sleep(220)
  demo.classList.remove('pressing')
}

/**
 * Where an element is, its middle, as a fraction of the screen
 * @param {string} selector
 * @returns {[number, number]}
 */
function middleOf(selector) {
  const box = demo.querySelector(selector).getBoundingClientRect()
  const screen = demo.getBoundingClientRect()
  return [(box.left + box.width / 2 - screen.left) / screen.width, (box.top + box.height / 2 - screen.top) / screen.height]
}

/**
 * Which moment it's at: each step is the one before and a little more
 * @param {'song' | 'awake' | 'open' | 'results' | 'who' | 'chosen' | 'added'} name
 */
function step(name) {
  const steps = ['song', 'awake', 'open', 'results', 'who', 'chosen', 'added']
  const at = steps.indexOf(name)
  demo.classList.toggle('awake', name === 'awake')
  demo.classList.toggle('drawer-open', at >= 2)
  demo.classList.toggle('has-results', at >= 3)
  demo.classList.toggle('asking', at >= 4 && at < 6)
  demo.classList.toggle('chosen', at >= 5)
  demo.classList.toggle('added', at >= 6)
}

if (demo) {
  if (calm) {
    step('chosen')
    demo.classList.add('asking')
    demo.querySelector('.demo-typed').textContent = 'neon roller'
  }
  loop(tv, async () => {
    const typed = demo.querySelector('.demo-typed')
    typed.textContent = ''
    demo.classList.remove('pointer')
    step('song')
    pointAt(0.62, 0.55)
    await sleep(2600)
    // Someone walks up: the bar comes up, and they press the panel button
    demo.classList.add('pointer')
    step('awake')
    await sleep(500)
    pointAt(...middleOf('.demo-toggle'))
    await sleep(900)
    await press()
    step('open')
    await sleep(900)
    pointAt(...middleOf('.demo-search'))
    await sleep(600)
    await press()
    for (const letter of 'neon roller') {
      typed.textContent += letter
      await sleep(85 + Math.random() * 70)
    }
    step('results')
    await sleep(800)
    pointAt(...middleOf('.demo-pick'))
    await sleep(700)
    await press()
    step('who')
    await sleep(700)
    pointAt(...middleOf('.demo-remi'))
    await sleep(700)
    await press()
    step('chosen')
    await sleep(600)
    pointAt(...middleOf('.demo-add'))
    await sleep(700)
    await press()
    step('added')
    await sleep(500)
    // They walk away: after a while, the panel tucks itself away
    pointAt(0.3, 1.15)
    await sleep(2600)
    demo.classList.remove('pointer')
    step('song')
    await sleep(3000)
  })
}

/* --- The little stage ---------------------------------------------------- */

const stage = document.querySelector('.mini-stage')
const stageAnimals = document.querySelector('.mini-stage-animals')

/**
 * An animal on the stage, walking on from its side
 * @param {number} seed
 * @param {'start' | 'end'} side
 * @param {number} place 0 nearest the edge
 */
function walkOn(seed, side, place) {
  const animal = document.createElement('span')
  animal.className = `stage-animal stage-${side}`
  animal.style.setProperty('--place', String(place))
  animal.style.setProperty('--sway', `${(Math.random() * 0.4).toFixed(2)}s`)
  animal.innerHTML = `<img class="pixel" src="${animalURL(seed)}" alt="" /><i class="stage-mic"></i>`
  stageAnimals.append(animal)
  return animal
}

if (stage) {
  const crowd = [SEEDS.Jamie, SEEDS.Remi, SEEDS.Link]
  stage.insertAdjacentHTML('beforeend', '<canvas class="stage-confetti" aria-hidden="true"></canvas>')
  if (calm) {
    walkOn(SEEDS.Jamie, 'start', 0).classList.add('here')
    walkOn(SEEDS.Remi, 'end', 0).classList.add('here')
  }
  loop(stage, async () => {
    stageAnimals.replaceChildren()
    // A duet, a solo, or the three of them (and a friend) together
    const songs = [
      [[SEEDS.Jamie, 'start', 0], [SEEDS.Remi, 'end', 0]],
      [[SEEDS.Link, 'start', 0]],
      [[crowd[0], 'start', 0], [crowd[1], 'start', 1], [crowd[2], 'end', 0], [PixelAnimals.newSeed(), 'end', 1]],
    ]
    for (const song of songs) {
      const animals = song.map(([seed, side, place]) => walkOn(seed, side, place))
      await sleep(60)
      animals.forEach(animal => animal.classList.add('here'))
      await sleep(1700)
      stage.classList.add('singing')
      await sleep(4200)
      stage.classList.remove('singing')
      stage.classList.add('cheering')
      const box = stage.getBoundingClientRect()
      if (stage.querySelector('.stage-confetti')) burst(stage.querySelector('.stage-confetti'), box.width / 2, box.height * 0.75, 60)
      await sleep(1800)
      stage.classList.remove('cheering')
      animals.forEach(animal => animal.classList.replace('here', 'gone'))
      await sleep(1300)
      animals.forEach(animal => animal.remove())
    }
  })
}

// Meet another animal: a new one, each press
const meet = document.querySelector('.meet')
if (meet) {
  const picture = meet.querySelector('.meet-animal')
  const name = meet.querySelector('.meet-name')
  const show = seed => {
    const { species, genre } = PixelAnimals.describe(seed)
    picture.src = PixelAnimals.imageURL(seed, true)
    name.textContent = `${/^[aeiou]/.test(genre) ? 'an' : 'a'} ${genre} ${species}`
  }
  show(SEEDS.Remi)
  meet.addEventListener('click', () => {
    show(PixelAnimals.newSeed())
    meet.classList.remove('boing')
    void meet.offsetWidth
    meet.classList.add('boing')
  })
}

/* --- What's new: the little pictures ----------------------------------- */

// Song requests: a phone scans the code, and the request comes in. The
// code's made up: a QR code's three corner squares, and pixels at random.
const requests = document.querySelector('.requests-art')
if (requests) {
  const size = 21
  const cells = []
  const corner = (x, y) => [[0, 0], [size - 7, 0], [0, size - 7]].some(([cx, cy]) => x >= cx && x < cx + 7 && y >= cy && y < cy + 7)
  const cornerPixel = (x, y) => {
    for (const [cx, cy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      const [dx, dy] = [x - cx, y - cy]
      if (dx < 0 || dy < 0 || dx > 6 || dy > 6) continue
      return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
    }
    return false
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (corner(x, y) ? cornerPixel(x, y) : Math.random() < 0.45) cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`)
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" fill="#1a0e33">${cells.join('')}</svg>`
  requests.style.setProperty('--qr', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`)
  if (calm) requests.classList.add('scanned')
}
loop(requests, async () => {
  requests.classList.remove('scanned')
  await sleep(2600)
  requests.classList.add('scanned')
  await sleep(3400)
})

// The host's lines, from the extension's own (voiceBackAgain2, voiceKeyUp1…)
const bubble = document.querySelector('.bubble-text')
const LINES = [
  'Round two for Remi!',
  'Up a key for Jamie. Brave!',
  'Jamie sang this one earlier. Your turn, Link!',
  'A duet! Give it up for Jamie + Remi!',
  'Song number 25 tonight! Take it away, Remi!',
  'Look who\'s made it to the mic tonight. It\'s Link!',
]
if (bubble) {
  bubble.textContent = LINES[0]
  let line = 0
  loop(document.querySelector('.host-art'), async () => {
    const text = LINES[line++ % LINES.length]
    bubble.textContent = ''
    for (const letter of text) {
      bubble.textContent += letter
      await sleep(38)
    }
    await sleep(2400)
  })
}

// Awards: one after another, with confetti
const awards = document.querySelector('.awards-art')
const AWARDS = [
  ['Star of the night', 'Remi'],
  ['Best duo', 'Jamie + Remi'],
  ['Crowd pleaser', 'Link'],
  ['Opening act', 'Jamie'],
  ['Reaching high', 'Remi'],
  ['Encore!', 'Link'],
]
if (awards) {
  let award = 0
  const name = awards.querySelector('.award-name')
  const who = awards.querySelector('.award-who')
  loop(awards, async () => {
    const [title, singers] = AWARDS[award++ % AWARDS.length]
    awards.classList.remove('presenting')
    await sleep(350)
    name.textContent = title
    const first = singers.split(' + ')[0]
    who.innerHTML = `<img class="pixel" src="${PixelAnimals.imageURL(SEEDS[first], true)}" alt="" /> ${singers}`
    void awards.offsetWidth
    awards.classList.add('presenting')
    burst(awards.querySelector('.confetti-box'), awards.clientWidth / 2, awards.clientHeight * 0.42, 70)
    await sleep(3000)
  })
}

// Card themes, one after another
const themes = document.querySelector('.themes-art')
if (themes) {
  const pictures = [...themes.querySelectorAll('img')]
  const label = themes.querySelector('.theme-name')
  let shown = 0
  loop(themes, async () => {
    await sleep(2300)
    pictures[shown].classList.remove('on')
    shown = (shown + 1) % pictures.length
    pictures[shown].classList.add('on')
    label.textContent = pictures[shown].dataset.name
  })
}

// Key and speed: a key up, then another, then a little slower
const keys = document.querySelector('.key-art')
if (keys) {
  const key = keys.querySelector('.key-value')
  const speed = keys.querySelector('.speed-value')
  const set = async (element, value, button) => {
    keys.querySelector(button).classList.add('pressed')
    await sleep(160)
    keys.querySelector(button).classList.remove('pressed')
    element.textContent = value
    element.classList.remove('changed')
    void element.offsetWidth
    element.classList.add('changed')
  }
  loop(keys, async () => {
    key.textContent = '0'
    speed.textContent = '1.00×'
    keys.style.setProperty('--pitch', '0')
    await sleep(1400)
    await set(key, '+1', '.plus')
    keys.style.setProperty('--pitch', '1')
    await sleep(1100)
    await set(key, '+2', '.plus')
    keys.style.setProperty('--pitch', '2')
    await sleep(1100)
    await set(speed, '0.95×', '.minus')
    await sleep(1000)
    await set(speed, '0.90×', '.minus')
    await sleep(2400)
  })
}

// Start karaoke, in every language there is (from each one's messages.json)
const START = [
  ['en', 'Start karaoke'], ['ja', 'カラオケを始める'], ['es', 'Iniciar karaoke'], ['ar', 'بدء الكاريوكي'],
  ['de', 'Karaoke starten'], ['ko', '노래방 시작'], ['fr', 'Lancer le karaoké'], ['hi', 'कराओके शुरू करें'],
  ['cy', 'Dechrau carioci'], ['zh-TW', '開始卡拉OK'], ['it', 'Inizia il karaoke'], ['th', 'เริ่มคาราโอเกะ'],
  ['pt-BR', 'Iniciar karaokê'], ['ru', 'Начать караоке'], ['sv', 'Starta karaoke'], ['tr', 'Karaokeyi başlat'],
  ['pl', 'Rozpocznij karaoke'], ['vi', 'Bắt đầu karaoke'], ['id', 'Mulai karaoke'], ['nl', 'Start karaoke'],
  ['pt-PT', 'Iniciar karaoke'],
]
const pill = document.querySelector('.language-pill')
if (pill) {
  let language = 0
  loop(document.querySelector('.languages-art'), async () => {
    await sleep(1500)
    pill.classList.add('out')
    await sleep(250)
    const [code, text] = START[++language % START.length]
    pill.lang = code
    pill.dir = code === 'ar' ? 'rtl' : 'ltr'
    pill.textContent = text
    pill.classList.remove('out')
  })
}

/* --- Getting started: two screens or one -------------------------------- */

const tabs = [...document.querySelectorAll('.setup-switch [role=tab]')]
const choose = tab => {
  for (const other of tabs) {
    const on = other === tab
    other.setAttribute('aria-selected', String(on))
    other.tabIndex = on ? 0 : -1
    document.getElementById(other.getAttribute('aria-controls')).hidden = !on
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => choose(tab))
  tab.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    choose(next)
    next.focus()
  })
})
