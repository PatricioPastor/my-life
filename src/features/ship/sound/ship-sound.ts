import { soundOn, subscribeSoundOn } from "../remembered"
import type { Timbre } from "../ships/catalog"

/** Everything the ship says goes through this level, then a limiter, then the quiet the page hears. */
export const MAX_LEVEL = 0.16
/** Browsers make up for what a limiter takes, about four times here: this brings it back down, and is the real volume. */
export const OUTPUT = 0.26
export const FADE_S = 0.3
/** How long a chosen ship's two notes keep the context open when nobody is flying. */
const CHIME_S = 1.4

/** The ship's own, those of a rock (it cracks, opens and is drawn in) and those of a disc portal (it opens and closes). */
export type ShipNoise = "brake" | "bump" | "enter" | "leave" | "shot" | "crack" | "glass" | "inward" | "tear" | "seal"
/** The notes of what a shot can ring, as ratios of the first: whichever two are heard together go together. */
const NOTES = [1, 1.125, 1.25, 1.5, 1.6667, 2] as const
const FIRST_NOTE = 440
/** Two notes never start nearer than this. */
const NOTE_GAP_S = 0.09

export interface ShipSound {
  /** The visitor took the controls. Call it from their gesture: browsers allow sound from there only. */
  start(timbre: Timbre): void
  /** How the flight is going, each from 0 to 1: engines, speed, how near a star is, and how much of a drift and of the boost. */
  update(flight: { thrust: number; speed: number; near: number; drift?: number; boost?: number }): void
  play(noise: ShipNoise, strength?: number): void
  /** Something of the sky rang: `note` says which one it is, and always sounds the same. */
  ring(note: number): void
  /** Two notes in the voice of a ship just chosen (also a gesture). */
  choose(timbre: Timbre): void
  /** Silent while an entry's audio plays. */
  hush(on: boolean): void
  /** The controls were given back: fades out and releases everything. */
  stop(): void
  dispose(): void
}

export interface ShipSoundOptions {
  create?: () => AudioContext
  /** The visitor's switch, and how to hear it change. */
  enabled?: () => boolean
  subscribe?: (heard: () => void) => () => void
}

/** The engine: two voices and some air, through one filter that opens with the thrust. */
interface Voice {
  timbre: Timbre
  low: OscillatorNode
  high: OscillatorNode
  star: OscillatorNode
  tone: BiquadFilterNode
  engine: GainNode
  air: GainNode
  hum: GainNode
  /** The hiss of a drift, and the roar under a boost. */
  slide: GainNode
  roar: GainNode
  sources: AudioScheduledSourceNode[]
  nodes: AudioNode[]
}

interface Session {
  context: AudioContext
  master: GainNode
  limiter: DynamicsCompressorNode
  output: GainNode
  noise: AudioBuffer
  voice: Voice | null
}

