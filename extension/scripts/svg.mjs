/**
 * The logo: a pixel-art karaoke mic on a rounded square, 16x16. The icons
 * in icons/ are drawn from the same pixels by tools/make-icons.mjs.
 *
 * - `#` the square
 * - `m` the mic (`h` its highlight, `d` its shadow, `b` the band)
 * - `g` the grille on the mic's head
 * - `s` sparkles
 * - `.` nothing
 */
export const LOGO_PIXELS = [
  '..############..',
  '.##############.',
  '###s#####mmmm###',
  '##sss###mhmgmm##',
  '###s####mmgmgd##',
  '########mgmgmd##',
  '#######bmmgmdd##',
  '#######bbmmdd###',
  '######mmbb######',
  '#####mmd########',
  '####mmd#########',
  '###mmd######s###',
  '##mmd######sss##',
  '##dd########s###',
  '.##############.',
  '..############..',
]

/**
 * An SVG path covering the pixels whose character passes the test, a row
 * of same-coloured pixels at a time
 * @param {string[]} pixels
 * @param {(character: string) => boolean} test
 */
function pixelPath(pixels, test) {
  let path = ''
  pixels.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!test(row[x])) continue
      let end = x
      while (end + 1 < row.length && test(row[end + 1])) end++
      path += `M${x} ${y}h${end - x + 1}v1h${x - end - 1}z`
      x = end
    }
  })
  return path
}

/**
 * @param {string[]} pixels
 * @param {string=} fill Colour for the cut-out pixels, rather than leave them see-through
 * @param {(character: string) => boolean} isSquare
 */
function pixelSvg(pixels, fill, isSquare) {
  const size = pixels.length
  return `<svg viewBox="0 0 ${size} ${size}" fill="currentcolor" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">
    <path d="${pixelPath(pixels, isSquare)}" />
    ${fill ? `<path fill="${fill}" d="${pixelPath(pixels, character => character !== '.' && !isSquare(character))}" />` : ''}
  </svg>`
}

/**
 * The logo, in full colour as the extension's icons are drawn (see
 * tools/make-icons.mjs). Always in colour: in one colour the mic in its
 * square looks like a tennis racket.
 * @returns {string} An SVG document
 */
