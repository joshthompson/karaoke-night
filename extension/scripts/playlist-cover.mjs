import { CardThemes } from './card-themes.mjs'
import { lang, locale, t } from './i18n.mjs'
import { RemoteConfig } from './remote-config.mjs'
import { YouTubeApi } from './youtube-api.mjs'

/**
 * A cover picture for each playlist Karaoke Night makes on YouTube (tonight's
 * songs, see night-playlist.mjs, and song requests, see requests.mjs), in
 * the look of the host's card theme (see CardThemes): the theme's name, and
 * under it the night's date, or REQUEST PLAYLIST.
 *
 * Drawn on a canvas, 1280×720 (YouTube's 16:9): the classic card's here,
 * and a card theme's from its theme.json's cover (see drawLayers), or if it
 * has none, the classic one with its name. Everything's big: YouTube shows
 * covers small.
 *
 * Put on the playlist as YouTube's playlist page does when someone picks a
 * picture for it (see upload): once, as the playlist's made, and never
 * tried again. A playlist without its cover is still fine.
 */

export const WIDTH = 1280
export const HEIGHT = 720

/**
 * @typedef {Object} YTKNCoverOptions
 * @property {string=} theme The card theme (state.cardTheme): Automatic's is the date's
 * @property {'night' | 'requests'} kind Which playlist
 * @property {Date=} date The night's date (for 'night'), today if not given
 */

export const PlaylistCover = {
  /**
   * @param {YTKNCoverOptions} options
   * @returns {Promise<Blob>} A PNG
   */
  async make(options) {
    // (On a page, a canvas of the page's, which has the theme's lettering)
    if (globalThis.document) {
      const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT })
      await PlaylistCover.draw(canvas, options)
      return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No picture')), 'image/png'))
    }
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT)
    await PlaylistCover.draw(canvas, options)
    return canvas.convertToBlob({ type: 'image/png' })
  },

  /**
   * Makes a playlist's cover and puts it on the playlist, on the user's
   * YouTube account. Never throws: if it can't, the playlist keeps YouTube's
   * own cover (its first song's picture).
   * @param {string} playlistId
   * @param {YTKNCoverOptions} options
   * @returns {Promise<boolean>} Whether it's on
   */
  async upload(playlistId, options) {
    if (RemoteConfig.isOff('playlistCovers')) return false
    try {
      const blobId = await uploadImage(await PlaylistCover.make(options))
      const result = await YouTubeApi.call('browse/edit_playlist', {
        playlistId,
        actions: [{
          action: 'ACTION_SET_CUSTOM_THUMBNAIL',
          addedCustomThumbnail: {
            imageKey: { type: 'PLAYLIST_IMAGE_TYPE_CUSTOM_THUMBNAIL', name: 'studio_square_thumbnail' },
            playlistScottyEncryptedBlobId: blobId,
          },
        }],
      })
      const done = result?.status === 'STATUS_SUCCEEDED'
      console.log(done ? 'YTKN Playlist cover: put on' : 'YTKN Playlist cover: YouTube said no', done ? '' : result)
      return done
    } catch (error) {
      console.log('YTKN Playlist cover: couldn\'t put it on', error)
      return false
    }
  },

  /**
   * @param {HTMLCanvasElement | OffscreenCanvas} canvas WIDTH × HEIGHT
   * @param {YTKNCoverOptions} options
   */
  async draw(canvas, { theme, kind, date = new Date() }) {
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
    const line = kind === 'requests'
      ? t('playlistCoverRequests')
      : date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    await CardThemes.start()
    const info = CardThemes.resolve(theme, date)
    const name = CardThemes.name(info)
    const loaded = info.manifest?.cover && await CardThemes.load(info.id).catch(error => {
      console.log('YTKN Playlist cover: couldn\'t load the theme', error)
      return null
    })
    if (loaded) await drawLayers(ctx, loaded, { name, line })
    else await drawClassic(ctx, name, line)
  },
}

/* Putting it on YouTube */

/** Where YouTube's playlist page uploads a playlist's picture */
const UPLOAD_PATH = '/playlist_image_upload/playlist_custom_thumbnail'

/**
 * Uploads a picture the way YouTube's playlist page does (Google's
 * resumable upload, all in one go): first saying how big it is, which
 * answers with where to send it, then sending it
 * @param {Blob} image
 * @returns {Promise<string>} The uploaded picture's ID, for the playlist
 */
