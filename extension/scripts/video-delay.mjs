/**
 * Shows the Player's video a moment late, so its lyrics come up later
 * against the music (see lyrics.mjs). The audio can't be played early, so the
 * picture waits instead.
 *
 * Each frame YouTube's <video> shows is copied (smaller, to save memory)
 * as it's shown, and a canvas laid over the video draws the frame from that
 * long ago. The video keeps playing underneath: its time is still the
 * music's, so pausing, seeking and speed changes all stay in step.
 */

/** Frames are kept at most this tall: enough for a TV, and a second's worth fits in memory */
const MAX_HEIGHT = 720
/** No more than this many frames are kept, whatever happens */
const MAX_FRAMES = 150

/** @type {HTMLVideoElement | null} */
let video = null
/** @type {HTMLCanvasElement | null} */
let canvas = null
/** @type {CanvasRenderingContext2D | null} */
let context = null
let delay = 0
/** @type {{ time: number, bitmap: ImageBitmap }[]} Oldest first */
let frames = []
/** @type {ImageBitmap | null} */
let drawn = null
let frameCallback = 0
let animationFrame = 0
let box = ''

export const VideoDelay = {
  /**
   * Call this whenever anything might have changed. It's cheap when nothing has.
   * @param {HTMLVideoElement | null} target
   * @param {number} seconds How late to show the picture, 0 for not at all
   */
  apply(target, seconds) {
    if (!target || !(seconds > 0) || !('requestVideoFrameCallback' in target)) {
      VideoDelay.stop()
      return
    }
    if (target !== video) {
      VideoDelay.stop()
      start(target)
    }
    delay = seconds
  },

  /** Shows the video as it is again */
  stop() {
    if (!video) return
    video.cancelVideoFrameCallback(frameCallback)
    video.removeEventListener('seeking', clear)
    cancelAnimationFrame(animationFrame)
    canvas?.remove()
    clear()
    video = null
    canvas = null
    context = null
    box = ''
  },
}

/**
 * @param {HTMLVideoElement} target
 */
function start(target) {
  video = target
  canvas = document.createElement('canvas')
  canvas.className = 'ytkn-video-delay'
  // Fitted in the video's box with black bars, as the video fits its picture
  canvas.style.cssText = 'position: absolute; pointer-events: none; display: none; object-fit: contain; background: #000'
  video.after(canvas)
  context = canvas.getContext('2d')
  // A jump (a restart or seek) leaves the frames kept from before it behind
  video.addEventListener('seeking', clear)
  frameCallback = video.requestVideoFrameCallback(capture)
  animationFrame = requestAnimationFrame(draw)
}

/**
 * Copies each frame as the video shows it
 * @param {number} now
 * @param {VideoFrameCallbackMetadata} metadata
 */
function capture(now, metadata) {
  if (!video) return
  const source = video
  frameCallback = source.requestVideoFrameCallback(capture)
  const height = Math.min(MAX_HEIGHT, source.videoHeight)
  if (!height) return
  const width = Math.round(source.videoWidth * height / source.videoHeight)
  createImageBitmap(source, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' })
    .then(bitmap => {
      if (video !== source) return bitmap.close()
      frames.push({ time: metadata.mediaTime, bitmap })
      while (frames.length > MAX_FRAMES) frames.shift().bitmap.close()
    })
    .catch(() => {})
}

/** Draws the frame from `delay` seconds ago, over the video */
function draw() {
  if (!video || !canvas || !context) return
  animationFrame = requestAnimationFrame(draw)

  // Lined up with the video, which YouTube sizes and places itself
  const position = `${video.offsetLeft},${video.offsetTop},${video.offsetWidth},${video.offsetHeight}`
  if (position !== box) {
    box = position
    Object.assign(canvas.style, {
      left: `${video.offsetLeft}px`,
      top: `${video.offsetTop}px`,
      width: `${video.offsetWidth}px`,
      height: `${video.offsetHeight}px`,
    })
  }

  // The latest frame from at least `delay` ago (or the first there is, just
  // after a jump), letting go of any older ones
  const target = video.currentTime - delay
  while (frames.length > 1 && frames[1].time <= target) {
    const old = frames.shift()
    if (old.bitmap !== drawn) old.bitmap.close()
  }
  const frame = frames[0]
  canvas.style.display = frame ? 'block' : 'none'
  if (!frame || frame.bitmap === drawn) return

  if (drawn && !frames.some(kept => kept.bitmap === drawn)) drawn.close()
  if (canvas.width !== frame.bitmap.width || canvas.height !== frame.bitmap.height) {
    canvas.width = frame.bitmap.width
    canvas.height = frame.bitmap.height
  }
  context.drawImage(frame.bitmap, 0, 0)
  drawn = frame.bitmap
}

/** Lets go of every frame kept */
function clear() {
  for (const frame of frames) if (frame.bitmap !== drawn) frame.bitmap.close()
  frames = []
  drawn?.close()
  drawn = null
}
