import qrcode from './vendor/qrcode.mjs'

/** The last one made: the Player asks for the same one every tick */
let last = { text: '', svg: '' }

/**
 * A QR code, as an SVG that fills whatever it's put in: dark squares on
 * white, with a square of white round them. Scanners need more quiet
 * margin than that: it's on a white card whose padding makes up the rest
 * (.ytkn-stage-requests)
 * @param {string} text Something short, e.g. a link
 * @returns {string} HTML
 */
export function qrSvg(text) {
  if (last.text === text) return last.svg
  // (The smallest size that fits; medium error correction, for a screen
  // across a room that's partly in shadow, or has a glare on it)
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  const count = code.getModuleCount()
  const margin = 1
  const size = count + margin * 2
  let path = ''
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      if (code.isDark(row, column)) path += `M${column + margin} ${row + margin}h1v1h-1z`
    }
  }
  const svg = `<svg class="ytkn-qr" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff" /><path d="${path}" fill="#000" /></svg>`
  last = { text, svg }
  return svg
}
