/**
 * The music under the end of the night's awards show (see night-awards.mjs),
 * made with Web Audio like the fanfare (jingle.mjs) rather than from a sound
 * file: a bright, driving loop in C, the fanfare's key, at 124 beats a
 * minute. Four on the floor, claps, hi-hats, a pumping octave bass and brassy
 * chord stabs, round C G Am F, with a sparkly arpeggio and a drum fill in the
 * second half of each 8 bars. It ducks while the voice reads an award out,
 * and ends on one big chord.
 *
 * It's played a bar or two at a time, a little ahead (see LOOK_AHEAD), so it
 * can go on for as long as the show does.
 */

/** Beats a minute */
const TEMPO = 124
const BEAT = 60 / TEMPO
const BAR = BEAT * 4
/** How far ahead it's scheduled (s): more than a background tab's 1 s timers */
const LOOK_AHEAD = 1.5
/** How often it schedules more (ms) */
const TICK = 200
/** How loud, at full volume: well under the fanfare and the voice */
const LEVEL = 0.22
/** How loud while the voice talks, of LEVEL */
const DUCKED = 0.35

/** MIDI note number to frequency in Hz */
const frequency = note => 440 * 2 ** ((note - 69) / 12)

/** Each bar's chord: its bass note, and the chord as the stabs play it */
const PROGRESSION = [
  { root: 36, chord: [60, 64, 67] }, // C
  { root: 43, chord: [59, 62, 67] }, // G
  { root: 45, chord: [60, 64, 69] }, // Am
  { root: 41, chord: [60, 65, 69] }, // F
]
/** Bars in a phrase: the progression twice, the second time with the arpeggio */
const PHRASE = PROGRESSION.length * 2

/**
 * @typedef {Object} YTKNMusic
 * @property {BaseAudioContext} audio
 * @property {GainNode} level Volume, fades
 * @property {GainNode} duck Under the voice
 * @property {AudioNode[]} nodes The bus, to disconnect at the end
 * @property {AudioNode} echo For the stabs and the arpeggio
 * @property {AudioBuffer} noise For the drums
 * @property {number} next When the next bar starts, on the context's clock
 * @property {number} bar The next bar's number
 * @property {boolean} ending The next bar is the big last chord
 * @property {number} timer
 */

/** @type {AudioContext | null} */
let context = null
/** @type {YTKNMusic | null} */
let playing = null

export const AwardsMusic = {
  /**
   * Starts the music. Quietly does nothing if the browser won't let this tab
   * play sound yet.
   * @param {number=} volume 0 to 1
   * @param {number=} delay Seconds before it starts, e.g. for the fanfare
   */
  play(volume = 1, delay = 0) {
    AwardsMusic.stop()
    context ??= new AudioContext()
    context.resume().catch(() => {})
    const audio = context
    const start = audio.currentTime + 0.05 + delay

    const music = setUp(audio, start, volume)
    playing = music
    const schedule = () => {
      if (playing !== music) return
      while (music.next < audio.currentTime + LOOK_AHEAD) {
        // (fallen behind, e.g. the tab was asleep: carry on from now)
        if (music.next < audio.currentTime) music.next = audio.currentTime + 0.05
        if (music.ending) {
          finale(music, music.next)
          clearInterval(music.timer)
          // Unhook it once the last chord's rung out
          setTimeout(() => music.nodes.forEach(node => node.disconnect()), (music.next - audio.currentTime + 4) * 1000)
          if (playing === music) playing = null
          return
        }
        bar(music, music.next, music.bar)
        music.next += BAR
        music.bar++
      }
    }
    music.timer = setInterval(schedule, TICK)
    schedule()
  },

  /**
   * Quieter while the voice talks
   * @param {boolean} on
   */
  duck(on) {
    if (!playing) return
    const { audio, duck } = playing
    duck.gain.cancelScheduledValues(audio.currentTime)
    duck.gain.setTargetAtTime(on ? DUCKED : 1, audio.currentTime, on ? 0.08 : 0.3)
  },

  /** Ends on the big last chord, at the next bar that's not been played yet */
  end() {
    if (playing) playing.ending = true
  },

  /**
   * Schedules some bars and the last chord on any audio context, e.g. an
   * OfflineAudioContext, to hear it as a file
   * @param {BaseAudioContext} audio
   * @param {number} start When to start, on the context's clock
   * @param {number} bars How many before the last chord
   * @param {number=} volume 0 to 1
   * @returns {number} When it's over, rung out and all
   */
  schedule(audio, start, bars, volume = 1) {
    const music = setUp(audio, start, volume)
    for (let i = 0; i < bars; i++) bar(music, start + i * BAR, i)
    finale(music, start + bars * BAR)
    return start + bars * BAR + 3
  },

  /** Fades it out quickly, e.g. when the show's closed */
  stop() {
    if (!playing) return
    const { audio, level, nodes, timer } = playing
    playing = null
    clearInterval(timer)
    level.gain.cancelScheduledValues(audio.currentTime)
    level.gain.setTargetAtTime(0, audio.currentTime, 0.1)
    setTimeout(() => nodes.forEach(node => node.disconnect()), 600)
  },
}

