import { rgba } from "@/shared/lib/color"
import type { TunnelState } from "./tunnel-state"
import { blendStep, createBlendCache, smooth } from "./color-blend"
import { createHeartbeat } from "./heartbeat"
import { PORTAL } from "./portal-palette"
import { TANGENT_GLYPHS, gridFor, tangentIndex, type Grid } from "./glyphs"
import { createRingColorSequence } from "./ring-colors"
import { DIM_SHARE, mixHex, revealMask, ringDepth } from "./tunnel-math"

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

export interface TunnelOptions {
  /** Read every frame, so a state change never restarts the loop. */
  getState: () => TunnelState
  /** Seeds the ring colors and the heartbeat; by default drawn once per visit so every visit paints its own. */
  seed?: number
  /** A canvas layered above this one; it gets a half-resolution copy every frame, and its opacity follows the beat. */
  bloom?: HTMLCanvasElement | null
  /** Defaults to the warm portal; a trip to another place can tint the same tunnel instead of forking it. */
  palette?: TunnelPalette
  /** Grows the portal from nothing before it lives; left out (or under reduced motion) the tunnel is there at once. */
  build?: TunnelBuild
  /** Caps the frame rate (a light version for a browser without acceleration); left out, every frame is drawn. */
  maxFps?: number
}

export interface TunnelRenderer {
  /** Repaints the current frame; the only way a static (reduced motion) tunnel reacts to a state change. */
  refresh: () => void
  stop: () => void
}

const RAMP = " .:-=+*#%@"
// Ring spines use the direction glyphs; everything else keeps the brightness ramp.
const CHARS = [...RAMP, ...TANGENT_GLYPHS]
const SPINE_FROM = 0.55
/** An opening ring (a building portal's band) is drawn as a line from a lower brightness, so it reads crisp. */
const BAND_SPINE_FROM = 0.3
const BLEND_STEPS = 6
const FULL_FROM = 0.36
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

interface Band {
  center: number
  invWidth: number
  gain: number
}

/**
 * An ASCII tunnel racing toward the viewer, drawn on a 2D canvas.
 * `stage` receives the pointer so the vanishing point can lean toward it.
 * Returns null when 2D canvas is unavailable.
 */
