/**
 * Draws the New Year's Eve card theme's art, in extension/themes/new-years-eve/assets/.
 * It's illustrated (SVG), not pixel art, laid out on the card's 320×180:
 *
 * - skyline.svg: a city at night along the bottom, lit windows, a needle
 *   tower on the left and a clock tower on the right (the card puts its
 *   clock face on it, CLOCK), and a rooftop along the front for the singers.
 *   The middle's kept low, under the card's panel.
 * - stars.svg: the stars over it
 * - party-hat.svg: for the singers' animals
 * - cover.png: the playlists' cover, 1280×720: all of it, with fireworks
 *   bursting over it (drawn by Chrome from an SVG, as the cover can't use
 *   SVG pictures)
 *
 *   node tools/themes/new-years-eve/make-art.mjs
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetPath, random } from '../scene.mjs'

const THEME = 'new-years-eve'
const W = 320
const H = 180
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** The clock tower's face, where the card puts its clock */
export const CLOCK = { x: 286, y: 83, r: 7 }
/** The rooftop the singers stand on */
export const ROOF = 172

const FAR = '#2a2358'
const FAR_WINDOW = '#5d4f99'
const NEAR = '#140f30'
const FRONT = '#0a0819'
const WINDOWS = ['#ffd98a', '#ffd98a', '#ffd98a', '#ffe9b8', '#ff9fd2', '#8fe6ff']

const round = value => Math.round(value * 10) / 10

/**
 * A row of buildings, left to right across the card
 * @param {() => number} rand
 * @param {{ fill: string, top: (x: number) => number, widths: [number, number], windows: (rand: () => number) => string | null, size: [number, number], gap: [number, number] }} options
 * @returns {string} SVG
 */
function buildings(rand, { fill, top, widths, windows, size, gap }) {
  let out = ''
  for (let x = -4; x < W + 4;) {
    const width = Math.round(widths[0] + rand() * (widths[1] - widths[0]))
    const y = Math.round(top(x + width / 2) + (rand() - 0.5) * 8)
    out += `<rect x="${x}" y="${y}" width="${width}" height="${H - y}" fill="${fill}"/>`
    // Something on the roof now and then: a step, an aerial, a water tank
    const extra = rand()
    if (extra < 0.2) out += `<rect x="${x + 2}" y="${y - 3}" width="${width - 4}" height="3" fill="${fill}"/>`
    else if (extra < 0.32) out += `<rect x="${round(x + width / 2 - 0.4)}" y="${y - 7}" width="0.8" height="7" fill="${fill}"/>`
    else if (extra < 0.4) out += `<rect x="${x + 2}" y="${y - 4}" width="4" height="4" rx="1" fill="${fill}"/>`
    // Windows, in a grid, some lit
    for (let wy = y + gap[1]; wy < ROOF - size[1]; wy += size[1] + gap[1]) {
      for (let wx = x + gap[0]; wx + size[0] <= x + width - gap[0] + 0.01; wx += size[0] + gap[0]) {
        const colour = windows(rand)
        if (colour) out += `<rect x="${round(wx)}" y="${round(wy)}" width="${size[0]}" height="${size[1]}" fill="${colour}"/>`
      }
    }
    x += width + (rand() < 0.3 ? 1 : 0)
  }
  return out
}

