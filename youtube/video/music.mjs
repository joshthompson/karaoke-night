/**
 * The video's soundtrack: a synthwave disco tune in the extension's own
 * style (see awards-music.mjs and jingle.mjs), made with Web Audio and
 * rendered offline in the page, so it's the same every time and nobody
 * else's music.
 *
 * It follows the timeline (timeline.mjs): the chords, the scenes, the
 * karaoke chorus the lyrics light up with, the title card's fanfare (the
 * extension's own), and the cursor's clicks and typing.
 *
 * Arrangement, by scene:
 * - intro: pads and a rising arpeggio, then the kick and bass come in
 * - twoScreens, search: the full groove; the TV's hook on a plucked synth
 * - titleCard: the drums drop out for the fanfare, then a countdown, 3 2 1
 * - karaoke: the chorus, with the lead singing the tune
 * - features: the groove, moving up a key as the cursor presses Key +, and
 *   a brass stab for each card theme
 * - outro: the last line again, and a big last chord
 */
import { Jingle } from '../extension/scripts/jingle.mjs'
import { BAR, BEAT, LENGTH, SCENES, CHORUS, HOOK, SEND_OFF, SEARCH, CLICKS, KEY_CHANGES, at, chordAt, keyAt } from './timeline.mjs'

export const SAMPLE_RATE = 48000

/** MIDI note number to frequency in Hz */
const frequency = note => 440 * 2 ** ((note - 69) / 12)

/** The same "random" every time */
function randomFrom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Which scene a bar's in */
const sceneOf = bar => Object.entries(SCENES).find(([, [from, to]]) => bar >= from && bar < to)?.[0]

/**
 * Renders the whole soundtrack
 * @returns {Promise<AudioBuffer>}
 */
export async function renderSoundtrack() {
  // (A little longer than the video, for the last chord's tail; trimmed later)
  const audio = new OfflineAudioContext(2, Math.ceil((LENGTH + 1) * SAMPLE_RATE), SAMPLE_RATE)
  const mix = mixer(audio)
  score(audio, mix)
  return audio.startRendering()
}

/**
 * The mixing desk: buses, echo, reverb, the pump from the kick, and the
 * master's glue and limiter
 * @param {BaseAudioContext} audio
 */
function mixer(audio) {
  const random = randomFrom(7)

  const master = audio.createGain()
  master.gain.value = 0.45
  // Nothing below the speakers' bottom end
  const lowCut = audio.createBiquadFilter()
  lowCut.type = 'highpass'
  lowCut.frequency.value = 32
  const glue = audio.createDynamicsCompressor()
  glue.threshold.value = -16
  glue.ratio.value = 3
  glue.attack.value = 0.01
  glue.release.value = 0.2
  const limiter = audio.createDynamicsCompressor()
  limiter.threshold.value = -4
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = 0.002
  limiter.release.value = 0.08
  master.connect(lowCut).connect(glue).connect(limiter).connect(audio.destination)

  // Drums straight in; the pads, bass and arpeggio pump with the kick
  const drums = audio.createGain()
  drums.connect(master)
  const pump = audio.createGain()
  pump.connect(master)
  const lead = audio.createGain()
  lead.connect(master)

  // Reverb: a few seconds of fading stereo noise
  const reverb = audio.createConvolver()
  const length = Math.floor(audio.sampleRate * 2.6)
  const impulse = audio.createBuffer(2, length, audio.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    let smooth = 0
    for (let i = 0; i < length; i++) {
      // (Smoothed, so its tail is darker than its start)
      const darkness = Math.min(0.85, i / length * 1.4)
      smooth = smooth * darkness + (random() * 2 - 1) * (1 - darkness)
      data[i] = smooth * (1 - i / length) ** 3.2
    }
  }
  reverb.buffer = impulse
  const reverbOut = audio.createGain()
  reverbOut.gain.value = 0.5
  reverb.connect(reverbOut).connect(master)

  // Echo, ping-ponging left and right, a dotted eighth apart
  const echo = audio.createGain()
  const left = audio.createDelay(2)
  const right = audio.createDelay(2)
  left.delayTime.value = right.delayTime.value = BEAT * 0.75
  const feedback = audio.createGain()
  feedback.gain.value = 0.38
  const panLeft = audio.createStereoPanner()
  const panRight = audio.createStereoPanner()
  panLeft.pan.value = -0.8
  panRight.pan.value = 0.8
  const echoTone = audio.createBiquadFilter()
  echoTone.type = 'lowpass'
  echoTone.frequency.value = 3500
  echo.connect(echoTone).connect(left)
  left.connect(right).connect(feedback).connect(left)
  const echoOut = audio.createGain()
  echoOut.gain.value = 0.35
  left.connect(panLeft).connect(echoOut)
  right.connect(panRight).connect(echoOut)
  echoOut.connect(master)

  // Noise for the drums
  const noise = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1

  return { master, drums, pump, lead, reverb, echo, noise, random, kicks: /** @type {number[]} */ ([]) }
}

