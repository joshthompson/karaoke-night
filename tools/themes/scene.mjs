/**
 * Drawing helpers for the card themes' pixel art (each theme's make-art.mjs),
 * on top of tools/pixel-canvas.mjs: skies, discs, shapes, stars, and the
 * like. Everything's seeded, so the art comes out the same every time.
 */
import { mkdirSync } from 'node:fs'
import { createCanvas, dither, hex, rgb } from '../pixel-canvas.mjs'

export { createCanvas, dither, hex, rgb }

/**
 * Seeded randomness (mulberry32)
 * @param {number} seed
 * @returns {() => number} 0 to 1
 */
export function random(seed) {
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
 * A mix of two colours
 * @param {string} a
 * @param {string} b
 * @param {number} amount 0 (a) to 1 (b)
 */
export const mix = (a, b, amount) => hex(rgb(a).map((value, i) => value + (rgb(b)[i] - value) * amount))

/**
 * A colour, darker or lighter
 * @param {string} colour
 * @param {number} amount Below 1 darker, above lighter
 */
export const shade = (colour, amount) => hex(rgb(colour).map(value => Math.min(255, value * amount)))

/**
 * A vertical gradient through some colours, dithered between them, the
 * pixel way
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {[number, string][]} stops Where (0 to 1 down from top to top + height), and the colour
 * @param {number=} top
 * @param {number=} height
 */
export function gradient(canvas, stops, top = 0, height = canvas.height - top) {
  for (let y = top; y < top + height; y++) {
    const at = (y - top) / Math.max(1, height - 1)
    const next = stops.findIndex(([position]) => position >= at)
    const [from, to] = next <= 0 ? [stops[0], stops[0]] : [stops[next - 1], stops[next]]
    const amount = to[0] === from[0] ? 0 : (at - from[0]) / (to[0] - from[0])
    // Four steps between each pair, dithered between steps
    const steps = 4
    const step = Math.floor(amount * steps)
    const rest = amount * steps - step
    for (let x = 0; x < canvas.width; x++) {
      const level = Math.min(steps, step + (dither(x, y, rest) ? 1 : 0))
      canvas.set(x, y, mix(from[1], to[1], level / steps))
    }
  }
}

/**
 * A filled disc
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {string | ((x: number, y: number, distance: number) => string | null)} colour
 */
export function disc(canvas, cx, cy, r, colour) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
      if (distance > 1) continue
      const fill = typeof colour === 'function' ? colour(x, y, distance) : colour
      if (fill) canvas.set(x, y, fill)
    }
  }
}

/**
 * A filled polygon (even-odd)
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {[number, number][]} points
 * @param {string | ((x: number, y: number) => string | null)} colour
 */
export function polygon(canvas, points, colour) {
  const ys = points.map(([, y]) => y)
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const crossings = []
    points.forEach(([x0, y0], i) => {
      const [x1, y1] = points[(i + 1) % points.length]
      if ((y0 <= y + 0.5 && y1 > y + 0.5) || (y1 <= y + 0.5 && y0 > y + 0.5)) {
        crossings.push(x0 + (y + 0.5 - y0) / (y1 - y0) * (x1 - x0))
      }
    })
    crossings.sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (let x = Math.round(crossings[i]); x < Math.round(crossings[i + 1]); x++) {
        const fill = typeof colour === 'function' ? colour(x, y) : colour
        if (fill) canvas.set(x, y, fill)
      }
    }
  }
}

/**
 * A solid line, some pixels thick (canvas.line's is one, or dotted)
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} colour
 * @param {number=} width
 */
export function thick(canvas, x0, y0, x1, y1, colour, width = 2) {
  const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2)
  const size = Math.max(1, Math.round(width))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    canvas.rect(Math.round(x0 + (x1 - x0) * t - (size - 1) / 2), Math.round(y0 + (y1 - y0) * t - (size - 1) / 2), size, size, colour)
  }
}

/**
 * A dark line round everything drawn in some colours (where they meet
 * what's not them)
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {(colour: string | null, x: number, y: number) => boolean} inside
 * @param {string} ink
 */
export function outline(canvas, inside, ink) {
  const edges = []
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (inside(canvas.get(x, y), x, y)) continue
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx
        const ny = y + dy
        return nx >= 0 && ny >= 0 && nx < canvas.width && ny < canvas.height && inside(canvas.get(nx, ny), nx, ny)
      })) edges.push([x, y])
    }
  }
  edges.forEach(([x, y]) => canvas.set(x, y, ink))
}

/**
 * Stars: single pixels, some brighter, a few with a twinkle cross
 * @param {ReturnType<typeof createCanvas>} canvas
 * @param {() => number} rand
 * @param {{ count: number, top: number, bottom: number, colours: string[], skip?: (x: number, y: number) => boolean }} options
 */
export function stars(canvas, rand, { count, top, bottom, colours, skip }) {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rand() * canvas.width)
    const y = Math.floor(top + rand() * (bottom - top))
    if (skip?.(x, y)) continue
    const colour = colours[Math.floor(rand() * colours.length)]
    canvas.set(x, y, colour)
    if (rand() < 0.08) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) canvas.tint(x + dx, y + dy, colour, 0.6)
    }
  }
}

/**
 * Where a theme's art goes
 * @param {string} theme Its folder in extension/themes/
 * @param {string} name
 */
export function assetPath(theme, name) {
  const folder = new URL(`../../extension/themes/${theme}/assets/`, import.meta.url)
  mkdirSync(folder, { recursive: true })
  return new URL(name, folder)
}