export function createTunnelRenderer(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  options: TunnelOptions,
): TunnelRenderer | null {
  const ctx = canvas.getContext("2d", { alpha: false })
  if (!ctx) return null
  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)

  let W = 1
  let H = 1
  let dpr = 1
  let pointerX = 0.5
  let pointerY = 0.5
  let vx = 0.5
  let vy = 0.5
  let speed = 0.55
  let phase = 0
  let twist = 0
  let last = performance.now()
  let raf = 0
  let visible = true
  let alive = true
  // Reduced motion never builds: the finished portal is the only frame it draws.
  let built = !options.build || reduced
  let lastDraw = last
  const minFrameMs = options.maxFps && options.maxFps > 0 ? 1000 / options.maxFps : 0

  const palette: TunnelPalette = options.palette ?? PORTAL
  const seed = options.seed ?? Math.floor(Math.random() * 0x100000000)
  const rings = createRingColorSequence(seed, palette.rings)
  const beat = createHeartbeat(seed ^ 0x5bd1e995)
  const cache = createBlendCache(palette.rings, palette.deep, BLEND_STEPS, DIM_SHARE)
  // One draw list per (ring pair, blend step, level), so a frame changes fillStyle once per non-empty list.
  const groups: number[][] = Array.from({ length: cache.count }, () => [])
  const bands: Band[] = []

  const bloom = options.bloom ?? null
  const bloomCtx = bloom ? bloom.getContext("2d", { alpha: false }) : null
  // next/font hashes the family name; the CSS variable carries the real one.
  const family = getComputedStyle(canvas).getPropertyValue("--font-silkscreen").trim() || "Silkscreen"
  let grid: Grid = gridFor(1, 1)
  let font = ""

  function draw(dt: number) {
    if (!alive || !ctx) return
    const state = options.getState()
    let build: TunnelBuildFrame | null = null
    if (!built && options.build) {
      build = options.build(dt * (state === "granted" ? LEAVE_BUILD_RATE : 1))
      built = !build
    }
    // A static tunnel neither beats nor surges; a building one beats for the first time once it is built.
    const pulse = reduced || build ? null : beat
    if (pulse) pulse.advance(dt, state)
    const sample = pulse ? pulse.sample() : null
    const surge = sample ? sample.surge : 0

    speed += (targetSpeed(state) + (build ? build.rush : 0) - speed) * (1 - Math.exp(-dt * (state === "granted" ? 1.4 : 3)))
    phase += (speed + surge * surgeSpeed(state)) * dt
    twist += speed * dt * 0.012
    const follow = 1 - Math.exp(-dt * 2.2)
    vx += (0.5 + (pointerX - 0.5) * 0.45 - vx) * follow
    vy += (0.5 + (pointerY - 0.5) * 0.45 - vy) * follow
    const gain = state === "granted" ? 1 + Math.min(speed / 7, 1) * 0.7 : state === "denied" ? 0.55 : 1

    bands.length = 0
    if (build) {
      for (const wave of build.waves) {
        if (wave.gain < 0.01) continue
        // An opening ring is a thin line, not a heartbeat's wide wave.
        bands.push({ center: wave.center, invWidth: 1 / (0.012 + 0.03 * wave.center), gain: wave.gain })
      }
    } else if (sample) {
      for (let w = 0; w < sample.waveCount; w++) {
        const wave = sample.waves[w]
        if (wave.fade < 0.01) continue
        const center = WAVE_FROM + (WAVE_TO - WAVE_FROM) * Math.pow(wave.progress, 1.5)
        bands.push({ center, invWidth: 1 / (0.05 + 0.16 * center), gain: wave.fade * wave.strength })
      }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = "source-over"
    ctx.fillStyle = palette.deep
    ctx.fillRect(0, 0, W, H)

    const { cw, ch } = grid
    const cols = Math.ceil(W / cw)
    const rows = Math.ceil(H / ch)
    const cx = vx * W
    const cy = vy * H
    const minSide = Math.min(W, H)
    for (const g of groups) g.length = 0

    for (let j = 0; j < rows; j++) {
      const y = j * ch + ch / 2
      const dy = (y - cy) / minSide
      for (let i = 0; i < cols; i++) {
        const x = i * cw + cw / 2
        const dx = (x - cx) / minSide
        const r = Math.sqrt(dx * dx + dy * dy) + 1e-4
        // Depth into the tunnel; rings live at whole steps of u and race outward.
        const u = ringDepth(r, phase)
        const ringIdx = Math.floor(u)
        const ph = u - ringIdx
        let ring = ph < 0.22 ? 1 - ph / 0.22 : 0
        ring *= ring
        const ang = Math.atan2(dy, dx) / 6.28318 + 0.5 + twist
        const gap = hash(ringIdx, Math.floor(ang * 40)) < 0.2 ? 0.12 : 1
        // Far (near the vanishing point) fades into the dark, so the tunnel reads as deep.
        const fog = Math.min(1, Math.max(0, (r - 0.025) / 0.34))
        const depth = 0.14 + 0.86 * Math.pow(fog, 1.4)
        // A building portal shows its tunnel only inside the revealed radius, and only as bright as it has grown.
        const shown = build ? revealMask(r, build.reveal) * build.tunnel : 1
        const spine = ring * gap * shown
        let v = spine * depth * gain
        if (hash(i * 31 + ringIdx * 7, j) > 0.955) v = Math.max(v, 0.14 * depth * gain * shown)
        if (build && build.core > 0 && r < build.coreSize) {
          const k = 1 - r / build.coreSize
          v += build.core * (0.35 + 0.9 * k * k)
        }
        let band = 0
        for (const b of bands) {
          const d = (r - b.center) * b.invWidth
          if (d < 2.4 && d > -2.4) band += b.gain * Math.exp(-d * d) * (0.25 + 0.75 * depth) * 0.85
        }
        v += band
        if (v < 0.07) continue
        // The bright spine of a ring follows its direction; its fading tail and the dots keep the brightness ramp.
        const ci =
          (spine >= SPINE_FROM || (build !== null && band >= BAND_SPINE_FROM)) && depth > 0.3
            ? RAMP.length + tangentIndex(dx, dy)
            : Math.min(RAMP.length - 1, Math.max(1, Math.round(v * (RAMP.length - 1))))
        // Brightness picks the glyph and the level; the ring pair and its phase pick a smoothly blended color.
        const key = cache.key(rings.indexAt(ringIdx), rings.indexAt(ringIdx + 1), blendStep(ph, BLEND_STEPS), v >= FULL_FROM ? 0 : 1)
        groups[key].push(x, y, ci)
      }
    }

    // Particles snap to the same grid and glyph ramp as the tunnel, so the build speaks its language.
    if (build) {
      const k = palette.rings.length
      for (const p of build.particles) {
        if (p.b < 0.07) continue
        const i = Math.floor((cx + p.x * minSide) / cw)
        const j = Math.floor((cy + p.y * minSide) / ch)
        if (i < 0 || j < 0 || i >= cols || j >= rows) continue
        const ci = Math.min(RAMP.length - 1, Math.max(1, Math.round(p.b * (RAMP.length - 1))))
        const c = ((p.c % k) + k) % k
        groups[cache.key(c, c, 0, p.b >= FULL_FROM ? 0 : 1)].push(i * cw + cw / 2, j * ch + ch / 2, ci)
      }
    }

    ctx.font = font
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    for (let g = 0; g < groups.length; g++) {
      const list = groups[g]
      if (!list.length) continue
      ctx.fillStyle = cache.colorOf(g)
      for (let k = 0; k < list.length; k += 3) ctx.fillText(CHARS[list[k + 2]], list[k], list[k + 1])
    }

    // Vignette: the edges sink into the dark, which sells the depth.
    const reach = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))
    const vig = ctx.createRadialGradient(cx, cy, reach * 0.35, cx, cy, reach)
    vig.addColorStop(0, rgba(palette.deep, 0))
    vig.addColorStop(1, rgba(palette.deep, 0.72))
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, W, H)

    // The light at the end of the tunnel, the brightest point. It crossfades from this ring's color to the
    // next as the next ring is born, so it never jumps.
    const u0 = ringDepth(BIRTH_RADIUS, phase)
    const k0 = Math.floor(u0)
    const glow = mixHex(rings.colorAt(k0 + 1), rings.colorAt(k0), smooth(u0 - k0))
    ctx.globalCompositeOperation = "lighter"
    let glowR = minSide * (0.16 + 0.1 * Math.min(speed / 7, 1) + 0.05 * surge)
    let strength = (0.42 + 0.4 * surge) * gain
    if (build) {
      // While building, the glow is the gathering point's; it hands over to the tunnel's own as the tunnel grows.
      glowR += (minSide * build.coreSize * 3.2 - glowR) * (1 - build.tunnel)
      strength += (0.08 + 0.82 * build.core - strength) * (1 - build.tunnel)
    }
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR)
    grad.addColorStop(0, rgba(glow, Math.min(strength, 0.95)))
    grad.addColorStop(0.35, rgba(glow, strength * 0.4))
    grad.addColorStop(1, rgba(glow, 0))
    ctx.fillStyle = grad
    ctx.fillRect(cx - glowR, cy - glowR, glowR * 2, glowR * 2)
    ctx.globalCompositeOperation = "source-over"

    // Bloom: one half-resolution copy; CSS blurs it and screen-blends it back over the tunnel.
    if (bloom && bloomCtx) {
      bloomCtx.drawImage(canvas, 0, 0, bloom.width, bloom.height)
      bloom.style.opacity = String(0.35 + 0.5 * (build ? build.core * (1 - build.tunnel) : surge))
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    W = Math.max(canvas.clientWidth, 1)
    H = Math.max(canvas.clientHeight, 1)
    const w = Math.floor(W * dpr)
    const h = Math.floor(H * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    if (bloom) {
      const bw = Math.max(Math.floor(w / 2), 1)
      const bh = Math.max(Math.floor(h / 2), 1)
      if (bloom.width !== bw || bloom.height !== bh) {
        bloom.width = bw
        bloom.height = bh
      }
    }
    grid = gridFor(W, H)
    font = `${grid.font}px ${family}, ui-monospace, Menlo, Consolas, monospace`
    // Canvas text does not trigger a font download, so ask for it; repaint once it is there.
    if (document.fonts?.load) {
      const wanted = font
      document.fonts.load(wanted).then(
        () => {
          if (alive && font === wanted && (reduced || !raf)) draw(0)
        },
        () => {},
      )
    }
    draw(0)
  }

  function frame(now: number) {
    raf = 0
    // A capped loop skips frames that come too soon; the skipped time is still counted on the next one it draws.
    if (minFrameMs && now - lastDraw < minFrameMs - 2) {
      if (alive && visible && !document.hidden) raf = requestAnimationFrame(frame)
      return
    }
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1)
    last = now
    lastDraw = now
    draw(dt)
    if (alive && visible && !document.hidden) raf = requestAnimationFrame(frame)
  }

  function wake() {
    if (alive && !reduced && !raf && visible && !document.hidden) {
      last = performance.now()
      lastDraw = last - minFrameMs
      raf = requestAnimationFrame(frame)
    }
  }

  // The vanishing point leans toward the pointer.
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    pointerX = Math.min(Math.max((e.clientX - r.left) / Math.max(r.width, 1), 0), 1)
    pointerY = Math.min(Math.max((e.clientY - r.top) / Math.max(r.height, 1), 0), 1)
  }

  stage.addEventListener("pointermove", onMove)
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((en) => en.isIntersecting)
          wake()
        })
      : null
  io?.observe(canvas)
  document.addEventListener("visibilitychange", wake)
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null
  ro?.observe(canvas)

  resize()
  wake()

  return {
    refresh: () => {
      if (alive && (reduced || !raf)) draw(0)
    },
    stop: () => {
      alive = false
      cancelAnimationFrame(raf)
      raf = 0
      ro?.disconnect()
      io?.disconnect()
      document.removeEventListener("visibilitychange", wake)
      stage.removeEventListener("pointermove", onMove)
    },
  }
}