export function createShipSound({
  create = () => new AudioContext({ latencyHint: "interactive" }), enabled = soundOn, subscribe = subscribeSoundOn,
}: ShipSoundOptions = {}): ShipSound {
  let session: Session | null = null
  let flying: Timbre | null = null
  let chiming = false
  let hushed = false
  let disposed = false
  let rangAt = -Infinity
  let ending: ReturnType<typeof setTimeout> | undefined
  let chimeEnd: ReturnType<typeof setTimeout> | undefined

  function open(): Session | null {
    if (session) return session
    try {
      const context = create()
      const master = context.createGain()
      master.gain.setValueAtTime(0, context.currentTime)
      const limiter = context.createDynamicsCompressor()
      limiter.threshold.value = -20
      limiter.knee.value = 6
      limiter.ratio.value = 20
      limiter.attack.value = 0.003
      limiter.release.value = 0.2
      const output = context.createGain()
      output.gain.value = OUTPUT
      master.connect(limiter)
      limiter.connect(output)
      output.connect(context.destination)
      session = { context, master, limiter, output, noise: noiseBuffer(context), voice: null }
    } catch {
      // No Web Audio, or no more contexts: the ship flies in silence.
      session = null
    }
    return session
  }

  function close() {
    clearTimeout(ending)
    ending = undefined
    if (!session) return
    const { context, master, limiter, output, voice } = session
    session = null
    for (const source of voice?.sources ?? []) source.stop()
    master.disconnect()
    limiter.disconnect()
    output.disconnect()
    void context.close().catch(() => {})
  }

  /** Moves the whole level toward where it belongs now, and lets go of the audio when nothing needs it. */
  function settle() {
    if (disposed) return
    const wanted = enabled() && (flying !== null || chiming)
    if (wanted && !session && !document.hidden) open()
    if (!session) return
    const { context, master } = session
    if (session.voice && session.voice.timbre !== flying) {
      endVoice(session.voice, context)
      session.voice = null
    }
    if (wanted && flying && !session.voice) session.voice = startVoice(session, flying)
    const audible = wanted && !hushed && !document.hidden
    clearTimeout(ending)
    ending = undefined
    if (wanted && !document.hidden && context.state !== "running") void context.resume().catch(() => {})
    // A target starts from wherever the level really is, so an interrupted fade never clicks.
    master.gain.cancelScheduledValues(context.currentTime)
    master.gain.setTargetAtTime(audible ? MAX_LEVEL : 0, context.currentTime, FADE_S / 5)
    if (!wanted) ending = setTimeout(close, FADE_S * 1000 + 50)
    else if (document.hidden) ending = setTimeout(() => void context.suspend().catch(() => {}), FADE_S * 1000 + 50)
  }

  /** A context that is open and can be heard right now. */
  const heard = () => (session && enabled() && !hushed && !document.hidden ? session : null)

  const unsubscribe = subscribe(settle)
  document.addEventListener("visibilitychange", settle)

  return {
    start(timbre) {
      if (disposed) return
      flying = timbre
      settle()
    },
    update({ thrust, speed, near, drift = 0, boost = 0 }) {
      const now = heard()
      if (!now?.voice) return
      const { timbre, low, high, tone, engine, air, hum, slide, roar } = now.voice
      const at = now.context.currentTime
      const pitch = timbre.base + timbre.rise * (0.65 * speed + 0.35 * thrust + 0.4 * boost)
      low.frequency.setTargetAtTime(pitch, at, 0.12)
      high.frequency.setTargetAtTime(pitch * timbre.second, at, 0.14)
      tone.frequency.setTargetAtTime(timbre.tone * (0.55 + 1.1 * thrust + 0.5 * speed), at, 0.09)
      engine.gain.setTargetAtTime(0.05 + 0.17 * thrust + 0.07 * speed, at, 0.09)
      air.gain.setTargetAtTime(timbre.air * (0.02 + 0.26 * thrust * thrust + 0.14 * speed), at, 0.12)
      hum.gain.setTargetAtTime(0.14 * near * near, at, 0.25)
      slide.gain.setTargetAtTime(0.16 * drift, at, 0.06)
      roar.gain.setTargetAtTime(0.2 * boost, at, 0.12)
    },
    play(noise, strength = 1) {
      const now = heard()
      if (now) NOISES[noise](now, Math.min(Math.max(strength, 0.1), 1), flying)
    },
    ring(note) {
      const now = heard()
      if (!now || Math.abs(now.context.currentTime - rangAt) < NOTE_GAP_S) return
      rangAt = now.context.currentTime
      const pitch = FIRST_NOTE * NOTES[note % NOTES.length]
      tonePulse(now, { wave: "sine", from: pitch, to: pitch, level: 0.3, attack: 0.008, length: 0.9 })
      tonePulse(now, { wave: "sine", from: pitch * 2.76, to: pitch * 2.76, level: 0.07, attack: 0.004, length: 0.34 })
    },
    choose(timbre) {
      if (disposed || !enabled()) return
      chiming = true
      settle()
      const now = heard()
      if (now) {
        const note = timbre.base * (timbre.base < 60 ? 6 : 4)
        tonePulse(now, { wave: "triangle", from: note, to: note, level: 0.34, attack: 0.012, length: 0.2 })
        tonePulse(now, { wave: "triangle", from: note * 1.5, to: note * 1.5, level: 0.3, attack: 0.012, length: 0.34, delay: 0.09 })
      }
      clearTimeout(chimeEnd)
      chimeEnd = setTimeout(() => {
        chiming = false
        settle()
      }, CHIME_S * 1000)
    },
    hush(on) {
      hushed = on
      settle()
    },
    stop() {
      flying = null
      settle()
    },
    dispose() {
      disposed = true
      flying = null
      clearTimeout(chimeEnd)
      unsubscribe()
      document.removeEventListener("visibilitychange", settle)
      close()
    },
  }
}

/** Two seconds of soft noise, looped: the ends meet at zero so the loop has no tick. */
function noiseBuffer(context: AudioContext): AudioBuffer {
  const length = context.sampleRate * 2
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < length; i++) {
    last = last * 0.86 + (Math.random() * 2 - 1) * 0.3
    data[i] = last * Math.min(i / 200, (length - 1 - i) / 200, 1)
  }
  return buffer
}

