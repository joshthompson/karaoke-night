/**
 * The little fanfare that plays with the intro title card, made with Web
 * Audio rather than from a sound file: a quick run up to a big major chord,
 * with a bass note, some sparkle on top and a slapback echo. About 2 seconds.
 */

/** @type {AudioContext | null} */
let context = null
/** @type {AudioNode[] | null} The nodes of the jingle playing, if one is */
let playing = null

/** MIDI note number to frequency in Hz */
const frequency = note => 440 * 2 ** ((note - 69) / 12)

/**
 * One note, with a quick attack and a smooth fade out
 * @param {BaseAudioContext} audio
 * @param {AudioNode} destination
 * @param {{ note: number, at: number, length: number, type: OscillatorType, level: number, detune?: number, vibrato?: boolean }} options
 */
function tone(audio, destination, { note, at, length, type, level, detune = 0, vibrato = false }) {
  const oscillator = audio.createOscillator()
  oscillator.type = type
  oscillator.frequency.value = frequency(note)
  oscillator.detune.value = detune

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + 0.012)
  envelope.gain.setTargetAtTime(level * 0.6, at + 0.012, 0.08)
  envelope.gain.setTargetAtTime(0, at + length, 0.12)

  if (vibrato) {
    const wobble = audio.createOscillator()
    const depth = audio.createGain()
    wobble.frequency.value = 5.5
    depth.gain.setValueAtTime(0, at)
    depth.gain.linearRampToValueAtTime(12, at + length * 0.7)
    wobble.connect(depth).connect(oscillator.detune)
    wobble.start(at)
    wobble.stop(at + length + 0.8)
  }

  oscillator.connect(envelope).connect(destination)
  oscillator.start(at)
  oscillator.stop(at + length + 0.8)
}

export const Jingle = {
  /** How long it lasts, echo included, in seconds */
  LENGTH: 2.4,

  /**
   * Schedules the jingle on any audio context (an OfflineAudioContext too,
   * to render it to a file)
   * @param {BaseAudioContext} audio
   * @param {number} start When to start, on the context's clock
   * @param {number=} volume 0 to 1
   * @returns {AudioNode[]} The nodes left connected, to disconnect afterwards
   */
  schedule(audio, start, volume = 1) {
    const out = audio.createGain()
    out.gain.value = 0.27 * volume
    out.connect(audio.destination)

    // Slapback echo, like a karaoke machine's
    const delay = audio.createDelay(1)
    const feedback = audio.createGain()
    const wet = audio.createGain()
    delay.delayTime.value = 0.16
    feedback.gain.value = 0.3
    wet.gain.value = 0.3
    out.connect(delay)
    delay.connect(feedback).connect(delay)
    delay.connect(wet).connect(audio.destination)

    // Da-da-da...
    const run = [67, 72, 76, 79] // G4 C5 E5 G5
    run.forEach((note, i) => {
      tone(audio, out, { note, at: start + i * 0.085, length: 0.07, type: 'square', level: 0.35 })
    })

    // ...DAAA!
    const hit = start + run.length * 0.085 + 0.03
    for (const note of [72, 76, 79, 84]) { // C major, up to C6
      tone(audio, out, { note, at: hit, length: 1.1, type: 'sawtooth', level: 0.18, detune: -6, vibrato: true })
      tone(audio, out, { note, at: hit, length: 1.1, type: 'square', level: 0.12, detune: 6, vibrato: true })
    }
    tone(audio, out, { note: 48, at: hit, length: 1.1, type: 'triangle', level: 0.9 }) // C3
    tone(audio, out, { note: 36, at: hit, length: 0.35, type: 'sine', level: 0.9 }) // C2 thump

    // Sparkles
    ;[96, 100, 103, 108, 103, 108].forEach((note, i) => {
      tone(audio, out, { note, at: hit + 0.12 + i * 0.07, length: 0.05, type: 'sine', level: 0.25 })
    })

    return [out, delay, feedback, wet]
  },

  /**
   * Plays it now. Quietly does nothing if the browser won't let this tab
   * play sound yet.
   * @param {number=} volume 0 to 1
   */
  play(volume = 1) {
    context ??= new AudioContext()
    context.resume().catch(() => {})
    const audio = context
    const nodes = Jingle.schedule(audio, audio.currentTime + 0.05, volume)
    playing = nodes
    // The echo feeds back on itself, so unhook it once it's quiet: by the
    // jingle's own clock, which stands still while it's paused
    const quietAt = audio.currentTime + Jingle.LENGTH + 1
    const unhook = () => {
      if (playing === nodes && audio.currentTime < quietAt) return setTimeout(unhook, 1000)
      nodes.forEach(node => node.disconnect())
      if (playing === nodes) playing = null
    }
    setTimeout(unhook, (Jingle.LENGTH + 1) * 1000)
  },

  /** Holds it where it is, e.g. when the intro's paused (see resume) */
  pause() {
    context?.suspend().catch(() => {})
  },

  /** Carries on from where it was paused */
  resume() {
    context?.resume().catch(() => {})
  },

  /** Cuts it off part way, e.g. when the intro's skipped (paused or not) */
  stop() {
    playing?.forEach(node => node.disconnect())
    playing = null
    context?.resume().catch(() => {})
  },
}
