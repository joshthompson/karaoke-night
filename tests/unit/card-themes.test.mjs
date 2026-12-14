/**
 * Card themes (see extension/scripts/theme-package.mjs, and the guide,
 * site/themes.html): theme.json's checks, the seasons, the CSS made safe
 * and kept to its card, the song's karaoke lines, the .zip reader, and the
 * themes that come with the extension and in tools/themes/, which pass.
 *
 *   node --test tests/unit/
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkManifest, cssUrls, inSeason, songLines, themeCss, themeName, themePath, ThemeError } from '../../extension/scripts/theme-package.mjs'
import { readZip } from '../../extension/scripts/zip.mjs'
import { folderFiles, writeZip } from '../../tools/theme-zip.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const minimal = { format: 1, id: 'my-theme', name: 'My Theme' }
const has = files => path => files.includes(path)
const broken = error => error instanceof ThemeError && error.code === 'broken'

test('a minimal theme.json passes, filled in', () => {
  const manifest = checkManifest(minimal, has(['card.html']))
  assert.equal(manifest.card, 'card.html')
  assert.equal(manifest.style, undefined)
  assert.deepEqual(manifest.fonts, [])
  assert.deepEqual(manifest.strings, {})
  // theme.css is its style if it's there
  assert.equal(checkManifest(minimal, has(['card.html', 'theme.css'])).style, 'theme.css')
})

test('theme.json has to be right', () => {
  const files = has(['card.html', 'theme.css', 'font.woff2', 'cover.png'])
  for (const json of [
    null,
    [],
    { ...minimal, format: 2 },
    { ...minimal, id: 'My Theme' },
    { ...minimal, id: 'a'.repeat(41) },
    { ...minimal, name: '' },
    { ...minimal, name: 'x'.repeat(41) },
    { ...minimal, card: 'missing.html' },
    { ...minimal, card: 'theme.css' },
    { ...minimal, card: '../card.html' },
    { ...minimal, card: 'https://example.com/card.html' },
    { ...minimal, style: 'card.html' },
    { ...minimal, fonts: {} },
    { ...minimal, fonts: [{ family: 'X', file: 'missing.woff2' }] },
    { ...minimal, fonts: [{ family: 'X', file: 'cover.png' }] },
    { ...minimal, season: { from: '12-1', to: '12-26' } },
    { ...minimal, strings: { hello: { de: 'Hallo' } } },
    { ...minimal, cover: [] },
    { ...minimal, cover: { layers: [{ image: 'missing.png' }] } },
  ]) {
    assert.throws(() => checkManifest(json, files), broken, JSON.stringify(json))
  }
})

test('theme.json leaves out what it can\'t use', () => {
  const manifest = checkManifest({
    ...minimal,
    names: { de: 'Mein Thema', pt_BR: 'Meu tema', 'not a language': 'x', fr: 'y'.repeat(41) },
    fonts: [{ family: 'X', file: 'font.woff2', weight: '400 700', style: 'oblique; color: red' }],
    strings: { hello: { en: 'Hello', de: 'Hallo', fr: 3 } },
  }, has(['card.html', 'font.woff2']))
  assert.deepEqual(manifest.names, { de: 'Mein Thema', pt_BR: 'Meu tema' })
  assert.deepEqual(manifest.fonts, [{ family: 'X', file: 'font.woff2', weight: '400 700' }])
  assert.deepEqual(manifest.strings, { hello: { en: 'Hello', de: 'Hallo' } })
  assert.equal(themeName(manifest, 'de'), 'Mein Thema')
  assert.equal(themeName(manifest, 'pt_BR'), 'Meu tema')
  assert.equal(themeName(manifest, 'de_AT'), 'Mein Thema')
  assert.equal(themeName(manifest, 'ja'), 'My Theme')
})

test('paths stay inside the theme', () => {
  assert.equal(themePath('./assets/a.png'), 'assets/a.png')
  for (const path of ['', '/etc/passwd', '../a.png', 'assets/../../a.png', 'assets//a.png', 'a\\b.png', 'https://x.com/a.png', 'data:image/png;base64,AA', 'javascript:alert(1)', 3]) {
    assert.equal(themePath(path), null, String(path))
  }
})

test('seasons, the year round', () => {
  const christmas = { from: '12-01', to: '12-26' }
  const day = text => new Date(`${text}T12:00`)
  assert.equal(inSeason(christmas, day('2026-12-01')), true)
  assert.equal(inSeason(christmas, day('2026-12-26')), true)
  assert.equal(inSeason(christmas, day('2026-12-27')), false)
  assert.equal(inSeason(christmas, day('2026-11-30')), false)
  // Over New Year
  const winter = { from: '12-20', to: '01-06' }
  assert.equal(inSeason(winter, day('2026-12-31')), true)
  assert.equal(inSeason(winter, day('2027-01-03')), true)
  assert.equal(inSeason(winter, day('2027-01-07')), false)
  assert.equal(inSeason(undefined, day('2026-06-13')), true)
})

test('its CSS is kept to its card, its keyframes its own', () => {
  const css = themeCss(`
    /* a comment */
    & { color: red; }
    .sign { animation: drop 1s, ytkn-theme-sing 2s; }
    @keyframes drop { from { top: 0 } to { top: 10px } }
    @import url('https://example.com/x.css');
    @font-face { font-family: X; src: url(x.woff2) }
    @media (prefers-reduced-motion: reduce) { .sign { animation: none } }
  `, { scope: '.card[t="x"]', prefix: 'ytkn-t-x-', resolve: () => null })
  assert.match(css, /^\.card\[t="x"\] \{/)
  assert.match(css, /animation: ytkn-t-x-drop 1s, ytkn-theme-sing 2s/)
  assert.match(css, /@keyframes ytkn-t-x-drop \{/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
  assert.doesNotMatch(css, /@import|@font-face|example\.com|a comment/)
  // The keyframes are outside the card's block, everything else in it
  const scoped = css.slice(0, css.indexOf('@keyframes'))
  assert.equal([...scoped].filter(char => char === '{').length, [...scoped].filter(char => char === '}').length)
})

test('its CSS shows only its own pictures', () => {
  const resolve = path => (path === 'assets/a.png' ? 'chrome-extension://x/themes/t/assets/a.png' : null)
  const png = 'data:image/png;base64,iVBORw0KGgo='
  assert.equal(cssUrls("a { background: url('assets/a.png') }", resolve), 'a { background: url("chrome-extension://x/themes/t/assets/a.png") }')
  assert.equal(cssUrls('a { background: url(https://example.com/a.png) }', resolve), 'a { background: none }')
  assert.equal(cssUrls('a { background: url(../a.png) }', resolve), 'a { background: none }')
  assert.equal(cssUrls(`a { background: url(${png}) }`, resolve), `a { background: url("${png}") }`)
  assert.equal(cssUrls('a { background: url(data:image/svg+xml;base64,PHN2Zz4=) }', resolve), 'a { background: none }')
  // Escapes (that could spell out url) are taken out, so they spell nothing
  assert.equal(cssUrls('a { background: u\\72l(https://example.com/a.png) }', resolve), 'a { background: u72l(https://example.com/a.png) }')
  assert.match(cssUrls("a { background: image-set('https://example.com/a.png' 1x) }", resolve), /ytkn-blocked\(/)
})

test('the song\'s title, as karaoke lines', () => {
  assert.deepEqual(songLines('Moonlight Disco', 15), ['Moonlight Disco'])
  // Broken nearest the middle
  assert.deepEqual(songLines('Moonlight Disco Party (Karaoke)', 15), ['Moonlight Disco', 'Party (Karaoke)'])
  // Too long for two: the first as full as it'll go
  const [first, second] = songLines('Don\'t Stop Me Now (Remastered 2011) - Karaoke Version With Lyrics', 15)
  assert.equal(first, 'Don\'t Stop Me Now')
  assert.ok(second.startsWith('(Remastered'))
  // No spaces: anywhere
  assert.equal(songLines('あ'.repeat(20), 15).length, 2)
})

test('a .zip, written and read back', async () => {
  const files = new Map([
    ['theme.json', new TextEncoder().encode(JSON.stringify(minimal))],
    ['card.html', new TextEncoder().encode('<div>' + 'la '.repeat(500) + '</div>')],
    ['assets/a.bin', new Uint8Array([0, 1, 2, 3, 255])],
  ])
  const zip = writeZip(files)
  const read = await readZip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length), { mostBytes: 1e6, mostFiles: 10 })
  assert.deepEqual([...read.keys()], [...files.keys()])
  for (const [name, data] of files) assert.deepEqual([...read.get(name)], [...data], name)
  await assert.rejects(readZip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length), { mostBytes: 100, mostFiles: 10 }), /tooBig/)
  await assert.rejects(readZip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length), { mostBytes: 1e6, mostFiles: 2 }), /tooBig/)
  await assert.rejects(readZip(new TextEncoder().encode('not a zip at all, no').buffer, { mostBytes: 1e6, mostFiles: 10 }), /notZip/)
})

/** Every theme folder there is: the ones that come with it, the ones to upload, and the website's example */
const folders = [
  ...readdirSync(join(root, 'extension/themes')).map(id => join(root, 'extension/themes', id)),
  ...readdirSync(join(root, 'tools/themes'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(root, 'tools/themes', entry.name, 'theme.json')))
    .map(entry => join(root, 'tools/themes', entry.name)),
  // The example on the website
  join(root, 'site/themes/neon-sign'),
]

for (const folder of folders) {
  test(`the ${folder.split('/').slice(-2).join('/')} theme passes`, () => {
    const files = [...folderFiles(folder).keys()]
    const manifest = checkManifest(JSON.parse(readFileSync(join(folder, 'theme.json'), 'utf8')), has(files))
    assert.equal(manifest.id, folder.split('/').pop())
    // Everything its CSS and card show is there
    const missing = []
    cssUrls(readFileSync(join(folder, manifest.style ?? 'theme.css'), 'utf8'), path => {
      if (!files.includes(path)) missing.push(path)
      return path
    })
    for (const [, src] of readFileSync(join(folder, manifest.card), 'utf8').matchAll(/src="([^"]*)"/g)) {
      if (!files.includes(src)) missing.push(src)
    }
    assert.deepEqual(missing, [])
    // Its CSS uses nothing newer than the extension's oldest Chrome (120)
    assert.doesNotMatch(readFileSync(join(folder, manifest.style ?? 'theme.css'), 'utf8'), /(?<![\w-])(mod|rem|round)\(/)
    // In every language the extension's in
    if (folder.includes('extension/themes')) {
      const languages = readdirSync(join(root, 'extension/_locales')).filter(language => !language.startsWith('en'))
      assert.deepEqual(languages.filter(language => !manifest.names?.[language]), [])
    }
  })
}
