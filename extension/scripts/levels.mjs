/**
 * Live sound levels of the song playing on the Player, for the little
 * equaliser the Kiosk shows on it in the queue (in place of "Now").
 *
 * The Player measures them from a copy of the video's sound
 * (video.captureStream()), so the song itself plays exactly as before, and
 * sends them about 20 times a second over a BroadcastChannel: the Kiosk and
 * the Player are both YouTube pages, which can talk to each other that way
 * (chrome.storage, used for everything else, is too slow for this).
 *
 * Measuring needs an audio context, which browsers only start after a click
 * (or on sites the user plays a lot of media on), as for a key change (see
 * pitch.mjs). Until then nothing's sent, and the Kiosk's bars just dance.
 */

const CHANNEL = 'ytkn-levels'
/** How often the Player sends levels */
const EVERY = 50
/** Frequency bins (of 128, ~190Hz each) behind each bar: bass, low mids, high mids and treble */
const BANDS = [[0, 2], [2, 6], [6, 18], [18, 50]]
/**
 * Each bar is measured against the loudest its band's been lately, so every
 * bar uses its whole height in quiet songs and loud ones, and in the treble
 * as well as the bass. This is how much of that loudest it keeps each time.
 */
const PEAK_KEEP = 0.995
/** The quietest a band's loudest can be (of 255), so near-silence stays low */
const PEAK_FLOOR = 48
/** Bars this many, for the Kiosk */
export const LEVEL_BARS = BANDS.length

/** @type {BroadcastChannel | null} */
let channel = null
/** @type {AudioContext | null} */
let context = null
/** @type {AnalyserNode | null} */
let analyser = null
/** @type {HTMLVideoElement | null} */
let capturedVideo = null
/** @type {MediaStream | null} */
let stream = null
/** @type {MediaStreamTrack | null} */
let track = null
/** @type {MediaStreamAudioSourceNode | null} */
let source = null
/** @type {ReturnType<typeof setInterval> | null} */
let timer = null
/** @type {string | null} */
let sendingFor = null
let failed = false
/** The loudest each band's been lately */
const peaks = BANDS.map(() => PEAK_FLOOR)

/**
 * @typedef {Object} YTKNLevels
 * @property {string} itemId The queue item they're for
 * @property {number[]} bars LEVEL_BARS of them, 0 to 1
 */

export const Levels = {
  /**
   * The Player: call on every tick. Sends levels while the song's playing.
   * @param {HTMLVideoElement | null} video
   * @param {string | null} itemId The song playing, or null for none (or an advert)
   */
  follow(video, itemId) {
    sendingFor = itemId
    if (!video || !itemId || video.paused || failed || !capture(video)) return stopSending()
    timer ??= setInterval(send, EVERY)
  },

  /** The Player's gone */
  stop() {
    stopSending()
    source?.disconnect()
    source = null
    track = null
    stream = null
    capturedVideo = null
    context?.close().catch(() => {})
    context = null
    analyser = null
  },

  /**
   * The Kiosk: hears levels as they come
   * @param {(levels: YTKNLevels) => void} listener
   * @returns {() => void} Stops listening
   */
  listen(listener) {
    const listening = new BroadcastChannel(CHANNEL)
    listening.onmessage = event => {
      const { itemId, bars } = event.data ?? {}
      if (typeof itemId === 'string' && Array.isArray(bars)) listener({ itemId, bars })
    }
    return () => listening.close()
  },
}

/**
 * Listens to a copy of the video's sound, ready to measure
 * @param {HTMLVideoElement} video
 * @returns {boolean} Whether it can be measured now
 */
function capture(video) {
  try {
    if (!context) {
      context = new AudioContext()
      analyser = context.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.55
    }
    if (context.state === 'suspended') context.resume().catch(() => {})
    if (video !== capturedVideo) {
      capturedVideo = video
      stream = video.captureStream()
    }
    // YouTube plays every video in the same element; each one's sound comes
    // as a new track
    const current = stream.getAudioTracks().find(audio => audio.readyState === 'live') ?? null
    if (current !== track) {
      source?.disconnect()
      track = current
      source = current ? context.createMediaStreamSource(new MediaStream([current])) : null
      source?.connect(analyser)
    }
    return !!source && context.state === 'running'
  } catch (error) {
    console.log('YTKN Sound levels unavailable', error)
    failed = true
    return false
  }
}

function send() {
  if (!analyser || !sendingFor) return
  const data = new Uint8Array(analyser.frequencyBinCount)
  analyser.getByteFrequencyData(data)
  const bars = BANDS.map(([from, to], band) => {
    let sum = 0
    for (let i = from; i < to; i++) sum += data[i]
    const level = sum / (to - from)
    peaks[band] = Math.max(level, PEAK_FLOOR, peaks[band] * PEAK_KEEP)
    // Squared, so the beat stands out from the rest
    return Math.round((level / peaks[band]) ** 2 * 100) / 100
  })
  channel ??= new BroadcastChannel(CHANNEL)
  channel.postMessage({ itemId: sendingFor, bars })
}

function stopSending() {
  if (timer) clearInterval(timer)
  timer = null
}
