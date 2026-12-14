/**
 * Packs a card theme's folder into a .zip, ready to add in Karaoke Night's
 * settings (Card theme, Add a theme…). The folder has theme.json at its top:
 * see the guide, site/themes.html.
 *
 *   node tools/theme-zip.mjs tools/themes/scoop-busaroke [out.zip]
 *
 * Without out.zip, it's written to dist/themes/<id>.zip.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = bytes => (bytes.reduce((c, byte) => CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0

/**
 * @param {Map<string, Uint8Array>} files By path within the zip
 * @returns {Buffer} The zip
 */
export function writeZip(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, data] of files) {
    const path = Buffer.from(name)
    const packed = deflateRawSync(data, { level: 9 })
    const store = packed.length >= data.length
    const body = store ? Buffer.from(data) : packed
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(store ? 0 : 8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(path.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(store ? 0 : 8, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(path.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, path, body)
    centrals.push(central, path)
    offset += local.length + path.length + body.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.size, 8)
  end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

/**
 * Every file in a folder, by its path within it (leaving out dotfiles, and
 * any make-art script, which is how the art's made, not part of the theme)
 * @param {string} folder
 * @returns {Map<string, Uint8Array>}
 */
export function folderFiles(folder) {
  const files = new Map()
  const walk = dir => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.') || /^make-.*\.mjs$/.test(name)) continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else files.set(relative(folder, path).split('\\').join('/'), readFileSync(path))
    }
  }
  walk(folder)
  return files
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder, out] = process.argv.slice(2)
  if (!folder) {
    console.error('Usage: node tools/theme-zip.mjs <theme folder> [out.zip]')
    process.exit(1)
  }
  const { id } = JSON.parse(readFileSync(join(folder, 'theme.json'), 'utf8'))
  const target = resolve(out ?? join('dist', 'themes', `${id ?? basename(folder)}.zip`))
  mkdirSync(resolve(target, '..'), { recursive: true })
  const zip = writeZip(folderFiles(folder))
  writeFileSync(target, zip)
  console.log(`Wrote ${relative(process.cwd(), target)} (${(zip.length / 1024).toFixed(1)} KB)`)
}