/** The city, on the card's 320×180 (the top left clear) */
function skyline() {
  const rand = random(2027)
  // Tall at the edges, low in the middle, under the panel
  const far = buildings(rand, {
    fill: FAR,
    top: x => 124 - Math.max(0, Math.abs(x - 160) - 90) * 0.5,
    widths: [9, 18],
    size: [1, 1.5],
    gap: [2, 2.5],
    windows: r => r() < 0.25 ? FAR_WINDOW : null,
  })
  const near = buildings(rand, {
    fill: NEAR,
    top: x => 146 - Math.max(0, Math.abs(x - 160) - 80) * 0.45,
    widths: [11, 22],
    size: [1.6, 2.2],
    gap: [1.6, 2],
    windows: r => r() < 0.42 ? WINDOWS[Math.floor(r() * WINDOWS.length)] : null,
  })

  // The needle tower, on the left
  const needle = `
    <polygon points="31,${ROOF} 37,${ROOF} 35,80 33,80" fill="${NEAR}"/>
    <ellipse cx="34" cy="79" rx="8" ry="3.4" fill="${NEAR}"/>
    <rect x="27" y="78" width="14" height="1.2" fill="#ffd98a" opacity="0.8"/>
    <ellipse cx="34" cy="74.5" rx="4.5" ry="2" fill="${NEAR}"/>
    <rect x="33.6" y="56" width="0.8" height="18" fill="${NEAR}"/>
    <circle cx="34" cy="56" r="0.9" fill="#ff4a5a"/>`

  // The clock tower, on the right: its face is the card's (CLOCK)
  const { x, y, r } = CLOCK
  const tower = `
    <rect x="${x - 9}" y="${y + 9}" width="18" height="${ROOF - y - 9}" fill="${NEAR}"/>
    <rect x="${x - 11}" y="${y - 10}" width="22" height="20" fill="${NEAR}"/>
    <rect x="${x - 12}" y="${y - 12}" width="24" height="2.5" fill="${NEAR}"/>
    <polygon points="${x - 10},${y - 12} ${x + 10},${y - 12} ${x},${y - 34}" fill="${NEAR}"/>
    <rect x="${x - 0.4}" y="${y - 40}" width="0.8" height="7" fill="${NEAR}"/>
    <circle cx="${x}" cy="${y}" r="${r + 1.6}" fill="#3a2c12"/>
    ${[0, 1, 2].map(i => `<rect x="${x - 6 + i * 4.5}" y="${y + 13}" width="2.4" height="5" rx="1.2" fill="#ffd98a" opacity="0.85"/>`).join('')}
    ${[0, 1, 2, 3, 4].map(i => `<rect x="${x - 6}" y="${y + 24 + i * 8}" width="12" height="1" fill="#2b2050"/>`).join('')}`

  // The rooftop at the front, the singers' (a parapet and its railing)
  const roof = `
    <rect x="0" y="${ROOF}" width="${W}" height="${H - ROOF}" fill="${FRONT}"/>
    <rect x="0" y="${ROOF}" width="${W}" height="0.8" fill="#4b3d8a"/>
    <rect x="0" y="${ROOF - 7}" width="${W}" height="0.6" fill="#2d2560"/>
    ${Array.from({ length: 33 }, (_, i) => `<rect x="${i * 10}" y="${ROOF - 7}" width="0.6" height="7" fill="#2d2560"/>`).join('')}`

  return svg(W, H, `${far}${needle}${near}${tower}${roof}`)
}

/** Stars, over the top two thirds */
function starField() {
  const rand = random(1231)
  let out = ''
  for (let i = 0; i < 90; i++) {
    const x = round(rand() * W)
    const y = round(rand() * 120)
    const r = round(0.25 + rand() ** 3 * 0.6)
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${round(0.35 + rand() * 0.6)}"/>`
  }
  return svg(W, 120, out)
}

/** A striped party hat, its pompom on top (10×13) */
function partyHat() {
  const stripes = Array.from({ length: 6 }, (_, i) => `<rect x="-6" y="${i * 4 - 2}" width="22" height="2" fill="#ffd34d" transform="rotate(-28 5 7)"/>`).join('')
  return svg(10, 13, `
    <defs><clipPath id="cone"><path d="M5 1.6 L9.4 12 Q5 13.4 0.6 12 Z"/></clipPath></defs>
    <path d="M5 1.6 L9.4 12 Q5 13.4 0.6 12 Z" fill="#ff4fa3"/>
    <g clip-path="url(#cone)">${stripes}</g>
    <path d="M5 1.6 L9.4 12 Q5 13.4 0.6 12 Z" fill="none" stroke="#1a1030" stroke-width="0.5" stroke-linejoin="round"/>
    <circle cx="5" cy="1.6" r="1.5" fill="#fff" stroke="#1a1030" stroke-width="0.4"/>`)
}