async function uploadImage(image) {
  const start = await fetch(UPLOAD_PATH, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(image.size),
      'X-Goog-Upload-Protocol': 'resumable',
    },
    body: '',
  })
  if (!start.ok) throw new Error(`Upload start: ${start.status}`)
  const to = new URL(start.headers.get('X-Goog-Upload-URL') ?? '', window.location.origin)
  // (only ever back to YouTube, where it started)
  if (to.origin !== window.location.origin || !to.pathname.startsWith(UPLOAD_PATH)) throw new Error('Upload: nowhere to send it')
  const sent = await fetch(to, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      'X-Goog-Upload-Command': 'upload, finalize',
      'X-Goog-Upload-Offset': '0',
    },
    body: image,
  })
  if (!sent.ok) throw new Error(`Upload: ${sent.status}`)
  const { encryptedBlobId } = await sent.json()
  if (!encryptedBlobId) throw new Error('Upload: no ID for it')
  return encryptedBlobId
}

/* Loading the art */

/**
 * The extension's own pictures, as bitmaps (read, rather than loaded into an
 * <img>, so the canvas can still be saved on YouTube's page)
 * @param {string[]} paths In assets/
 * @returns {Promise<Record<string, ImageBitmap>>} By name, without .png
 */
async function load(paths) {
  const bitmaps = await Promise.all(paths.map(async path => {
    const blob = await (await fetch(chrome.runtime.getURL(`assets/${path}`))).blob()
    return createImageBitmap(blob)
  }))
  return Object.fromEntries(paths.map((path, i) => [path.split('/').pop().replace('.png', ''), bitmaps[i]]))
}

/* Drawing */

/**
 * Text with a solid outline all round, the pixel way (as the card's
 * text-shadows), and maybe a drop shadow under it all
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {{ fill: string, outline: string, width: number, shadow?: [number, number, string] }} look
 */
function outlined(ctx, text, x, y, { fill, outline, width, shadow }) {
  const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]
  if (shadow) {
    const [dx, dy, colour] = shadow
    ctx.fillStyle = colour
    around.forEach(([ax, ay]) => ctx.fillText(text, x + dx + ax * width, y + dy + ay * width))
  }
  ctx.fillStyle = outline
  around.forEach(([ax, ay]) => ctx.fillText(text, x + ax * width, y + ay * width))
  ctx.fillStyle = fill
  ctx.fillText(text, x, y)
}

/**
 * The biggest font size, up to most, that fits the text in width
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {(size: number) => string} font
 * @param {number} most
 * @param {number} width
 */
function fit(ctx, text, font, most, width) {
  let size = most
  ctx.font = font(size)
  while (size > 8 && ctx.measureText(text).width > width) ctx.font = font(--size)
  return size
}

/**
 * The classic card: its old-school karaoke video's sunset (see
 * tools/make-title-art.mjs), in its neon frame, the animals watching
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} title
 * @param {string} line
 */
