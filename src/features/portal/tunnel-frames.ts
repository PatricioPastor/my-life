import { hexToRgb } from "@/shared/lib/color"
import { blendStep, createBlendCache, smooth, type BlendCache } from "./color-blend"
import { createHeartbeat } from "./heartbeat"
import { TANGENT_GLYPHS, tangentIndex, type Grid } from "./glyphs"
import { createRingColorSequence } from "./ring-colors"
import { DIM_SHARE, revealMask, ringDepth } from "./tunnel-math"
import type { TunnelState } from "./tunnel-state"

/** What the tunnel is painted with: the ring colors it cycles through, and the near-black it fades into. */
export interface TunnelPalette {
  rings: readonly string[]
  deep: string
}

/** One ASCII particle of a building portal: offset from the vanishing point (short-side units), brightness 0..1, ring color index. */
export interface TunnelBuildParticle {
  x: number
  y: number
  b: number
  c: number
}

/** What a portal still building looks like at one instant; every field is a plain value so the timeline stays pure. */
export interface TunnelBuildFrame {
  particles: readonly TunnelBuildParticle[]
  /** Brightness 0..1 of the dense point at the vanishing point, and its radius (short-side fraction). */
  core: number
  coreSize: number
  /** Radius (short-side fraction) out to which the tunnel already shows. */
  reveal: number
  /** 0..1: how much of the tunnel's own brightness and glow is there yet. */
  tunnel: number
  /** Opening rings: a bright band at `center` (short-side fraction) with brightness `gain`. */
  waves: readonly { center: number; gain: number }[]
  /** Extra speed while the rings open, so they race out and then settle. */
  rush: number
}

/** Advances a build by `dt` seconds and returns its frame; null once the portal is built (and from then on). */
export type TunnelBuild = (dt: number) => TunnelBuildFrame | null

const RAMP = " .:-=+*#%@"
/** Every glyph the tunnel draws. Ring spines use the direction glyphs; everything else keeps the brightness ramp. */
export const CHARS: readonly string[] = [...RAMP, ...TANGENT_GLYPHS]
/** Numbers per glyph in a frame's `cells`: column, row, position in CHARS, color key (its low bit is the dim level). */
export const FIELDS = 4

const SPINE_FROM = 0.55
/** An opening ring (a building portal's band) is drawn as a line from a lower brightness, so it reads crisp. */
const BAND_SPINE_FROM = 0.3
const BLEND_STEPS = 6
const FULL_FROM = 0.36
/** Below this brightness a cell stays empty. */
const SEEN_FROM = 0.07
/** Radius (short-side fraction) where a wave starts and where it leaves the screen. */
const WAVE_FROM = 0.03
const WAVE_TO = 0.9
const BIRTH_RADIUS = 0.03
/** A portal the visitor leaves while it is still building finishes this many times faster. */
const LEAVE_BUILD_RATE = 4

function hash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

// The state is the throttle: idle drift, a lurch while checking,
// a stall when refused, a warp when the door opens.
function targetSpeed(state: TunnelState): number {
  return state === "granted" ? 7 : state === "checking" ? 1.6 : state === "denied" ? 0.16 : state === "requested" ? 0.35 : 0.55
}

// Extra speed a beat adds at full surge: the tunnel is "expelled" forward on every beat.
function surgeSpeed(state: TunnelState): number {
  return state === "granted" ? 2 : state === "checking" ? 2.6 : state === "denied" ? 0.5 : state === "requested" ? 0.9 : 1.6
}

/** Everything one frame shows, in CSS px. The same object, with the same buffer, is filled again on every step. */
export interface TunnelFrame {
  /** FIELDS numbers for each of `count` glyphs, at most one glyph per cell. */
  cells: Uint16Array<ArrayBuffer>
  count: number
  /** The vanishing point, and the distance from it to the farthest corner (where the vignette ends). */
  cx: number
  cy: number
  reach: number
  /** The light at the vanishing point: its color (0..255 channels), radius and strength. */
  glow: [number, number, number]
  glowR: number
  strength: number
  /** Opacity of the blurred copy laid over the tunnel. */
  bloom: number
}

export interface TunnelFramesOptions {
  palette: TunnelPalette
  /** Seeds the ring colors and the heartbeat. */
  seed: number
  build?: TunnelBuild
  /** Reduced motion: no beat, no build, the finished portal at once. */
  still: boolean
}

export interface TunnelFrames {
  /** The color of every key a frame's cells carry. */
  colors: BlendCache
  resize: (width: number, height: number, grid: Grid) => void
  /** Advances the tunnel by `dt` seconds, leaning toward the pointer (0..1 on both axes). */
  step: (dt: number, state: TunnelState, pointerX: number, pointerY: number) => TunnelFrame
}