/**
 * Everything that plays, when
 * @param {BaseAudioContext} audio
 * @param {ReturnType<typeof mixer>} mix
 */
function score(audio, mix) {
  const play = instruments(audio, mix)
  const bars = Math.ceil(LENGTH / BAR)

  for (let bar = 0; bar < bars; bar++) {
    const start = at(bar)
    const scene = sceneOf(bar)
    const { root, chord } = chordAt(bar)
    const inScene = bar - SCENES[scene][0]
    const lastOfScene = bar === SCENES[scene][1] - 1
    const sixteenth = BEAT / 4
    const eighth = BEAT / 2

    if (scene === 'intro') {
      // Pads from the start, the filter opening up; the arpeggio creeping in
      play.pad(start, chord, BAR, { cutoff: 500 + inScene * 500, level: 0.6 + inScene * 0.15 })
      arpeggio(play, start, chord, { level: 0.25 + inScene * 0.2, cutoff: 900 + inScene * 900 })
      if (inScene >= 2) {
        for (let beat = 0; beat < 4; beat++) play.kick(at(bar, beat))
        for (let i = 0; i < 8; i++) play.bass(start + i * eighth, root, eighth * 0.8, { cutoff: 500 })
        for (let beat = 0; beat < 4; beat++) play.hat(at(bar, beat + 0.5), { open: true, level: 0.2 })
      }
      if (inScene === 1) play.riser(at(1), at(2), 0.25)
      if (inScene === 3) {
        play.riser(start, at(4), 0.4)
        for (let i = 12; i < 16; i++) play.snare(start + i * sixteenth, 0.25 + (i - 12) * 0.12)
      }
      continue
    }

    if (scene === 'titleCard') {
      if (inScene === 0) {
        // The extension's own fanfare, over a held chord
        Jingle.schedule(audio, start, 1.5)
        play.crash(start, 0.6)
        play.pad(start, chord, BAR, { cutoff: 1400, level: 0.8 })
        play.bass(start, root, BAR * 0.9, { cutoff: 400, level: 0.8 })
        play.riser(at(bar, 2), at(18), 0.55)
      } else {
        play.pad(start, chord, BAR * 0.9, { cutoff: 1800, level: 0.9 })
        // 3, 2, 1...
        for (const beat of [1, 2, 3]) {
          play.tom(at(bar, beat), 1 + (beat - 1) * 0.25)
          play.stab(at(bar, beat), chord.map(note => note + 12), BEAT * 0.4, 0.5)
        }
        for (let i = 0; i < 6; i++) play.snare(at(bar, 1) + i * sixteenth * 2, 0.15 + i * 0.05)
      }
      continue
    }

    // The groove
    const chorus = scene === 'karaoke'
    const ending = scene === 'outro' && inScene >= 2
    if (ending) {
      if (inScene === 2) {
        play.kick(start, 1.2)
        play.crash(start, 0.9)
        play.stab(start, [...chord, chord[0] + 12].map(note => note + 12), BAR * 1.2, 0.9)
        play.pad(start, [...chord, chord[0] + 12], BAR * 1.6, { cutoff: 2400, level: 1 })
        play.bass(start, root, BAR * 1.5, { cutoff: 600, level: 1 })
        play.lead(start, 84, BAR * 1.4, null)
      }
      continue
    }

    for (let beat = 0; beat < 4; beat++) play.kick(at(bar, beat))
    for (const beat of [1, 3]) play.clap(at(bar, beat), chorus ? 0.9 : 0.75)
    for (let i = 0; i < 16; i++) {
      const offBeat = i % 4 === 2
      if (offBeat) play.hat(start + i * sixteenth, { open: true, level: 0.32 })
      else if (chorus || scene !== 'twoScreens' || i % 2 === 1) play.hat(start + i * sixteenth, { open: false, level: i % 2 ? 0.16 : 0.1 })
    }
    if (inScene === 0 || (chorus && inScene % 2 === 0)) play.crash(start, chorus ? 0.5 : 0.4)

    // Disco octave bass
    for (let i = 0; i < 8; i++) {
      const up = i % 2 === 1
      play.bass(start + i * eighth, root + (up ? 12 : 0), eighth * (up ? 0.55 : 0.85), { cutoff: chorus ? 900 : 700 })
    }
    play.pad(start, chord, BAR, { cutoff: chorus ? 2600 : 1700, level: chorus ? 0.8 : 0.65 })
    arpeggio(play, start, chord, { level: chorus ? 0.45 : 0.55, cutoff: 3200 })

    // Brass stabs: on the off beats in the search, and a stab for each card theme
    if (scene === 'search' && inScene % 2 === 1) {
      for (const [i, length] of [[3, 0.12], [6, 0.18]]) play.stab(start + i * eighth, chord.map(note => note + 12), length, 0.35)
    }
    if (scene === 'features' && inScene >= 4) {
      for (let beat = 0; beat < 4; beat++) play.stab(at(bar, beat), chord.map(note => note + 12), 0.14, 0.45)
    }

    // A fill into the next scene
    if (lastOfScene && scene !== 'outro') {
      for (let i = 12; i < 16; i++) play.snare(start + i * sixteenth, 0.3 + (i - 12) * 0.12)
    }
  }

  // The tunes: the TV's hook, the chorus, and the send-off
  for (const syllable of HOOK) play.pluck(syllable.start, syllable.note + 12, syllable.end - syllable.start)
  let previous = null
  for (const syllable of [...CHORUS, ...SEND_OFF]) {
    // (Gliding from the note before, if it's straight after)
    const glide = previous && syllable.start - previous.end < 0.01 ? previous.note : null
    play.lead(syllable.start, syllable.note, syllable.end - syllable.start, glide)
    previous = syllable
  }
  // A sparkle on top of the chorus's last line
  for (const syllable of CHORUS.filter(s => s.line === 3)) play.pluck(syllable.start, syllable.note + 24, 0.12, 0.25)

  // The cursor's clicks and typing
  for (const time of CLICKS) play.click(time)
  for (let i = 0; i < 5; i++) play.tick(SEARCH.typeFrom + i * SEARCH.typeEvery)
  // And a whoosh up as the key changes
  for (const change of KEY_CHANGES.slice(0, 2)) play.whoosh(change.at)

  // The pads, bass and arpeggio duck under each kick
  const pump = mix.pump.gain
  pump.setValueAtTime(1, 0)
  for (const time of mix.kicks.sort((a, b) => a - b)) {
    pump.setValueAtTime(1, time)
    pump.linearRampToValueAtTime(0.45, time + 0.012)
    pump.setTargetAtTime(1, time + 0.03, 0.09)
  }
}

