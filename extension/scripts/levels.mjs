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
/**
 * Dead silence for this long (ms), while the video's playing out loud, means
 * the copy of its sound has stopped coming (see send), so capture it afresh
 */
const SILENT_FOR = 1500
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
/** @type {number | null} When the sound measured went dead silent */
let silentSince = null
/** The loudest each band's been lately */
const peaks = BANDS.map(() => PEAK_FLOOR)
/** @type {Set<(levels: YTKNLevels) => void>} On the Player's own page (see Levels.hear) */
const nearby = new Set()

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
    release()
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

  /**
   * The Player: hears the levels it sends, as it sends them (for the animals
   * on stage, see stage-animals.mjs), from the same measuring
   * @param {(levels: YTKNLevels) => void} listener
   * @returns {() => void} Stops listening
   */
  hear(listener) {
    nearby.add(listener)
    return () => nearby.delete(listener)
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
      release()
      capturedVideo = video
      stream = video.captureStream()
    }
    // YouTube plays every video in the same element; each one's sound comes
    // as a new track. The newest, if an old one hasn't ended yet.
    const current = stream.getAudioTracks().filter(audio => audio.readyState === 'live').at(-1) ?? null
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

/** Lets go of the video's sound, to capture it afresh next time (or not at all) */
function release() {
  source?.disconnect()
  source = null
  track = null
  // Only our copies: the video plays on as it was
  stream?.getTracks().forEach(copy => copy.stop())
  stream = null
  capturedVideo = null
  silentSince = null
}

function send() {
  if (!analyser || !sendingFor) return
  const data = new Uint8Array(analyser.frequencyBinCount)
  analyser.getByteFrequencyData(data)
  // Now and then the copy of the sound goes dead while the song plays on (a
  // track for the last video that never ended, perhaps), and the equaliser
  // would stand still for the whole song. Songs are never this silent for
  // long, so start again with a fresh copy.
  const audible = !!capturedVideo && !capturedVideo.muted && capturedVideo.volume > 0
  if (audible && data.every(value => value === 0)) {
    silentSince ??= Date.now()
    if (Date.now() - silentSince > SILENT_FOR) {
      console.log('YTKN Sound levels silent, capturing the sound again')
      release()
      return
    }
  } else {
    silentSince = null
  }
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
  nearby.forEach(listener => listener({ itemId: sendingFor, bars }))
}

function stopSending() {
  if (timer) clearInterval(timer)
  timer = null
}
