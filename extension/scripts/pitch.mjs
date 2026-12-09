/**
 * Changes the key of a song without changing its speed, for the Player, and
 * holds its audio back to move the lyrics earlier (see lyrics.mjs).
 *
 * YouTube's <video> element is routed through Web Audio: the SoundTouch
 * AudioWorklet (scripts/vendor/soundtouch-processor.js) for the key, then a
 * delay. This only happens the first time a song needs either: once an
 * element's audio is routed through Web Audio it can't be undone, so songs
 * that need neither never touch it. After that, songs in the original key
 * bypass SoundTouch, and the delay is 0 for songs that don't need it.
 *
 * Browsers only let audio contexts start after the page has been clicked (or
 * on sites the user plays a lot of media on). Until then the video keeps
 * playing normally in the original key and `problem` is 'needs-click'.
 */

const PROCESSOR_URL = chrome.runtime.getURL('scripts/vendor/soundtouch-processor.js')
const PROCESSOR_NAME = 'soundtouch-processor'

/**
 * Semitones either way: a full octave. SoundTouch gets more artificial the
 * further it shifts, so big changes won't sound as clean as small ones.
 */
export const MAX_PITCH = 12

/** The longest the audio can be held back, in seconds (see MAX_LYRICS) */
const MAX_DELAY = 2

/** @type {AudioContext | null} */
let context = null
/** @type {AudioWorkletNode | null} */
let shifter = null
/** @type {DelayNode | null} Between the key change and the speakers */
let delayer = null
/** Seconds the delay is set to (or on its way to) */
let delayTarget = 0
/** @type {MediaElementAudioSourceNode | null} */
let source = null
/** @type {HTMLVideoElement | null} The element `source` is attached to */
let sourceVideo = null
/** @type {Promise<void> | null} */
let starting = null
/** @type {'direct' | 'shifted' | null} How `source` is connected */
let route = null
let listeningForGesture = false

export const Pitch = {
  /** @type {null | 'needs-click' | 'failed'} Why a key change can't be heard right now */
  problem: null,

  /**
   * Call this whenever anything might have changed. It's cheap when nothing has.
   * @param {HTMLVideoElement | null} video
   * @param {number} semitones 0 for the original key
   * @param {number} rate The video's playback rate
   * @param {number=} delay Seconds to hold the audio back, 0 for none
   */
  apply(video, semitones, rate, delay = 0) {
    const pitch = clampPitch(semitones)
    const seconds = Math.max(0, Math.min(MAX_DELAY, Number(delay) || 0))
    if (!video) return

    if (!pitch && !seconds) {
      if (Pitch.problem === 'needs-click') Pitch.problem = null
      if (source && sourceVideo === video) {
        connect('direct', pitch, rate)
        setDelay(0)
      }
      return
    }

    if (Pitch.problem === 'failed') return
    if (listeningForGesture) {
      Pitch.problem = 'needs-click'
      return
    }
    if (!source || sourceVideo !== video) {
      start(video)
      return
    }
    connect(pitch ? 'shifted' : 'direct', pitch, rate)
    setDelay(seconds)
  },
}

/**
 * @param {number} semitones
 * @returns {number} A whole number of semitones within ±MAX_PITCH
 */
export function clampPitch(semitones) {
  const pitch = Math.round(Number(semitones) || 0)
  return Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch))
}

/**
 * Sets up Web Audio and routes the video through it, if the browser lets the
 * audio context run. Otherwise waits for a click.
 * @param {HTMLVideoElement} video
 */
function start(video) {
  if (starting) return
  starting = (async () => {
    if (!context) {
      context = new AudioContext()
      await loadProcessor(context)
      shifter = new AudioWorkletNode(context, PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      })
      delayer = context.createDelay(MAX_DELAY)
      delayer.connect(context.destination)
      shifter.connect(delayer)
    }

    // Don't take over the video's audio until it can actually be heard
    if (!(await isRunning(context))) {
      Pitch.problem = 'needs-click'
      resumeOnGesture()
      return
    }

    // YouTube reuses one element for every video, but just in case it's replaced
    source?.disconnect()
    source = context.createMediaElementSource(video)
    sourceVideo = video
    route = null
    Pitch.problem = null
  })()
    .catch(error => {
      console.log('YTKN Key change and lyrics sync unavailable', error)
      Pitch.problem = 'failed'
    })
    .finally(() => {
      starting = null
    })
}

/**
 * @param {'direct' | 'shifted'} newRoute
 * @param {number} pitch
 * @param {number} rate
 */
function connect(newRoute, pitch, rate) {
  if (!source || !shifter || !sourceVideo) return

  if (newRoute === 'shifted') {
    // SoundTouch corrects the pitch change from the speed too, in the same
    // pass, rather than processing audio the browser has already stretched
    sourceVideo.preservesPitch = false
    setParam('pitchSemitones', pitch)
    setParam('playbackRate', rate || 1)
  } else {
    sourceVideo.preservesPitch = true
  }

  if (route === newRoute) return
  route = newRoute
  source.disconnect()
  source.connect(newRoute === 'shifted' ? shifter : delayer)
}

/**
 * Glides to the new delay rather than jumping, which would click
 * @param {number} seconds
 */
function setDelay(seconds) {
  if (!delayer || delayTarget === seconds) return
  delayTarget = seconds
  delayer.delayTime.cancelScheduledValues(context.currentTime)
  delayer.delayTime.setTargetAtTime(seconds, context.currentTime, 0.05)
}

/**
 * @param {string} name
 * @param {number} value
 */
function setParam(name, value) {
  const param = shifter.parameters.get(name)
  if (param && param.value !== value) param.value = value
}

/**
 * @param {AudioContext} audioContext
 */
async function loadProcessor(audioContext) {
  try {
    await audioContext.audioWorklet.addModule(PROCESSOR_URL)
  } catch (error) {
    // In case the page's content security policy blocks the extension URL
    console.log('YTKN Loading the key change processor from a blob instead', error)
    const code = await (await fetch(PROCESSOR_URL)).text()
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    try {
      await audioContext.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/**
 * Tries to start the audio context. resume() doesn't fail when the browser
 * blocks it, it just never finishes, so this gives up after a moment.
 * @param {AudioContext} audioContext
 * @returns {Promise<boolean>}
 */
function isRunning(audioContext) {
  if (audioContext.state === 'running') return Promise.resolve(true)
  audioContext.resume().catch(() => {})
  return new Promise(resolve => {
    const done = () => resolve(audioContext.state === 'running')
    audioContext.addEventListener('statechange', done, { once: true })
    setTimeout(done, 1000)
  })
}

/** Start the audio context on the next click or key press in this tab */
function resumeOnGesture() {
  if (listeningForGesture) return
  listeningForGesture = true
  const types = ['pointerdown', 'keydown']
  const resume = async () => {
    await context?.resume().catch(() => {})
    if (context?.state !== 'running') return
    types.forEach(type => document.removeEventListener(type, resume, true))
    listeningForGesture = false
    // The next Pitch.apply() routes the video through it
    if (Pitch.problem === 'needs-click') Pitch.problem = null
  }
  types.forEach(type => document.addEventListener(type, resume, true))
}