/**
 * The music's bus: volume (fading in at start), ducking, glue and echo
 * @param {BaseAudioContext} audio
 * @param {number} start
 * @param {number} volume
 * @returns {YTKNMusic}
 */
function setUp(audio, start, volume) {
  const level = audio.createGain()
  level.gain.setValueAtTime(0, start)
  level.gain.linearRampToValueAtTime(LEVEL * volume, start + 0.6)
  const duck = audio.createGain()
  // A little glue, so the loop sounds like one thing
  const glue = audio.createDynamicsCompressor()
  glue.threshold.value = -18
  glue.ratio.value = 4
  duck.connect(glue).connect(level).connect(audio.destination)

  // Slapback echo for the stabs and the arpeggio, like the fanfare's
  const delayNode = audio.createDelay(1)
  const feedback = audio.createGain()
  const wet = audio.createGain()
  delayNode.delayTime.value = BEAT * 0.75
  feedback.gain.value = 0.25
  wet.gain.value = 0.22
  delayNode.connect(feedback).connect(delayNode)
  delayNode.connect(wet).connect(duck)

  /** @type {YTKNMusic} */
  const music = {
    audio,
    level,
    duck,
    nodes: [level, duck, glue, delayNode, feedback, wet],
    echo: delayNode,
    noise: noiseBuffer(audio),
    next: start,
    bar: 0,
    ending: false,
    timer: 0,
  }
  return music
}

/**
 * One bar of the loop
 * @param {YTKNMusic} music
 * @param {number} at When it starts
 * @param {number} number Which bar it is, from 0
 */
function bar(music, at, number) {
  const { audio, duck: out, noise, echo } = music
  const { root, chord } = PROGRESSION[number % PROGRESSION.length]
  const inPhrase = number % PHRASE
  const eighth = BEAT / 2
  const sixteenth = BEAT / 4

  // Drums: four on the floor, claps on 2 and 4, hats on the off beats
  for (let beat = 0; beat < 4; beat++) kick(audio, out, at + beat * BEAT)
  for (const beat of [1, 3]) clap(audio, out, noise, at + beat * BEAT)
  for (let i = 0; i < 16; i++) {
    const offBeat = i % 4 === 2
    hit(audio, out, noise, at + i * sixteenth, {
      length: offBeat ? 0.12 : 0.035, level: offBeat ? 0.32 : 0.12, type: 'highpass', cutoff: 8000,
    })
  }
  // A crash at the top of each phrase
  if (inPhrase === 0) hit(audio, out, noise, at, { length: 1.6, level: 0.35, type: 'highpass', cutoff: 5000 })
  // And a snare fill into the next
  if (inPhrase === PHRASE - 1) {
    for (let i = 12; i < 16; i++) {
      hit(audio, out, noise, at + i * sixteenth, { length: 0.1, level: 0.3 + (i - 12) * 0.12, type: 'bandpass', cutoff: 1800 })
    }
  }

  // Octave bass, pumping eighths
  for (let i = 0; i < 8; i++) {
    synth(audio, out, at + i * eighth, {
      notes: [root + (i % 2) * 12], length: eighth * 0.7, type: 'sawtooth', level: 0.38, cutoff: 700, brass: false,
    })
  }

  // Brass stabs: on 1, the and of 2, and 4
  for (const [i, length] of /** @type {const} */ ([[0, 0.38], [3, 0.14], [6, 0.2]])) {
    synth(audio, out, at + i * eighth, { notes: chord, length, type: 'sawtooth', level: 0.1, cutoff: 1400, brass: true, echo })
  }

  // Sparkle, the second time round the chords
  if (inPhrase >= PROGRESSION.length) {
    const arpeggio = [...chord, chord[0] + 12].map(note => note + 12)
    for (let i = 0; i < 16; i++) {
      synth(audio, out, at + i * sixteenth, {
        notes: [arpeggio[i % arpeggio.length]], length: sixteenth * 0.6, type: 'square', level: 0.05, cutoff: 5000, brass: false, echo,
      })
    }
  }
}