function startVoice({ context, master, noise }: Session, timbre: Timbre): Voice {
  const at = context.currentTime
  const oscillator = (wave: OscillatorType, pitch: number) => {
    const node = context.createOscillator()
    node.type = wave
    node.frequency.setValueAtTime(pitch, at)
    return node
  }
  const quiet = () => {
    const node = context.createGain()
    node.gain.setValueAtTime(0, at)
    return node
  }
  const low = oscillator(timbre.wave, timbre.base)
  const high = oscillator("triangle", timbre.base * timbre.second)
  const star = oscillator("sine", 220)
  const wind = context.createBufferSource()
  wind.buffer = noise
  wind.loop = true
  const tone = context.createBiquadFilter()
  tone.type = "lowpass"
  tone.frequency.setValueAtTime(timbre.tone * 0.5, at)
  const breath = context.createBiquadFilter()
  breath.type = "bandpass"
  breath.frequency.setValueAtTime(timbre.tone * 1.6, at)
  const band = (type: BiquadFilterType, pitch: number) => {
    const node = context.createBiquadFilter()
    node.type = type
    node.frequency.setValueAtTime(pitch, at)
    wind.connect(node)
    return node
  }
  // Both are made of the same air: a thin one, scraped, and a deep one.
  const [thin, deep] = [band("bandpass", 2300), band("lowpass", timbre.base * 4)]
  const [engine, air, hum, slide, roar] = [quiet(), quiet(), quiet(), quiet(), quiet()]
  low.connect(tone)
  high.connect(tone)
  tone.connect(engine)
  engine.connect(master)
  wind.connect(breath)
  breath.connect(air)
  air.connect(master)
  star.connect(hum)
  hum.connect(master)
  thin.connect(slide)
  slide.connect(master)
  deep.connect(roar)
  roar.connect(master)
  const sources = [low, high, star, wind]
  for (const source of sources) source.start(at)
  engine.gain.setTargetAtTime(0.05, at, 0.2)
  return { timbre, low, high, star, tone, engine, air, hum, slide, roar, sources, nodes: [...sources, tone, breath, thin, deep, engine, air, hum, slide, roar] }
}

function endVoice({ engine, air, hum, slide, roar, sources, nodes }: Voice, context: AudioContext) {
  const at = context.currentTime
  for (const gain of [engine, air, hum, slide, roar]) gain.gain.setTargetAtTime(0, at, 0.04)
  for (const source of sources) source.stop(at + 0.3)
  sources[0].onended = () => {
    for (const node of nodes) node.disconnect()
  }
}

/** One short sound: up from silence and back to it, then its nodes are dropped. */
function pulse(
  { context, master }: Session, source: AudioScheduledSourceNode, through: AudioNode[],
  { level, attack, length, delay = 0 }: { level: number; attack: number; length: number; delay?: number },
) {
  const at = context.currentTime + delay
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + attack)
  envelope.gain.exponentialRampToValueAtTime(level * 0.02, at + length)
  envelope.gain.linearRampToValueAtTime(0, at + length + 0.03)
  const chain = [source, ...through, envelope, master]
  for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1])
  source.start(at)
  source.stop(at + length + 0.05)
  source.onended = () => {
    for (const node of [source, ...through, envelope]) node.disconnect()
  }
}

interface Pulse {
  from: number
  to: number
  level: number
  attack: number
  length: number
  delay?: number
}

function tonePulse(session: Session, { wave, from, to, ...shape }: Pulse & { wave: OscillatorType }) {
  const at = session.context.currentTime + (shape.delay ?? 0)
  const source = session.context.createOscillator()
  source.type = wave
  source.frequency.setValueAtTime(from, at)
  source.frequency.exponentialRampToValueAtTime(to, at + shape.length)
  pulse(session, source, [], shape)
}

function airPulse(session: Session, { band, from, to, ...shape }: Pulse & { band: BiquadFilterType }) {
  const at = session.context.currentTime + (shape.delay ?? 0)
  const source = session.context.createBufferSource()
  source.buffer = session.noise
  source.loop = true
  const filter = session.context.createBiquadFilter()
  filter.type = band
  filter.frequency.setValueAtTime(from, at)
  filter.frequency.exponentialRampToValueAtTime(to, at + shape.length)
  pulse(session, source, [filter], shape)
}

