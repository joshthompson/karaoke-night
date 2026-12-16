/**
 * Makes the Karaoke Night promo video, youtube/karaoke-night-<language>.mp4:
 * 1920x1080, about 72 seconds, with its own soundtrack. With it, for
 * YouTube: its thumbnail (karaoke-night-<language>.png, or .jpg if a PNG's
 * over YouTube's 2 MB) and its title and description, with chapters
 * (karaoke-night-<language>.txt). See README.md.
 *
 *   node youtube/video/make-video.mjs                 English
 *   node youtube/video/make-video.mjs en de           these languages (words/<language>.json)
 *   node youtube/video/make-video.mjs --no-video      just the thumbnail, title and description
 *   node youtube/video/make-video.mjs --stills 3,40   just pictures of these moments (seconds), in youtube/video/stills/
 *   node youtube/video/make-video.mjs --from 36 --to 52   just this part (a preview, ..-preview.mp4)
 *   node youtube/video/make-video.mjs --fps 60        smoother (30 if not given)
 *
 * It needs Google Chrome (or set CHROME to another Chrome or Chromium) and
 * ffmpeg. Chrome runs the extension's own Karaoke Controls, Player and
 * title card with a made-up night (screens.mjs), renders the soundtrack
 * (music.mjs), and draws each frame of video.html, which ffmpeg puts
 * together with the soundtrack. Chrome may only load from this script's
 * own server, so nothing is ever asked of YouTube.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from './chrome.mjs'
import { takeScreens } from './screens.mjs'
import { CHAPTERS, LENGTH, SCENES, SONG, at } from './timeline.mjs'
import { thumbnails } from '../../tools/store-screenshots/thumbnails.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const out = join(here, '..')
const SIZE = { width: 1920, height: 1080 }

// What's asked for
const args = process.argv.slice(2)
const option = name => {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return null
  const [value] = args.splice(i, 2).slice(1)
  return value
}
const stills = option('stills')?.split(',').map(Number)
const from = Number(option('from') ?? 0)
const to = Number(option('to') ?? LENGTH)
const fps = Number(option('fps') ?? 30)
const noVideo = args.includes('--no-video') && Boolean(args.splice(args.indexOf('--no-video'), 1))
const languages = args.length ? args : ['en']
const preview = from > 0 || to < LENGTH
for (const language of languages) {
  if (!existsSync(join(here, 'words', `${language}.json`))) fail(`No words for ${language}: add youtube/video/words/${language}.json`)
}
if (!stills && !noVideo && spawnSync('ffmpeg', ['-version']).status !== 0) fail('It needs ffmpeg (brew install ffmpeg)')

const made = new Map(thumbnails())
const work = mkdtempSync(join(tmpdir(), 'karaoke-night-video-work-'))
const { origin, page, stop } = await start(made)
process.on('SIGINT', () => stop().finally(() => { rmSync(work, { recursive: true, force: true }); process.exit(130) }))

try {
  const soundtrack = stills || noVideo ? null : await makeSoundtrack()
  for (const language of languages) {
    console.log(`${language}:`)
    const words = await prepare(language)
    if (stills) {
      await takeStills(language)
      continue
    }
    await makeThumbnail(language)
    writeDescription(language, words)
    if (!noVideo) await makeVideo(language, soundtrack)
  }
  if (page.blocked.size) console.log(`\nBlocked, as everything but ${origin} is:\n${[...page.blocked].map(url => `  ${url}`).join('\n')}`)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await stop()
  rmSync(work, { recursive: true, force: true })
}

/**
 * Renders the soundtrack in Chrome, and evens out its loudness for YouTube
 * (-14 LUFS)
 * @returns {Promise<string>} The WAV's path
 */