/** The tunnel itself: what is where at each instant. It draws nothing, so any painter can show it. */
export function createTunnelFrames({ palette, seed, build: advanceBuild, still }: TunnelFramesOptions): TunnelFrames {
  const rings = createRingColorSequence(seed, palette.rings)
  const beat = createHeartbeat(seed ^ 0x5bd1e995)
  const colors = createBlendCache(palette.rings, palette.deep, BLEND_STEPS, DIM_SHARE)
  const ringRgb = palette.rings.map(hexToRgb)

  let W = 1
  let H = 1
  let grid: Grid = { cw: 9, ch: 14, font: 13 }
  let cols = 1
  let rows = 1
  let vx = 0.5
  let vy = 0.5
  let speed = 0.55
  let phase = 0
  let twist = 0
  // Reduced motion never builds: the finished portal is the only frame it draws.
  let built = !advanceBuild || still

  // The bright bands of this frame (a heartbeat's waves or a build's opening rings), flat so nothing is allocated.
  let bandCount = 0
  const bandCenter: number[] = []
  const bandInvWidth: number[] = []
  const bandGain: number[] = []
  const addBand = (center: number, invWidth: number, gain: number) => {
    bandCenter[bandCount] = center
    bandInvWidth[bandCount] = invWidth
    bandGain[bandCount++] = gain
  }

  // Which glyph (1-based) already sits in each cell; only a building portal, whose particles roam, needs it.
  let taken = new Uint16Array(1)
  const frame: TunnelFrame = {
    cells: new Uint16Array(FIELDS),
    count: 0,
    cx: 0,
    cy: 0,
    reach: 1,
    glow: [0, 0, 0],
    glowR: 0,
    strength: 0,
    bloom: 0,
  }

  function fillBands(build: TunnelBuildFrame | null, sample: ReturnType<typeof beat.sample> | null) {
    bandCount = 0
    if (build) {
      for (const wave of build.waves) {
        if (wave.gain < 0.01) continue
        // An opening ring is a thin line, not a heartbeat's wide wave.
        addBand(wave.center, 1 / (0.012 + 0.03 * wave.center), wave.gain)
      }
    } else if (sample) {
      for (let w = 0; w < sample.waveCount; w++) {
        const wave = sample.waves[w]
        if (wave.fade < 0.01) continue
        const center = WAVE_FROM + (WAVE_TO - WAVE_FROM) * Math.pow(wave.progress, 1.5)
        addBand(center, 1 / (0.05 + 0.16 * center), wave.fade * wave.strength)
      }
    }
  }

  function fillTunnel(build: TunnelBuildFrame | null, gain: number) {
    const { cw, ch } = grid
    const { cells, cx, cy } = frame
    const minSide = Math.min(W, H)
    let at = 0
    for (let j = 0; j < rows; j++) {
      const dy = (j * ch + ch / 2 - cy) / minSide
      for (let i = 0; i < cols; i++) {
        const dx = (i * cw + cw / 2 - cx) / minSide
        const r = Math.sqrt(dx * dx + dy * dy) + 1e-4
        // Depth into the tunnel; rings live at whole steps of u and race outward.
        const u = ringDepth(r, phase)
        const ringIdx = Math.floor(u)
        const ph = u - ringIdx
        let ring = ph < 0.22 ? 1 - ph / 0.22 : 0
        ring *= ring
        const dot = hash(i * 31 + ringIdx * 7, j) > 0.955
        let lit = 0
        for (let b = 0; b < bandCount; b++) {
          const d = (r - bandCenter[b]) * bandInvWidth[b]
          if (d < 2.4 && d > -2.4) lit += bandGain[b] * Math.exp(-d * d)
        }
        const core = build !== null && r < build.coreSize ? build.core : 0
        // Most cells hold nothing; they leave before any of the costly math below.
        if (ring < 0.04 && !dot && lit === 0 && core === 0) continue

        // Far (near the vanishing point) fades into the dark, so the tunnel reads as deep.
        const fog = Math.min(1, Math.max(0, (r - 0.025) / 0.34))
        const depth = fog === 1 ? 1 : 0.14 + 0.86 * Math.pow(fog, 1.4)
        // A building portal shows its tunnel only inside the revealed radius, and only as bright as it has grown.
        const shown = build ? revealMask(r, build.reveal) * build.tunnel : 1
        let spine = ring * shown
        if (spine > 0) {
          const ang = Math.atan2(dy, dx) / 6.28318 + 0.5 + twist
          if (hash(ringIdx, Math.floor(ang * 40)) < 0.2) spine *= 0.12
        }
        let v = spine * depth * gain
        if (dot) v = Math.max(v, 0.14 * depth * gain * shown)
        if (core > 0 && build) {
          const k = 1 - r / build.coreSize
          v += core * (0.35 + 0.9 * k * k)
        }
        const band = lit * (0.25 + 0.75 * depth) * 0.85
        v += band
        if (v < SEEN_FROM) continue
        // The bright spine of a ring follows its direction; its fading tail and the dots keep the brightness ramp.
        cells[at] = i
        cells[at + 1] = j
        cells[at + 2] =
          (spine >= SPINE_FROM || (build !== null && band >= BAND_SPINE_FROM)) && depth > 0.3
            ? RAMP.length + tangentIndex(dx, dy)
            : Math.min(RAMP.length - 1, Math.max(1, Math.round(v * (RAMP.length - 1))))
        // Brightness picks the glyph and the level; the ring pair and its phase pick a smoothly blended color.
        cells[at + 3] = colors.key(rings.indexAt(ringIdx), rings.indexAt(ringIdx + 1), blendStep(ph, BLEND_STEPS), v >= FULL_FROM ? 0 : 1)
        at += FIELDS
      }
    }
    frame.count = at / FIELDS
  }

  // Particles snap to the same grid and glyph ramp as the tunnel, so the build speaks its language. A cell shows one
  // glyph, the densest of those that meet in it.
  function fillParticles(particles: readonly TunnelBuildParticle[]) {
    const { cells, cx, cy } = frame
    const minSide = Math.min(W, H)
    const k = palette.rings.length
    taken.fill(0)
    for (let n = 0; n < frame.count; n++) taken[cells[n * FIELDS + 1] * cols + cells[n * FIELDS]] = n + 1
    for (const p of particles) {
      if (p.b < SEEN_FROM) continue
      const i = Math.floor((cx + p.x * minSide) / grid.cw)
      const j = Math.floor((cy + p.y * minSide) / grid.ch)
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue
      const glyph = Math.min(RAMP.length - 1, Math.max(1, Math.round(p.b * (RAMP.length - 1))))
      const spot = j * cols + i
      const n = taken[spot] ? taken[spot] - 1 : frame.count++
      const at = n * FIELDS
      if (taken[spot] && cells[at + 2] >= glyph) continue
      taken[spot] = n + 1
      const c = ((p.c % k) + k) % k
      cells[at] = i
      cells[at + 1] = j
      cells[at + 2] = glyph
      cells[at + 3] = colors.key(c, c, 0, p.b >= FULL_FROM ? 0 : 1)
    }
  }

  return {
    colors,

    resize(width, height, next) {
      W = width
      H = height
      grid = next
      cols = Math.ceil(W / grid.cw)
      rows = Math.ceil(H / grid.ch)
      // One glyph per cell at most, so a frame can never outgrow its buffer.
      frame.cells = new Uint16Array(cols * rows * FIELDS)
      taken = new Uint16Array(cols * rows)
    },

    step(dt, state, pointerX, pointerY) {
      let build: TunnelBuildFrame | null = null
      if (!built && advanceBuild) {
        build = advanceBuild(dt * (state === "granted" ? LEAVE_BUILD_RATE : 1))
        built = !build
      }
      // A static tunnel neither beats nor surges; a building one beats for the first time once it is built.
      let sample: ReturnType<typeof beat.sample> | null = null
      if (!still && !build) {
        beat.advance(dt, state)
        sample = beat.sample()
      }
      const surge = sample ? sample.surge : 0

      speed += (targetSpeed(state) + (build ? build.rush : 0) - speed) * (1 - Math.exp(-dt * (state === "granted" ? 1.4 : 3)))
      phase += (speed + surge * surgeSpeed(state)) * dt
      twist += speed * dt * 0.012
      const follow = 1 - Math.exp(-dt * 2.2)
      vx += (0.5 + (pointerX - 0.5) * 0.45 - vx) * follow
      vy += (0.5 + (pointerY - 0.5) * 0.45 - vy) * follow
      const gain = state === "granted" ? 1 + Math.min(speed / 7, 1) * 0.7 : state === "denied" ? 0.55 : 1

      const cx = vx * W
      const cy = vy * H
      const minSide = Math.min(W, H)
      frame.cx = cx
      frame.cy = cy
      frame.reach = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))

      fillBands(build, sample)
      fillTunnel(build, gain)
      if (build && build.particles.length) fillParticles(build.particles)

      // The light at the end of the tunnel, the brightest point. It crossfades from this ring's color to the
      // next as the next ring is born, so it never jumps.
      const u0 = ringDepth(BIRTH_RADIUS, phase)
      const k0 = Math.floor(u0)
      const near = ringRgb[rings.indexAt(k0 + 1)]
      const far = ringRgb[rings.indexAt(k0)]
      const share = smooth(u0 - k0)
      for (let c = 0; c < 3; c++) frame.glow[c] = Math.round((near[c] * share + far[c] * (1 - share)) * 255)
      let glowR = minSide * (0.16 + 0.1 * Math.min(speed / 7, 1) + 0.05 * surge)
      let strength = (0.42 + 0.4 * surge) * gain
      if (build) {
        // While building, the glow is the gathering point's; it hands over to the tunnel's own as the tunnel grows.
        glowR += (minSide * build.coreSize * 3.2 - glowR) * (1 - build.tunnel)
        strength += (0.08 + 0.82 * build.core - strength) * (1 - build.tunnel)
      }
      frame.glowR = glowR
      frame.strength = strength
      frame.bloom = 0.35 + 0.5 * (build ? build.core * (1 - build.tunnel) : surge)
      return frame
    },
  }
}