const NOISES: Record<ShipNoise, (session: Session, strength: number, timbre: Timbre | null) => void> = {
  brake: (s, k) => airPulse(s, { band: "bandpass", from: 1500, to: 380, level: 0.55 * k, attack: 0.03, length: 0.34 }),
  bump: (s, k, timbre) => {
    const pitch = (timbre?.base ?? 60) * 2.4
    tonePulse(s, { wave: "sine", from: pitch, to: pitch * 0.42, level: 0.9 * k, attack: 0.006, length: 0.24 })
    airPulse(s, { band: "lowpass", from: 900, to: 160, level: 0.5 * k, attack: 0.004, length: 0.12 })
  },
  // Short and soft, in each ship's own voice: a knock with a little air.
  shot: (s, k, timbre) => {
    const { base, wave, tone, air } = timbre ?? { base: 60, wave: "triangle" as const, tone: 500, air: 0.4 }
    const pitch = base * 9
    tonePulse(s, { wave: wave === "sawtooth" ? "triangle" : wave, from: pitch, to: pitch * 0.32, level: (wave === "square" ? 0.1 : 0.24) * k, attack: 0.004, length: 0.13 })
    airPulse(s, { band: "bandpass", from: tone * 5, to: tone * 1.4, level: (0.12 + 0.2 * air) * k, attack: 0.003, length: 0.07 })
  },
  enter: (s) => {
    tonePulse(s, { wave: "sine", from: 130, to: 780, level: 0.42, attack: 0.12, length: 0.62 })
    airPulse(s, { band: "bandpass", from: 260, to: 2600, level: 0.5, attack: 0.2, length: 0.6 })
  },
  leave: (s) => {
    tonePulse(s, { wave: "sine", from: 720, to: 150, level: 0.42, attack: 0.03, length: 0.6 })
    airPulse(s, { band: "bandpass", from: 2400, to: 240, level: 0.5, attack: 0.02, length: 0.6 })
  },
  // Dry and small: two ticks of stone and a grain of glass.
  crack: (s, k) => {
    airPulse(s, { band: "bandpass", from: 2600, to: 900, level: 0.4 * k, attack: 0.002, length: 0.06 })
    airPulse(s, { band: "bandpass", from: 3800, to: 1500, level: 0.26 * k, attack: 0.002, length: 0.05, delay: 0.045 })
    tonePulse(s, { wave: "triangle", from: 1320, to: 990, level: 0.1 * k, attack: 0.003, length: 0.18, delay: 0.01 })
  },
  // Four panes of the same chord as the stars, one after another.
  glass: (s, k) => {
    for (const [i, ratio] of [1.5, 2, 2.5, 3.3334].entries()) {
      const pitch = FIRST_NOTE * ratio
      tonePulse(s, { wave: "sine", from: pitch, to: pitch * 1.004, level: (0.2 - i * 0.03) * k, attack: 0.006, length: 0.9 - i * 0.1, delay: i * 0.055 })
    }
    airPulse(s, { band: "highpass", from: 3200, to: 6200, level: 0.12 * k, attack: 0.02, length: 0.4 })
  },
  // Air that gathers instead of leaving: it swells, and stops.
  inward: (s, k) => {
    airPulse(s, { band: "bandpass", from: 420, to: 2100, level: 0.3 * k, attack: 0.42, length: 0.52 })
    tonePulse(s, { wave: "sine", from: 220, to: 660, level: 0.14 * k, attack: 0.4, length: 0.52 })
  },
  // Wet and round: a low drop that opens its mouth, and bubbles that rise after it.
  tear: (s, k) => {
    tonePulse(s, { wave: "sine", from: 62, to: 148, level: 0.5 * k, attack: 0.05, length: 0.46 })
    airPulse(s, { band: "lowpass", from: 240, to: 1150, level: 0.36 * k, attack: 0.07, length: 0.42 })
    for (const [delay, pitch] of [[0.16, 210], [0.25, 290], [0.36, 250]] as const) {
      tonePulse(s, { wave: "sine", from: pitch, to: pitch * 1.9, level: 0.16 * k, attack: 0.012, length: 0.085, delay })
    }
  },
  seal: (s, k) => {
    tonePulse(s, { wave: "sine", from: 170, to: 54, level: 0.5 * k, attack: 0.04, length: 0.4 })
    airPulse(s, { band: "lowpass", from: 1000, to: 170, level: 0.34 * k, attack: 0.03, length: 0.38 })
    tonePulse(s, { wave: "sine", from: 260, to: 620, level: 0.18 * k, attack: 0.01, length: 0.07, delay: 0.37 })
  },
}