async function makeSoundtrack() {
  console.log('Soundtrack…')
  await page.open(`${origin}/video/soundtrack.html`, { width: 400, height: 300, timeout: 600 })
  const raw = join(work, 'soundtrack-raw.wav')
  writeFileSync(raw, made.get('/upload/soundtrack.wav'))
  // Measured first, then evened out in one go, so it isn't squashed
  const measure = spawnSync('ffmpeg', ['-hide_banner', '-i', raw, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf8' })
  const measured = JSON.parse(measure.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/)?.[0] ?? 'null')
  if (!measured) throw new Error(`ffmpeg couldn't measure the soundtrack:\n${measure.stderr}`)
  const wav = join(work, 'soundtrack.wav')
  const filter = `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`
  const even = spawnSync('ffmpeg', ['-hide_banner', '-y', '-i', raw, '-af', filter, '-ar', '48000', wav], { encoding: 'utf8' })
  if (even.status !== 0) throw new Error(`ffmpeg couldn't even out the soundtrack:\n${even.stderr}`)
  console.log(`  ${measured.input_i} LUFS, evened out to -14`)
  return wav
}

/**
 * The screens and words in a language, served for video.html, which is
 * then opened
 * @param {string} language
 */
async function prepare(language) {
  const english = JSON.parse(readFileSync(join(here, 'words/en.json'), 'utf8'))
  const own = JSON.parse(readFileSync(join(here, 'words', `${language}.json`), 'utf8'))
  const words = merge(english, own)
  words.song.lyrics.forEach((line, i) => {
    if (line.length !== SONG[i].length) throw new Error(`words/${language}.json: song.lyrics line ${i + 1} has ${line.length} parts, for ${SONG[i].length} notes`)
  })
  console.log('  The extension’s screens…')
  const { pictures, boxes } = await takeScreens(page, origin, { language, typed: words.search.typed, singers: words.singers, song: words.song.title, lyrics: words.song.lyrics })
  for (const [name, picture] of pictures) made.set(`/shots/${name}`, picture)
  made.set('/shots/boxes.json', Buffer.from(JSON.stringify(boxes)))
  made.set('/words.json', Buffer.from(JSON.stringify(words)))
  await page.send('Emulation.setDefaultBackgroundColorOverride', {})
  await page.open(`${origin}/video/video.html?lang=${language}`, { ...SIZE, timeout: 60 })
  return words
}

/** Pictures of some moments, to check them */
async function takeStills(language) {
  const folder = join(here, 'stills')
  mkdirSync(folder, { recursive: true })
  for (const time of stills) {
    await page.evaluate(`seek(${time})`)
    const file = join(folder, `${language}-${time}.png`)
    writeFileSync(file, await page.capture())
    console.log(`  ${file}`)
  }
}

/**
 * The thumbnail, at the 1280x720 YouTube asks for: a PNG, or a JPEG if
 * the PNG's over YouTube's 2 MB
 * @param {string} language
 */
async function makeThumbnail(language) {
  await page.evaluate('thumbnail()')
  const clip = { x: 0, y: 0, ...SIZE, scale: 1280 / SIZE.width }
  const base = join(out, `karaoke-night-${language}`)
  let picture = await page.capture({ clip })
  let file = `${base}.png`
  if (picture.length > 2_000_000) {
    picture = await page.capture({ clip, format: 'jpeg', quality: 92 })
    file = `${base}.jpg`
  }
  for (const old of [`${base}.png`, `${base}.jpg`]) rmSync(old, { force: true })
  writeFileSync(file, picture)
  console.log(`  ${file} (${Math.round(picture.length / 1000)} KB)`)
}

/**
 * The video's title and description for YouTube, with its chapters,
 * from the words' youtube part
 * @param {string} language
 * @param {any} words
 */
function writeDescription(language, words) {
  const youtube = words.youtube
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
  const chapters = Object.entries(CHAPTERS).map(([key, scene]) => `${clock(at(SCENES[scene][0]))} ${youtube.chapters[key]}`)
  const description = [
    ...youtube.description,
    chapters.join('\n'),
    `${youtube.get} ${youtube.store}\n${youtube.website} https://joshthompson.github.io/karaoke-night/`,
    youtube.independent,
  ].join('\n\n')
  // As YouTube allows
  if (youtube.title.length > 100) console.warn(`  The title's over YouTube's 100 characters`)
  if (description.length > 5000) console.warn(`  The description's over YouTube's 5,000 characters`)
  if (/[<>]/.test(youtube.title + description)) console.warn(`  YouTube doesn't allow < or > in titles or descriptions`)
  const file = join(out, `karaoke-night-${language}.txt`)
  writeFileSync(file, `TITLE\n${youtube.title}\n\nDESCRIPTION\n${description}\n`)
  console.log(`  ${file}`)
}

/**
 * Every frame, into ffmpeg with the soundtrack
 * @param {string} language
 * @param {string} soundtrack
 */
async function makeVideo(language, soundtrack) {
  const file = join(out, `karaoke-night-${language}${preview ? '-preview' : ''}.mp4`)
  const ffmpeg = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
    '-ss', String(from), '-t', String(to - from), '-i', soundtrack,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((resolve, reject) => ffmpeg.once('exit', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg stopped with ${code}`)))))
  const frames = Math.round((to - from) * fps)
  const started = Date.now()
  for (let frame = 0; frame < frames; frame++) {
    await page.evaluate(`seek(${from + frame / fps})`)
    const picture = await page.capture({ format: 'jpeg', quality: 95 })
    if (!ffmpeg.stdin.write(picture)) await new Promise(resolve => ffmpeg.stdin.once('drain', resolve))
    if (frame % fps === 0) process.stdout.write(`\r  Frames: ${Math.round(frame / frames * 100)}% (${Math.round((Date.now() - started) / 1000)}s)`)
  }
  ffmpeg.stdin.end()
  await done
  process.stdout.write('\n')
  console.log(`  ${file}`)
}

/** The words in a language, with English for any it doesn't have yet */
function merge(english, own) {
  if (typeof english !== 'object' || english === null || Array.isArray(english)) return own ?? english
  return Object.fromEntries(Object.keys(english).map(key => [key, merge(english[key], own?.[key])]))
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