export function LogoColourSvg() {
  const size = LOGO_PIXELS.length
  const colours = { m: '#ece6f7', h: '#ffffff', d: '#a99cc9', g: '#5b4a85', b: '#ff5c86', s: '#ffe066' }
  const top = [0x6a, 0x2f, 0xb5]
  const bottom = [0x3a, 0x18, 0x73]
  /** The square's colour at row y: it fades from top to bottom, a row at a time */
  const square = y => `rgb(${top.map((value, i) => Math.round(value + (bottom[i] - value) * (y / (size - 1)))).join(' ')})`
  /** Just row y of the pixels, for a path of that row alone */
  const onlyRow = y => LOGO_PIXELS.map((row, i) => (i === y ? row : ''))
  // Moved, scaled or turned (the Kiosk's logo when hovered), the edges where
  // separate shapes meet are smoothed and let the page through in hairlines.
  // So first one shape under the whole logo, and then a shape per colour on
  // top, which can only let the purple under them through.
  const paths = [`<path fill="${square(size / 2)}" d="${pixelPath(LOGO_PIXELS, character => character !== '.')}"/>`]
  LOGO_PIXELS.forEach((_, y) => {
    paths.push(`<path fill="${square(y)}" d="${pixelPath(onlyRow(y), character => character === '#')}"/>`)
  })
  for (const [character, colour] of Object.entries(colours)) {
    paths.push(`<path fill="${colour}" d="${pixelPath(LOGO_PIXELS, pixel => pixel === character)}"/>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${paths.join('')}</svg>`
}

/** Pixel-art music notes and a sparkle, 8x8, that burst out of the Kiosk's logo when it's clicked */
const PARTY_PIXELS = [
  [
    '....##..',
    '....###.',
    '....#.##',
    '....#..#',
    '....#...',
    '..###...',
    '.####...',
    '..##....',
  ],
  [
    '..######',
    '..######',
    '..#....#',
    '..#....#',
    '..#....#',
    '###..###',
    '###..###',
    '##...##.',
  ],
  [
    '...#....',
    '...#....',
    '..###...',
    '#######.',
    '..###...',
    '...#....',
    '...#....',
    '........',
  ],
]

/** @returns {string} A note, a pair of notes or a sparkle, picked at random */
export function PartySvg() {
  const pixels = PARTY_PIXELS[Math.floor(Math.random() * PARTY_PIXELS.length)]
  return pixelSvg(pixels, undefined, character => character === '#')
}

/**
 * Simple 24x24 UI icons (Material Symbols style paths)
 */
const IconPaths = {
  search: 'M9.5 3a6.5 6.5 0 0 1 5.25 10.33l5.46 5.46-1.42 1.42-5.46-5.46A6.5 6.5 0 1 1 9.5 3Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z',
  play: 'M8 5.14v13.72a1 1 0 0 0 1.53.85l10.6-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14Z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  next: 'M5 5.5v13a1 1 0 0 0 1.55.83L16 13v5h2V6h-2v5L6.55 4.67A1 1 0 0 0 5 5.5Z',
  restart: 'M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8Z',
  fullscreen: 'M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4 6.4 5Z',
  up: 'M12 7.6 5.4 14.2 6.8 15.6 12 10.4l5.2 5.2 1.4-1.4L12 7.6Z',
  down: 'M12 16.4 5.4 9.8 6.8 8.4 12 13.6l5.2-5.2 1.4 1.4-6.6 6.6Z',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-8 1.7-8 4.5V20h16v-1.5c0-2.8-4.7-4.5-8-4.5Z',
  add: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z',
  mic: 'M12 14q-1.25 0-2.125-.875T9 11V5q0-1.25.875-2.125T12 2q1.25 0 2.125.875T15 5v6q0 1.25-.875 2.125T12 14Zm-1 7v-3.075q-2.6-.35-4.3-2.325T5 11h2q0 2.075 1.463 3.538T12 16q2.075 0 3.538-1.462T17 11h2q0 2.6-1.7 4.6T13 17.925V21h-2Zm1-9q.425 0 .713-.288T13 11V5q0-.425-.288-.712T12 4q-.425 0-.712.288T11 5v6q0 .425.288.713T12 12Z',
  remove: 'M5 11h14v2H5z',
  drag: 'M9 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm-6 5.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM9 16a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z',
  volume: 'M4 9v6h4l5 5V4L8 9H4Zm12.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12ZM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23Z',
  muted: 'M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63Zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71ZM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3ZM12 4 9.91 6.09 12 8.18V4Z',
  exit: 'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5v-2H6V6h4V4Zm4.6 3.4L13.2 8.8 15.4 11H9v2h6.4l-2.2 2.2 1.4 1.4L19.2 12l-4.6-4.6Z',
  history: 'M13 3a9 9 0 0 0-9 9H1l3.9 3.9L8.8 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3Zm-1 5v5l4.25 2.52.77-1.28-3.52-2.09V8H12Z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM2 13h2a1 1 0 0 0 0-2H2a1 1 0 0 0 0 2Zm18 0h2a1 1 0 0 0 0-2h-2a1 1 0 0 0 0 2ZM11 2v2a1 1 0 0 0 2 0V2a1 1 0 0 0-2 0Zm0 18v2a1 1 0 0 0 2 0v-2a1 1 0 0 0-2 0ZM5.99 4.58a1 1 0 0 0-1.41 1.41l1.06 1.06a1 1 0 0 0 1.41-1.41L5.99 4.58Zm12.37 12.37a1 1 0 0 0-1.41 1.41l1.06 1.06a1 1 0 0 0 1.41-1.41l-1.06-1.06Zm1.06-10.96a1 1 0 0 0-1.41-1.41l-1.06 1.06a1 1 0 0 0 1.41 1.41l1.06-1.06ZM7.05 18.36a1 1 0 0 0-1.41-1.41l-1.06 1.06a1 1 0 0 0 1.41 1.41l1.06-1.06Z',
  moon: 'M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.4 5.4 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1Z',
  home: 'M6 19h3v-6h6v6h3v-9l-6-4.5L6 10v9Zm-2 2V9l8-6 8 6v12h-7v-6h-2v6H4Z',
  open: 'M5 21q-.825 0-1.413-.587T3 19V5q0-.825.587-1.413T5 3h7v2H5v14h14v-7h2v7q0 .825-.587 1.413T19 21H5Zm4.7-5.3-1.4-1.4L17.6 5H14V3h7v7h-2V6.4l-9.3 9.3Z',
  chevron: 'M9.4 18 8 16.6l4.6-4.6L8 7.4 9.4 6l6 6-6 6Z',
  settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.47.47 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.47.47 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58ZM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2Z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z',
  trophy: 'M19 5h-2V3H7v2H5a2 2 0 0 0-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5 5 0 0 0 11 15.9V19H7v2h10v-2h-4v-3.1a5 5 0 0 0 3.61-2.96C19.08 12.63 21 10.55 21 8V7a2 2 0 0 0-2-2ZM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8Zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1Z',
  flag: 'M5 21V4h9l.4 2H20v10h-7l-.4-2H7v7H5Zm2-9h7.25l.4 2H18V8h-5.25l-.4-2H7v6Z',
  phone: 'M8 1h8a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm0 3v14h8V4H8Zm3 15.5v1.5h2v-1.5h-2Z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z',
  group: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13Zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5Z',
  queue: 'M3 6h12v2H3V6Zm0 4h12v2H3v-2Zm0 4h8v2H3v-2Zm14 0v-4h2v4h3v2h-3v4h-2v-4h-3v-2h3Z',
  stop: 'M8 16h8V8H8v8Zm4 6q-2.075 0-3.9-.788t-3.175-2.137q-1.35-1.35-2.137-3.175T2 12q0-2.075.788-3.9t2.137-3.175q1.35-1.35 3.175-2.137T12 2q2.075 0 3.9.788t3.175 2.137q1.35 1.35 2.138 3.175T22 12q0 2.075-.788 3.9t-2.137 3.175q-1.35 1.35-3.175 2.138T12 22Zm0-2q3.35 0 5.675-2.325T20 12q0-3.35-2.325-5.675T12 4Q8.65 4 6.325 6.325T4 12q0 3.35 2.325 5.675T12 20Z',
  warning: 'M1 21 12 2l11 19H1Zm3.45-2h15.1L12 6 4.45 19ZM12 18q.425 0 .713-.288T13 17q0-.425-.288-.712T12 16q-.425 0-.712.288T11 17q0 .425.288.713T12 18Zm-1-3h2v-5h-2v5Z',
  info: 'M11 17h2v-6h-2v6Zm1-8q.425 0 .713-.288T13 8q0-.425-.288-.712T12 7q-.425 0-.712.288T11 8q0 .425.288.713T12 9Zm0 13q-2.075 0-3.9-.788t-3.175-2.137q-1.35-1.35-2.137-3.175T2 12q0-2.075.788-3.9t2.137-3.175q1.35-1.35 3.175-2.137T12 2q2.075 0 3.9.788t3.175 2.137q1.35 1.35 2.138 3.175T22 12q0 2.075-.788 3.9t-2.137 3.175q-1.35 1.35-3.175 2.138T12 22Zm0-2q3.35 0 5.675-2.325T20 12q0-3.35-2.325-5.675T12 4Q8.65 4 6.325 6.325T4 12q0 3.35 2.325 5.675T12 20Z',
  help: 'M11.95 18q.525 0 .888-.363t.362-.887-.362-.888-.888-.362-.887.362-.363.888.363.887.887.363Zm-.9-3.85h1.85q0-.825.188-1.3t1.062-1.3q.65-.65 1.025-1.238T15.55 8.9q0-1.4-1.025-2.15T12.1 6q-1.425 0-2.312.75T8.55 8.55l1.65.65q.125-.45.563-.975T12.1 7.7q.8 0 1.2.438t.4.962q0 .5-.3.938t-.75.812q-1.1.975-1.35 1.475t-.25 1.825ZM12 22q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9 2 12t.788-3.9 2.137-3.175T8.1 2.788 12 2t3.9.788 3.175 2.137T21.213 8.1 22 12t-.788 3.9-2.137 3.175-3.175 2.138T12 22Zm0-2q3.35 0 5.675-2.325T20 12t-2.325-5.675T12 4 6.325 6.325 4 12t2.325 5.675T12 20Z',
  star: 'm8.85 17.825 3.15-1.9 3.15 1.925-.825-3.6 2.775-2.4-3.65-.325-1.45-3.4-1.45 3.375-3.65.325 2.775 2.425-.825 3.575ZM5.825 22l1.625-7.025L2 10.25l7.2-.625L12 3l2.8 6.625 7.2.625-5.45 4.725L18.175 22 12 18.275 5.825 22Z',
  coffee: 'M4 21v-2h16v2H4Zm4-4q-1.65 0-2.825-1.175T4 13V3h16q.825 0 1.413.588T22 5v3q0 .825-.588 1.413T20 10h-2v3q0 1.65-1.175 2.825T14 17H8Zm0-2h6q.825 0 1.413-.588T16 13V5H6v8q0 .825.588 1.413T8 15Zm10-7h2V5h-2v3Z',
  language: 'M12 22q-2.05 0-3.875-.788t-3.187-2.15-2.15-3.187T2 12q0-2.075.788-3.887t2.15-3.175 3.187-2.15T12 2q2.075 0 3.888.788t3.174 2.15 2.15 3.175T22 12q0 2.05-.788 3.875t-2.15 3.188-3.175 2.15T12 22Zm0-2.05q.65-.9 1.125-1.875T13.9 16h-3.8q.3 1.1.775 2.075T12 19.95Zm-2.6-.4q-.45-.825-.787-1.713T8.05 16H5.1q.725 1.25 1.813 2.175T9.4 19.55Zm5.2 0q1.4-.45 2.488-1.375T18.9 16h-2.95q-.225.95-.562 1.838T14.6 19.55ZM4.25 14h3.4q-.075-.5-.112-.987T7.5 12q0-.525.038-1.012T7.65 10h-3.4q-.125.5-.188.988T4 12q0 .525.063 1.013T4.25 14Zm5.4 0h4.7q.075-.5.113-.987T14.5 12q0-.525-.038-1.012T14.35 10h-4.7q-.075.5-.112.988T9.5 12q0 .525.038 1.013T9.65 14Zm6.7 0h3.4q.125-.5.188-.987T20 12q0-.525-.062-1.012T19.75 10h-3.4q.075.5.113.988T16.5 12q0 .525-.038 1.013T16.35 14Zm-.4-6h2.95q-.725-1.25-1.812-2.175T14.6 4.45q.45.825.788 1.713T15.95 8ZM10.1 8h3.8q-.3-1.1-.775-2.075T12 4.05q-.65.9-1.125 1.875T10.1 8Zm-5 0h2.95q.225-.95.563-1.838T9.4 4.45Q8 4.9 6.912 5.825T5.1 8Z',
}

/** Icons that point along the line of text, so are mirrored right to left (see .ytkn-icon-mirrored) */
const MIRRORED = new Set(['chevron', 'open'])

/**
 * @param {keyof typeof IconPaths} name
 * @returns {string}
 */
export function Icon(name) {
  const mirrored = MIRRORED.has(name) ? ' ytkn-icon-mirrored' : ''
  return `<svg class="ytkn-icon${mirrored}" viewBox="0 0 24 24" fill="currentcolor" aria-hidden="true"><path d="${IconPaths[name]}" /></svg>`
}
