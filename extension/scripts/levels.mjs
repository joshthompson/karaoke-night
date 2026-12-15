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
 *
 * The Player also asks how the song sounds (see Levels.heard): whether it's
 * fading out, or has gone quiet, which is how it knows a song's over before
 * the video is (see songOver in player.mjs).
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
 * A song that's loud all the time would keep every bar near the top, so
 * each bar's bottom is cut off too: most of the quietest its band's been
 * lately (its trough), which follows it straight down when it's quieter,
 * and rises with it slowly (over a few seconds) when it's louder. What's
 * left moves with the music. This much of the trough is cut off.
 */
const TROUGH_CUT = 0.85
/** How much of the way to a quieter level the trough goes each time (at once, nearly) */
const TROUGH_FALL = 0.5
/** And to a louder one (slowly: about 2.5 seconds, at 20 times a second) */
const TROUGH_RISE = 0.02
/** The narrowest a bar's range can be (of 255), so a steady sound doesn't twitch at every small change */
const MIN_RANGE = 40
/**
 * Dead silence for this long (ms), while the video's playing out loud, means
 * the copy of its sound has stopped coming (see send), so capture it afresh
 */
const SILENT_FOR = 1500
/** Quieter than this (the sound's RMS, 0 to 1: about -50dB) is as good as silent */
const QUIET = 0.003
/** The song's sounding at under this much of its usual loudness: fading out (or a quiet bit) */
const FADED = 0.25
/** And back over this much: not fading after all (higher, so it doesn't flicker) */
const UNFADED = 0.4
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
/** The quietest each band's been lately (see TROUGH_CUT) */
const troughs = BANDS.map(() => 0)

/**
 * How the song's sounded, for Levels.heard. Kept when the sound's captured
 * afresh (see send): a song that's gone quiet stays quiet.
 * @type {{ itemId: string, at: number, soundedFor: number, loudness: number, level: number, quietFor: number, fadingFor: number } | null}
 */
let heard = null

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
    if (itemId && heard?.itemId !== itemId) heard = null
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
   * The Player: how the song playing has sounded, while it's played (pauses
   * don't count). Null if its sound can't be measured (see the top).
   * @param {string} itemId
   * @returns {{ soundedFor: number, quietFor: number, fadingFor: number } | null}
   * How long it's sounded, all told, how long it's been as good as silent and
   * how long it's been fading out (ms; 0 once it's back)
   */
  heard(itemId) {
    if (heard?.itemId !== itemId || !timer) return null
    const { soundedFor, quietFor, fadingFor } = heard
    return { soundedFor, quietFor, fadingFor }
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
    troughs[band] += (level - troughs[band]) * (level < troughs[band] ? TROUGH_FALL : TROUGH_RISE)
    return barLevel(level, peaks[band], troughs[band])
  })
  channel ??= new BroadcastChannel(CHANNEL)
  channel.postMessage({ itemId: sendingFor, bars })
  measure(audible)
}

/**
 * How loud the song is now, against how loud it usually is (see heard)
 * @param {boolean} audible
 */
function measure(audible) {
  if (!analyser || !sendingFor) return
  const now = Date.now()
  if (heard?.itemId !== sendingFor) heard = { itemId: sendingFor, at: now, soundedFor: 0, loudness: 0, level: 0, quietFor: 0, fadingFor: 0 }
  // (Not counting the time it was paused, or a slow timer in the background)
  const elapsed = Math.min(now - heard.at, 250)
  heard.at = now
  // Turned down to nothing on the Player: that's not the song going quiet
  if (!audible) return

  const samples = new Float32Array(analyser.fftSize)
  analyser.getFloatTimeDomainData(samples)
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const rms = Math.sqrt(sum / samples.length)
  // Smoothed: now (over a few tenths of a second), and usually (over ten seconds or so, while it sounds)
  heard.level += (rms - heard.level) * 0.3
  if (rms >= QUIET) {
    heard.soundedFor += elapsed
    heard.quietFor = 0
    heard.loudness = heard.loudness ? heard.loudness + (rms - heard.loudness) * 0.005 : rms
  } else {
    heard.quietFor += elapsed
  }
  if (heard.level < heard.loudness * FADED) heard.fadingFor += elapsed
  else if (heard.level > heard.loudness * UNFADED) heard.fadingFor = 0
}

/**
 * How high a bar is, 0 to 1: where its band's level is between the bottom
 * (most of its trough, see TROUGH_CUT) and its peak
 * @param {number} level The band's level now (of 255)
 * @param {number} peak The loudest it's been lately
 * @param {number} trough The quietest it's been lately
 * @returns {number}
 */
export function barLevel(level, peak, trough) {
  const bottom = Math.max(0, Math.min(trough * TROUGH_CUT, peak - MIN_RANGE))
  const height = Math.min(1, Math.max(0, (level - bottom) / (peak - bottom)))
  // Squared, so the beat stands out from the rest
  return Math.round(height ** 2 * 100) / 100
}

function stopSending() {
  if (timer) clearInterval(timer)
  timer = null
}