async function drawClassic(ctx, title, line) {
  const art = await load(['title-card.png', 'title-card-audience.png'])
  const h = HEIGHT / 100
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.drawImage(art['title-card'], 0, 0, WIDTH, HEIGHT)

  // The neon frame, the art dimmed inside it
  const frame = new Path2D()
  frame.roundRect(10 * h, 10 * h, WIDTH - 20 * h, HEIGHT - 20 * h, 10 * h)
  ctx.fillStyle = 'rgb(10 3 24 / 0.6)'
  ctx.fill(frame)
  ctx.strokeStyle = 'magenta'
  ctx.lineWidth = 1.4 * h
  ctx.shadowColor = 'magenta'
  ctx.shadowBlur = 3 * h
  ctx.stroke(frame)
  ctx.stroke(frame)

  // KARAOKE NIGHT, and under it, in yellow, which playlist
  const font = size => `${size}px Roboto, Arial, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const glow = (text, y, size, colour, halo) => {
    fit(ctx, text, font, size, WIDTH - 36 * h)
    ctx.shadowColor = halo
    ctx.shadowBlur = 1.5 * h
    ctx.fillStyle = colour
    ctx.fillText(text, WIDTH / 2, y)
  }
  glow(title.toLocaleUpperCase(lang), 36 * h, 13 * h, 'magenta', 'magenta')
  glow(`― ${line.toLocaleUpperCase(lang)} ―`, 54 * h, 8 * h, 'yellow', '#ffcc00')
  ctx.shadowBlur = 0

  ctx.drawImage(art['title-card-audience'], 0, 0, WIDTH, HEIGHT)
}

/**
 * A card theme's cover, from its theme.json: its layers, one over the
 * other, on a 1280×720 canvas (see the guide, site/themes.html):
 *
 * - { "image": "assets/cover.png", "x", "y", "width", "height", "smooth", "flip", "opacity" }:
 *   a picture of the theme's, the whole cover unless placed, pixelated
 *   unless smooth, mirrored left to right if flip
 * - { "rect": [x, y, width, height], "radius", "fill", "stroke", "strokeWidth", "glow", "glowBlur" }
 * - { "text": "brand" | "name" | "line", "x", "y", "maxWidth", "size", "font", "weight",
 *     "fill", "outline", "outlineWidth", "shadow": [x, y, colour], "glow", "glowBlur",
 *     "uppercase", "align", "format" }: Karaoke Night, the theme's name, or
 *   the date (or REQUEST PLAYLIST), centred on x, y (format: "― {} ―"),
 *   as big as fits maxWidth, up to size
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./card-themes.mjs').YTKNLoadedTheme} theme
 * @param {{ name: string, line: string }} words
 */
async function drawLayers(ctx, theme, { name, line }) {
  const layers = theme.info.manifest?.cover?.layers ?? []
  const images = await Promise.all(layers.map(async layer => typeof layer?.image === 'string'
    ? createImageBitmap(await theme.blob(layer.image)).catch(() => null)
    : null))
  const colour = value => typeof value === 'string' && value.length < 60 ? value : null
  const size = value => Number.isFinite(value) ? value : null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  layers.forEach((layer, i) => {
    ctx.save()
    ctx.globalAlpha = Math.min(Math.max(size(layer.opacity) ?? 1, 0), 1)
    if (images[i]) {
      ctx.imageSmoothingEnabled = !!layer.smooth
      const [x, y, width, height] = [size(layer.x) ?? 0, size(layer.y) ?? 0, size(layer.width) ?? WIDTH, size(layer.height) ?? HEIGHT]
      // (Mirrored, left to right)
      if (layer.flip) {
        ctx.translate(x + width, y)
        ctx.scale(-1, 1)
        ctx.drawImage(images[i], 0, 0, width, height)
      } else {
        ctx.drawImage(images[i], x, y, width, height)
      }
    } else if (Array.isArray(layer.rect) && layer.rect.length === 4 && layer.rect.every(Number.isFinite)) {
      const path = new Path2D()
      path.roundRect(...layer.rect, size(layer.radius) ?? 0)
      if (colour(layer.glow)) {
        ctx.shadowColor = layer.glow
        ctx.shadowBlur = size(layer.glowBlur) ?? 20
      }
      if (colour(layer.fill)) {
        ctx.fillStyle = layer.fill
        ctx.fill(path)
      }
      if (colour(layer.stroke)) {
        ctx.strokeStyle = layer.stroke
        ctx.lineWidth = size(layer.strokeWidth) ?? 4
        ctx.stroke(path)
      }
    } else if (['brand', 'name', 'line'].includes(layer.text)) {
      let text = layer.text === 'brand' ? 'Karaoke Night' : layer.text === 'name' ? name : line
      if (layer.uppercase) text = text.toLocaleUpperCase(lang)
      if (typeof layer.format === 'string' && layer.format.includes('{}')) text = layer.format.replace('{}', text)
      const family = typeof layer.font === 'string' ? `"${layer.font.replace(/["\\]/g, '')}", ` : ''
      const weight = /^(bold|normal|[1-9]00)$/.test(layer.weight ?? '') ? `${layer.weight} ` : ''
      const font = px => `${weight}${px}px ${family}"Arial Black", system-ui, sans-serif`
      ctx.textAlign = ['left', 'right'].includes(layer.align) ? layer.align : 'center'
      ctx.textBaseline = 'middle'
      fit(ctx, text, font, size(layer.size) ?? 80, size(layer.maxWidth) ?? WIDTH - 80)
      const x = size(layer.x) ?? WIDTH / 2
      const y = size(layer.y) ?? HEIGHT / 2
      const fill = colour(layer.fill) ?? '#fff'
      if (colour(layer.glow)) {
        ctx.shadowColor = layer.glow
        ctx.shadowBlur = size(layer.glowBlur) ?? 16
      }
      if (colour(layer.outline)) {
        const shadow = Array.isArray(layer.shadow) && layer.shadow.length === 3 && colour(layer.shadow[2])
          ? /** @type {[number, number, string]} */ (layer.shadow) : undefined
        outlined(ctx, text, x, y, { fill, outline: layer.outline, width: size(layer.outlineWidth) ?? 4, shadow })
      } else {
        if (Array.isArray(layer.shadow) && colour(layer.shadow[2])) {
          ctx.fillStyle = layer.shadow[2]
          ctx.fillText(text, x + (size(layer.shadow[0]) ?? 0), y + (size(layer.shadow[1]) ?? 0))
        }
        ctx.fillStyle = fill
        ctx.fillText(text, x, y)
      }
    }
    ctx.restore()
  })
}
