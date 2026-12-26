import { smooth } from "@/features/portal/color-blend"
import type { TunnelBuildFrame, TunnelBuildParticle } from "@/features/portal/create-tunnel-renderer"
import { ringRand } from "@/features/portal/ring-colors"

/**
 * The portal's build, as a pure function of time (seconds): scattered particles drift and fall into one point,
 * the point holds its breath and collapses a little, then rings open outward from it one by one and leave the
 * living tunnel behind. The renderer draws whatever frame this returns; null means the portal is built.
 */
export const BUILD_TIMING = {
  /** Every particle has reached the point by then. */
  gatherEnd: 1.15,
  /** The held breath ends and the first ring opens. */
  holdEnd: 1.5,
  ringStart: 1.5,
  ringGap: 0.15,
  rings: 5,
  /** Seconds a ring takes to open from the point to past the screen's edge. */
  ringTravel: 0.75,
} as const

const T = BUILD_TIMING
export const BUILD_SECONDS = T.ringStart + T.ringGap * (T.rings - 1) + T.ringTravel

export type BuildPhase = "gather" | "hold" | "open" | "live"

/** Particles falling into the point, how many, and how far they turn on the way (radians). */
export const PARTICLE_COUNT = 260
const SWIRL = 1.1
const DRIFT = 0.12
/** Where the opening rings (and the revealed tunnel behind the first one) end: past every corner of a tall phone. */
const OPEN_TO = 1.6
const OPEN_FROM = 0.03

export interface BuildParticle {
  /** Start angle (radians) and radius (short-side units) around the vanishing point. */
  a: number
  r: number
  /** When it starts falling and how long it takes to reach the point (seconds). */
  delay: number
  travel: number
  /** Ring color index. */
  c: number
}

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1)
/** Rings open the way the tunnel's own rings travel: slowly near the point, faster as they come at the viewer. */
const opening = (x: number) => Math.pow(clamp01(x), 1.6)

/** Particles scattered over the dark (uniform by area), each with its own moment to fall; deterministic per seed. */
export function createParticles(seed: number, count: number = PARTICLE_COUNT): BuildParticle[] {
  // The ring colors' seeded hash, read as a stream.
  let n = 0
  const rand = () => ringRand(seed, n++) / 4294967296
  return Array.from({ length: count }, () => {
    const delay = 0.05 + 0.4 * Math.pow(rand(), 1.3)
    return {
      a: rand() * Math.PI * 2,
      r: 0.35 + 0.9 * Math.sqrt(rand()),
      delay,
      // Never later than the end of the gathering.
      travel: Math.min(0.55 + 0.15 * rand(), T.gatherEnd - delay),
      c: Math.floor(rand() * 4),
    }
  })
}

export function buildPhase(t: number): BuildPhase {
  if (t < T.gatherEnd) return "gather"
  if (t < T.holdEnd) return "hold"
  if (t < BUILD_SECONDS) return "open"
  return "live"
}

/** 0 at the start of the build, 1 once it is built. */
export function buildProgress(t: number): number {
  return clamp01(t / BUILD_SECONDS)
}

/** How far ring `k` has opened at `t`, 0..1. */
const ringOpen = (t: number, k: number) => clamp01((t - (T.ringStart + k * T.ringGap)) / T.ringTravel)

export function portalBuildFrame(t: number, particles: readonly BuildParticle[]): TunnelBuildFrame | null {
  if (t >= BUILD_SECONDS) return null

  const out: TunnelBuildParticle[] = []
  let absorbed = 0
  const fadeIn = smooth(t / 0.25)
  for (const p of particles) {
    const fall = clamp01((t - p.delay) / p.travel)
    if (fall >= 1) {
      absorbed++
      continue
    }
    // Falling accelerates, like something pulled in; it turns a little on the way and brightens as it nears.
    const e = Math.pow(fall, 2.4)
    const a = p.a + DRIFT * t + SWIRL * e
    const r = p.r * (1 - e)
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, b: fadeIn * (0.32 + 0.68 * Math.pow(fall, 1.6)), c: p.c })
  }
  const gathered = particles.length ? absorbed / particles.length : 1

  let core: number
  let coreSize: number
  if (t < T.gatherEnd) {
    core = 0.78 * gathered
    coreSize = 0.012 + 0.05 * gathered
  } else if (t < T.holdEnd) {
    // The held breath: the point brightens to full while it draws in on itself.
    const h = (t - T.gatherEnd) / (T.holdEnd - T.gatherEnd)
    core = 0.78 + 0.22 * smooth(h)
    coreSize = 0.062 * (1 - 0.5 * h * h)
  } else {
    const o = (t - T.holdEnd) / (BUILD_SECONDS - T.holdEnd)
    core = 1 - smooth(o * 1.6)
    coreSize = 0.031 + 0.05 * smooth(o * 1.6)
  }

  const waves: { center: number; gain: number }[] = []
  let tunnel = 0
  for (let k = 0; k < T.rings; k++) {
    const q = ringOpen(t, k)
    tunnel += smooth(q) / T.rings
    const gain = q <= 0 || q >= 1 ? 0 : 1.15 * Math.pow(1 - q, 1.5) * smooth(q * 6)
    waves.push({ center: OPEN_FROM + (OPEN_TO - OPEN_FROM) * opening(q), gain })
  }

  const opened = t < T.ringStart ? 0 : (t - T.ringStart) / (BUILD_SECONDS - T.ringStart)
  return {
    particles: out,
    core,
    coreSize,
    // The first ring opens the way: the tunnel shows behind it.
    reveal: t < T.ringStart ? 0 : waves[0].center,
    tunnel,
    waves,
    rush: t < T.ringStart ? 0 : 2.4 * (1 - smooth(opened)),
  }
}

/** A build clock for the renderer: it advances only by the time it is given, so a hidden tab pauses it. */
export function createPortalBuild(seed: number, count: number = PARTICLE_COUNT): (dt: number) => TunnelBuildFrame | null {
  const particles = createParticles(seed, count)
  let t = 0
  let done = false
  return (dt) => {
    if (done) return null
    t += Math.max(dt, 0)
    const frame = portalBuildFrame(t, particles)
    done = !frame
    return frame
  }
}