/**
 * Sixteenths up and down the chord, two octaves up
 * @param {ReturnType<typeof instruments>} play
 */
function arpeggio(play, start, chord, { level, cutoff }) {
  const notes = [chord[0], chord[1], chord[2], chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[0] + 12, chord[2]]
  for (let i = 0; i < 16; i++) play.arp(start + i * BEAT / 4, notes[i % notes.length] + 12, BEAT / 4 * 0.7, { level, cutoff })
}

/**
 * The instruments
 * @param {BaseAudioContext} audio
 * @param {ReturnType<typeof mixer>} mix
 */
function instruments(audio, mix) {
  const { drums, pump, lead: leadBus, reverb, echo, noise, random, kicks } = mix

  /** A gain node going to some places, at some levels */
  const sendTo = (node, sends) => {
    for (const [destination, level] of sends) {
      const gain = audio.createGain()
      gain.gain.value = level
      node.connect(gain).connect(destination)
    }
  }

  /** A burst of filtered noise */
  const noiseHit = (at, { length, level, type, cutoff, q = 1, pan = 0, sends = [] }) => {
    const source = audio.createBufferSource()
    source.buffer = noise
    const filter = audio.createBiquadFilter()
    filter.type = type
    filter.frequency.value = cutoff
    filter.Q.value = q
    const envelope = audio.createGain()
    envelope.gain.setValueAtTime(level, at)
    envelope.gain.exponentialRampToValueAtTime(0.001, at + length)
    const panner = audio.createStereoPanner()
    panner.pan.value = pan
    source.connect(filter).connect(envelope).connect(panner).connect(drums)
    sendTo(envelope, sends)
    source.start(at, random() * (noise.duration - length - 0.1))
    source.stop(at + length + 0.05)
  }

  /**
   * Oscillators through a filter and an envelope
   * @param {{ notes: number[], at: number, length: number, waves: [OscillatorType, number, number][],
   *   level: number, attack?: number, release?: number, cutoff: number, q?: number, filterEnvelope?: [number, number],
   *   out: AudioNode, sends?: [AudioNode, number][], pan?: number, glide?: number | null, vibrato?: number }} options
   *   waves: [type, detune in cents, level]; filterEnvelope: [peak cutoff, seconds to fall back]
   */
  const voice = ({ notes, at, length, waves, level, attack = 0.005, release = 0.08, cutoff, q = 0.8, filterEnvelope, out, sends = [], pan = 0, glide = null, vibrato = 0 }) => {
    const shift = keyAt(at)
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = q
    if (filterEnvelope) {
      filter.frequency.setValueAtTime(filterEnvelope[0], at)
      filter.frequency.exponentialRampToValueAtTime(cutoff, at + filterEnvelope[1])
    } else {
      filter.frequency.value = cutoff
    }
    const envelope = audio.createGain()
    envelope.gain.setValueAtTime(0, at)
    envelope.gain.linearRampToValueAtTime(level, at + attack)
    envelope.gain.setValueAtTime(level, at + Math.max(attack, length))
    envelope.gain.setTargetAtTime(0, at + Math.max(attack, length), release / 3)
    const panner = audio.createStereoPanner()
    panner.pan.value = pan
    filter.connect(envelope).connect(panner).connect(out)
    sendTo(panner, sends)
    const stop = at + length + release * 3 + 0.05
    let wobble = null
    if (vibrato) {
      wobble = audio.createOscillator()
      wobble.frequency.value = 5.5
      const depth = audio.createGain()
      depth.gain.setValueAtTime(0, at)
      depth.gain.setValueAtTime(0, at + Math.min(0.18, length * 0.5))
      depth.gain.linearRampToValueAtTime(vibrato, at + Math.max(0.2, length * 0.8))
      wobble.connect(depth)
      wobble.start(at)
      wobble.stop(stop)
      wobble = depth
    }
    for (const note of notes) {
      for (const [type, detune, waveLevel] of waves) {
        const oscillator = audio.createOscillator()
        oscillator.type = type
        if (glide != null) {
          oscillator.frequency.setValueAtTime(frequency(glide + shift), at)
          oscillator.frequency.exponentialRampToValueAtTime(frequency(note + shift), at + 0.045)
        } else {
          oscillator.frequency.value = frequency(note + shift)
        }
        oscillator.detune.value = detune
        wobble?.connect(oscillator.detune)
        const gain = audio.createGain()
        gain.gain.value = waveLevel
        oscillator.connect(gain).connect(filter)
        oscillator.start(at)
        oscillator.stop(stop)
      }
    }
  }

  return {
    kick(at, level = 1) {
      kicks.push(at)
      const oscillator = audio.createOscillator()
      oscillator.frequency.setValueAtTime(160, at)
      oscillator.frequency.exponentialRampToValueAtTime(48, at + 0.09)
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(0.95 * level, at)
      envelope.gain.setValueAtTime(0.95 * level, at + 0.04)
      envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.42)
      oscillator.connect(envelope).connect(drums)
      oscillator.start(at)
      oscillator.stop(at + 0.45)
      // The click of the beater
      noiseHit(at, { length: 0.012, level: 0.25 * level, type: 'highpass', cutoff: 3000 })
    },
    clap(at, level = 1) {
      for (const [offset, part] of [[0, 0.5], [0.011, 0.45], [0.022, 0.6]]) {
        noiseHit(at + offset, { length: offset ? 0.18 : 0.02, level: part * level, type: 'bandpass', cutoff: 1400, q: 1.2, sends: [[reverb, 0.35]] })
      }
    },
    snare(at, level = 1) {
      noiseHit(at, { length: 0.14, level: 0.55 * level, type: 'bandpass', cutoff: 1900, q: 0.8, sends: [[reverb, 0.25]] })
      const tone = audio.createOscillator()
      tone.type = 'triangle'
      tone.frequency.setValueAtTime(230, at)
      tone.frequency.exponentialRampToValueAtTime(170, at + 0.08)
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(0.4 * level, at)
      envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.1)
      tone.connect(envelope).connect(drums)
      tone.start(at)
      tone.stop(at + 0.12)
    },
    hat(at, { open, level }) {
      noiseHit(at, { length: open ? 0.14 : 0.035, level, type: 'highpass', cutoff: open ? 7500 : 9000, pan: open ? 0.25 : -0.25 })
    },
    crash(at, level = 0.5) {
      noiseHit(at, { length: 2.2, level, type: 'highpass', cutoff: 5500, sends: [[reverb, 0.3]] })
      noiseHit(at, { length: 1.4, level: level * 0.5, type: 'bandpass', cutoff: 3200, q: 3, pan: 0.3 })
    },
    tom(at, pitch = 1) {
      const oscillator = audio.createOscillator()
      oscillator.frequency.setValueAtTime(190 * pitch, at)
      oscillator.frequency.exponentialRampToValueAtTime(85 * pitch, at + 0.3)
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(0.9, at)
      envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.45)
      oscillator.connect(envelope).connect(drums)
      sendTo(envelope, [[reverb, 0.3]])
      oscillator.start(at)
      oscillator.stop(at + 0.5)
      noiseHit(at, { length: 0.06, level: 0.3, type: 'bandpass', cutoff: 2500 })
    },
    /** Noise sweeping up, louder and brighter, into the next scene */
    riser(from, to, level) {
      const source = audio.createBufferSource()
      source.buffer = noise
      source.loop = true
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = 2
      filter.frequency.setValueAtTime(400, from)
      filter.frequency.exponentialRampToValueAtTime(7000, to)
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(0.0001, from)
      envelope.gain.exponentialRampToValueAtTime(level, to - 0.02)
      envelope.gain.linearRampToValueAtTime(0, to)
      source.connect(filter).connect(envelope).connect(drums)
      sendTo(envelope, [[reverb, 0.4]])
      source.start(from)
      source.stop(to + 0.05)
    },
    bass(at, note, length, { cutoff, level = 1 }) {
      voice({
        notes: [note - 12], at, length, level: 0.55 * level, attack: 0.004, release: 0.05, cutoff, q: 4,
        filterEnvelope: [cutoff * 3, 0.12], waves: [['sawtooth', 0, 0.7], ['square', -5, 0.35]], out: pump,
      })
      // Sub, under the low notes
      if (note < 50) voice({ notes: [note - 12], at, length, level: 0.5 * level, attack: 0.004, release: 0.05, cutoff: 200, waves: [['sine', 0, 1]], out: pump })
    },
    /** A wide, soft chord: detuned saws, spread left and right */
    pad(at, chord, length, { cutoff, level }) {
      ;[[-14, -0.6], [0, 0], [14, 0.6]].forEach(([detune, pan]) => {
        voice({
          notes: chord, at, length, level: 0.06 * level, attack: 0.12, release: 0.5, cutoff, q: 0.5,
          waves: [['sawtooth', detune, 1]], out: pump, pan, sends: [[reverb, 0.35]],
        })
      })
    },
    arp(at, note, length, { level, cutoff }) {
      voice({
        notes: [note], at, length, level: 0.07 * level, attack: 0.002, release: 0.04, cutoff, filterEnvelope: [cutoff * 2, 0.05],
        waves: [['square', 0, 1]], out: pump, pan: 0.15, sends: [[echo, 0.5]],
      })
    },
    /** A bright plucked synth, for the hook */
    pluck(at, note, length, level = 1) {
      voice({
        notes: [note], at, length: Math.min(length, 0.35), level: 0.16 * level, attack: 0.003, release: 0.15, cutoff: 1200,
        filterEnvelope: [6000, 0.15], waves: [['sawtooth', -6, 0.6], ['square', 6, 0.5]], out: leadBus,
        sends: [[echo, 0.45], [reverb, 0.25]],
      })
    },
    /** The singing lead: two saws and a square, gliding and wobbling like a voice */
    lead(at, note, length, glide) {
      voice({
        notes: [note], at, length: length * 0.95, level: 0.17, attack: 0.015, release: 0.12, cutoff: 3200, q: 1.2,
        filterEnvelope: [5000, 0.2], waves: [['sawtooth', -8, 0.5], ['sawtooth', 8, 0.5], ['square', 0, 0.3]],
        out: leadBus, sends: [[echo, 0.3], [reverb, 0.35]], glide, vibrato: 18,
      })
    },
    /** A short brassy chord */
    stab(at, chord, length, level = 1) {
      voice({
        notes: chord, at, length, level: 0.07 * level, attack: 0.006, release: 0.1, cutoff: 1500, filterEnvelope: [4500, 0.08],
        waves: [['sawtooth', -7, 1], ['sawtooth', 7, 1]], out: leadBus, sends: [[echo, 0.25], [reverb, 0.2]],
      })
    },
    /** The cursor's click: a soft, high blip */
    click(at) {
      voice({ notes: [96], at, length: 0.02, level: 0.12, attack: 0.001, release: 0.03, cutoff: 6000, waves: [['sine', 0, 1]], out: leadBus })
      noiseHit(at, { length: 0.015, level: 0.15, type: 'highpass', cutoff: 4000 })
    },
    /** A key pressed */
    tick(at) {
      noiseHit(at, { length: 0.02, level: 0.18, type: 'bandpass', cutoff: 3500, q: 2 })
    },
    /** A sweep up */
    whoosh(at) {
      const source = audio.createBufferSource()
      source.buffer = noise
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = 4
      filter.frequency.setValueAtTime(600, at)
      filter.frequency.exponentialRampToValueAtTime(5000, at + 0.35)
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(0.0001, at)
      envelope.gain.exponentialRampToValueAtTime(0.3, at + 0.2)
      envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.4)
      source.connect(filter).connect(envelope).connect(drums)
      source.start(at)
      source.stop(at + 0.45)
    },
  }
}

/**
 * A WAV file of the soundtrack, trimmed to the video's length
 * @param {AudioBuffer} buffer
 * @returns {ArrayBuffer}
 */
export function wav(buffer) {
  const frames = Math.min(buffer.length, Math.round(LENGTH * buffer.sampleRate))
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)]
  const file = new ArrayBuffer(44 + frames * 4)
  const view = new DataView(file)
  const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + frames * 4, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, frames * 4, true)
  for (let i = 0; i < frames; i++) {
    for (let channel = 0; channel < 2; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel][i]))
      view.setInt16(44 + (i * 2 + channel) * 2, sample * 0x7fff, true)
    }
  }
  return file
}