/**
 * A firework, burst, for the cover
 * @param {{ x: number, y: number, r: number, colours: [string, string], rays?: number }} burst
 */
function burst({ x, y, r, colours, rays = 22 }) {
  let out = ''
  for (let i = 0; i < rays; i++) {
    const long = i % 2 === 0
    const angle = (i + (long ? 0 : 0.5)) / rays * Math.PI * 2
    const [from, to] = long ? [r * 0.3, r] : [r * 0.25, r * 0.62]
    const colour = long ? colours[0] : colours[1]
    const [x1, y1, x2, y2] = [x + Math.cos(angle) * from, y + Math.sin(angle) * from, x + Math.cos(angle) * to, y + Math.sin(angle) * to]
    out += `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${colour}" stroke-width="0.9" stroke-linecap="round" opacity="0.85"/>`
    out += `<circle cx="${round(x2)}" cy="${round(y2)}" r="0.9" fill="#fff"/>`
  }
  return `<g filter="url(#glow)">${out}</g>`
}

/** The cover: the sky, the stars, fireworks, the city (1280×720) */
function cover() {
  const bursts = [
    { x: 40, y: 42, r: 30, colours: ['#ffd34d', '#ff4fa3'] },
    { x: 282, y: 34, r: 26, colours: ['#4fe3ff', '#b98bff'] },
    { x: 110, y: 22, r: 18, colours: ['#ff4fa3', '#ffd34d'] },
    { x: 214, y: 20, r: 20, colours: ['#7dff8a', '#4fe3ff'] },
    { x: 160, y: 70, r: 30, colours: ['#b98bff', '#ff8fd0'] },
    { x: 16, y: 100, r: 14, colours: ['#ff8a3d', '#ffd34d'] },
  ]
  const inner = (/** @type {string} */ svg) => svg.trim().replace(/^<svg[^>]*>|<\/svg>$/g, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#05051a"/><stop offset="0.45" stop-color="#0e0b36"/>
        <stop offset="0.75" stop-color="#2c1654"/><stop offset="1" stop-color="#4c1f60"/>
      </linearGradient>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="0.8" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    ${inner(starsSvg)}
    ${bursts.map(burst).join('')}
    ${inner(skylineSvg)}
    <circle cx="${CLOCK.x}" cy="${CLOCK.y}" r="${CLOCK.r}" fill="#fff6dc"/>
    <line x1="${CLOCK.x}" y1="${CLOCK.y}" x2="${CLOCK.x}" y2="${CLOCK.y - 5.5}" stroke="#1a1030" stroke-width="0.9" stroke-linecap="round"/>
    <line x1="${CLOCK.x}" y1="${CLOCK.y}" x2="${CLOCK.x}" y2="${CLOCK.y - 3.6}" stroke="#1a1030" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`
}

/**
 * @param {number} width
 * @param {number} height
 * @param {string} body
 */
function svg(width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body.replace(/\n\s*/g, '')}</svg>\n`
}

const skylineSvg = skyline()
const starsSvg = starField()
writeFileSync(assetPath(THEME, 'skyline.svg'), skylineSvg)
writeFileSync(assetPath(THEME, 'stars.svg'), starsSvg)
writeFileSync(assetPath(THEME, 'party-hat.svg'), partyHat())

// The cover, drawn by Chrome (headless, in a profile of its own, deleted after)
const work = mkdtempSync(join(tmpdir(), 'karaoke-night-nye-'))
try {
  const page = join(work, 'cover.svg')
  writeFileSync(page, cover())
  const out = fileURLToPath(assetPath(THEME, 'cover.png'))
  const result = spawnSync(CHROME, [
    '--headless=new', `--user-data-dir=${join(work, 'profile')}`, '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--force-color-profile=srgb', '--force-device-scale-factor=1', '--window-size=1280,720',
    `--screenshot=${out}`, `file://${page}`,
  ], { stdio: 'pipe', timeout: 60000 })
  if (result.status !== 0) throw new Error(`Chrome couldn't draw the cover: ${result.stderr}`)
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}
console.log(`Drew extension/themes/${THEME}/assets/: skyline.svg, stars.svg, party-hat.svg, cover.png`)