/**
 * The big last chord
 * @param {YTKNMusic} music
 * @param {number} at
 */
function finale({ audio, duck: out, noise, echo }, at) {
  kick(audio, out, at)
  hit(audio, out, noise, at, { length: 2.5, level: 0.45, type: 'highpass', cutoff: 4000 })
  synth(audio, out, at, { notes: [60, 64, 67, 72], length: 1.6, type: 'sawtooth', level: 0.11, cutoff: 1600, brass: true, echo })
  synth(audio, out, at, { notes: [36, 48], length: 1.6, type: 'sawtooth', level: 0.3, cutoff: 500, brass: false })
}

/**
 * @param {BaseAudioContext} audio
 * @param {AudioNode} out
 * @param {number} at
 */
function kick(audio, out, at) {
  const oscillator = audio.createOscillator()
  oscillator.frequency.setValueAtTime(150, at)
  oscillator.frequency.exponentialRampToValueAtTime(45, at + 0.12)
  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.9, at)
  envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.35)
  oscillator.connect(envelope).connect(out)
  oscillator.start(at)
  oscillator.stop(at + 0.4)
}

/**
 * @param {BaseAudioContext} audio
 * @param {AudioNode} out
 * @param {AudioBuffer} noise
 * @param {number} at
 */
function clap(audio, out, noise, at) {
  // A few quick bursts, as hands don't all clap at once
  for (const [offset, level] of [[0, 0.35], [0.012, 0.3], [0.024, 0.45]]) {
    hit(audio, out, noise, at + offset, { length: offset ? 0.16 : 0.02, level, type: 'bandpass', cutoff: 1500 })
  }
}

/**
 * A burst of noise: hats, crashes, claps, snares
 * @param {BaseAudioContext} audio
 * @param {AudioNode} out
 * @param {AudioBuffer} noise
 * @param {number} at
 * @param {{ length: number, level: number, type: BiquadFilterType, cutoff: number }} options
 */
function hit(audio, out, noise, at, { length, level, type, cutoff }) {
  const source = audio.createBufferSource()
  source.buffer = noise
  const filter = audio.createBiquadFilter()
  filter.type = type
  filter.frequency.value = cutoff
  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(level, at)
  envelope.gain.exponentialRampToValueAtTime(0.001, at + length)
  source.connect(filter).connect(envelope).connect(out)
  // (from somewhere in the noise, so no two hits are quite the same)
  source.start(at, Math.random() * Math.max(0, noise.duration - length - 0.1))
  source.stop(at + length + 0.05)
}

/**
 * Some notes together, through one filter: two slightly detuned oscillators
 * each, for a fuller sound. Brass swells its filter open and shut.
 * @param {BaseAudioContext} audio
 * @param {AudioNode} out
 * @param {number} at
 * @param {{ notes: number[], length: number, type: OscillatorType, level: number, cutoff: number, brass: boolean, echo?: AudioNode }} options
 */
function synth(audio, out, at, { notes, length, type, level, cutoff, brass, echo }) {
  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  if (brass) {
    filter.frequency.setValueAtTime(cutoff * 0.4, at)
    filter.frequency.linearRampToValueAtTime(cutoff * 2.5, at + 0.04)
    filter.frequency.setTargetAtTime(cutoff, at + 0.05, 0.12)
  } else {
    filter.frequency.value = cutoff
  }
  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + 0.006)
  envelope.gain.setTargetAtTime(level * 0.7, at + 0.006, 0.1)
  envelope.gain.setTargetAtTime(0, at + length, 0.05)
  filter.connect(envelope).connect(out)
  if (echo) envelope.connect(echo)

  for (const note of notes) {
    for (const detune of [-7, 7]) {
      const oscillator = audio.createOscillator()
      oscillator.type = type
      oscillator.frequency.value = frequency(note)
      oscillator.detune.value = detune
      oscillator.connect(filter)
      oscillator.start(at)
      oscillator.stop(at + length + 0.4)
    }
  }
}

/**
 * Three seconds of white noise, for the drums
 * @param {BaseAudioContext} audio
 * @returns {AudioBuffer}
 */
function noiseBuffer(audio) {
  const buffer = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}
