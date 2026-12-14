/**
 * Draws the Scoop Busaroke theme's pixel art that isn't the club's own:
 * our mic (from the logo), a PA speaker and music notes, as SVGs in
 * assets/. (cover.png is the theme's whole scene, without its words, for
 * its playlists' covers: see theme.json.)
 *
 *   node tools/themes/scoop-busaroke/make-art.mjs
 */
import { writeFileSync } from 'node:fs'
import { LOGO_PIXELS } from '../../../extension/scripts/svg.mjs'

const INK = '#0f1f29'

/**
 * Pixel art, with an ink outline round it
 * @param {string[]} rows A character a pixel, anything not in the palette for none
 * @param {Record<string, string>} palette
 * @returns {string} SVG
 */
function pixelSvg(rows, palette) {
  const width = Math.max(...rows.map(row => row.length)) + 2
  const height = rows.length + 2
  const at = (x, y) => palette[rows[y - 1]?.[x - 1]] ? rows[y - 1][x - 1] : null
  const rects = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const character = at(x, y)
      const outline = !character && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => at(x + dx, y + dy))
      if (character || outline) rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${character ? palette[character] : INK}"/>`)
    }
  }
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">${rects.join('')}</svg>\n`
}

const NOTE = ['...##..', '...###.', '...#.##', '...#..#', '...#...', '.###...', '####...', '####...', '.##....']
const BEAMED = ['..######', '..######', '..#....#', '..#....#', '.##...##', '###..###', '###..###', '.#....#.']
const SPEAKER = Array.from({ length: 24 }, (_, y) => Array.from({ length: 15 }, (_, x) => {
  const ring = (cx, cy, r) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
  const tweeter = ring(7.5, 5, 2.6)
  const woofer = ring(7.5, 15.5, 6)
  if (woofer < 0.3) return 'h'
  if (woofer < 0.75) return 'c'
  if (woofer < 1) return 'r'
  if (tweeter < 0.5) return 'h'
  if (tweeter < 1) return 'r'
  return x === 0 || y === 0 ? 'e' : 'k'
}).join(''))

const art = {
  // Our logo's mic, on its own (the logo's square left out), in the bus's red band
  'mic.svg': pixelSvg(LOGO_PIXELS.slice(2, 14).map(row => row.slice(2, 14)), { m: '#d9dee4', h: '#ffffff', d: '#8a96a3', g: '#5b6672', b: '#e0382f' }),
  'speaker.svg': pixelSvg(SPEAKER, { k: '#2a2f36', e: '#4b535e', c: '#14171b', r: '#6b7480', h: '#a3acb6' }),
  // In the club's colours: a note, then two beamed, in each
  ...Object.fromEntries(['#e0382f', '#ffd23f', '#2b9be0'].flatMap((colour, i) => [
    [`note-${i * 2}.svg`, pixelSvg(NOTE, { '#': colour })],
    [`note-${i * 2 + 1}.svg`, pixelSvg(BEAMED, { '#': colour })],
  ])),
}
for (const [name, svg] of Object.entries(art)) {
  writeFileSync(new URL(`assets/${name}`, import.meta.url), svg)
  console.log(`Wrote assets/${name}`)
}
