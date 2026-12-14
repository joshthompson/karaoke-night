/**
 * Reads a .zip (a card theme: see theme-store.mjs), with the browser's own
 * DecompressionStream, so no library. Files stored as they are, or
 * deflated, as every zip tool makes them; not zip64, or encrypted.
 *
 * Runs in Node too, for the tests.
 */

/**
 * @param {ArrayBuffer} buffer
 * @param {{ mostBytes: number, mostFiles: number }} limits Past either, it stops
 * @returns {Promise<Map<string, Uint8Array>>} Each file, by its path. Folders,
 *   and what macOS adds (__MACOSX/, .DS_Store), are left out.
 * @throws {Error} Not a zip ('notZip'), or too big ('tooBig')
 */
export async function readZip(buffer, { mostBytes, mostFiles }) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  // The end of the central directory: the last record, within the last 64 KB
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('notZip')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count > mostFiles * 4) throw new Error('tooBig')

  const decoder = new TextDecoder()
  /** @type {Map<string, Uint8Array>} */
  const files = new Map()
  let total = 0
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error('notZip')
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extraLength + commentLength

    if (name.endsWith('/') || name.startsWith('__MACOSX/') || name.split('/').pop() === '.DS_Store') continue
    if (flags & 1) throw new Error('notZip')
    if (files.size >= mostFiles) throw new Error('tooBig')
    total += size
    if (total > mostBytes) throw new Error('tooBig')

    if (view.getUint32(local, true) !== 0x04034b50) throw new Error('notZip')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + packed)
    if (method === 0) {
      files.set(name, data.slice())
    } else if (method === 8) {
      const inflated = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
      if (inflated.length !== size) throw new Error('notZip')
      files.set(name, inflated)
    } else {
      throw new Error('notZip')
    }
  }
  return files
}
