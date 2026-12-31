import { hexToRgb } from "@/shared/lib/color"
import { isTap } from "@/shared/lib/pan-physics"
import { bufferDensity, cellGrid, firstCell, panStep, snapPan } from "./cell-grid"
import { createCellTarget } from "./cell-target"
import { cometAt } from "./comets"
import { sampleDrawCost } from "./draw-cost"
import { driftPos } from "./drift"
import { cellsAt, originFor, worldAt } from "./far"
import { easeFocus, focusFx, stepFocusAmount } from "./focus"
import { looseStarsBeside } from "./loose-stars"
import { GALAXIES, galaxyUnit, TONES } from "./galaxies"
import { planetsOf } from "./planets"
import { PUSH } from "./push"
import { orbUniforms, type SkyOrb } from "./orb-uniforms"
import { linkPrograms } from "./programs"
import { QUALITY_LEVELS, UNCOVER_MS, frameDrawn, guessLevel, holdQuality, resizedQuality, startQuality } from "./quality"
import { SKY_UNIFORM_SLOTS, buildCellFragment, buildScreenFragment, buildSkyFragment, uniformName } from "./shaders"
import type { SkyParams } from "./sky-params"
import { createStir } from "./stir"
import { layoutSkySparkles, pickTint, pushSparkle, type Sparkle, type SparkleAnchor } from "./sparkles"
import { MAX_PARALLAX_PX, nearestCopy, worldSize, type Offset } from "./world"

export interface SkyRendererOptions {
  /** Read every frame, so param changes apply without restarting WebGL. */
  getParams: () => SkyParams
  /** Facet star positions; the bright sparkles hang on them. */
  getAnchors: () => readonly SparkleAnchor[]
  /** How far its name goes to each side of each anchor (CSS px), in their order: the gas makes room for it. Read every frame. */
  getNames?: () => readonly NameReach[]
  /** While true the loop keeps ticking but skips painting (the sky idles behind other screens). */
  isHidden: () => boolean
  /** Whether a click on open sky may hang a new sparkle. */
  canDropSparkle: () => boolean
  /**
   * Where the sky has been moved to (CSS px, y down), read on every frame. Without it the sky never moves; with it a press
   * may turn into a drag, so a sparkle waits for the release, and a finger does not lean the sky it is moving.
   */
  getPan?: () => Offset
  /** Parallax offset in CSS px (y already flipped to screen space), so labels ride with the sparkles, and the pan drawn. */
  onLayerShift: (x: number, y: number, pan: Offset) => void
  /** Called once, when the shaders are linked and the first frame is drawn (also while hidden). */
  onReady: () => void
  /** Called when the sky steps down or up by itself to keep its pace: an index into QUALITY_LEVELS, 0 the full look. */
  onQuality?: (level: number) => void
  /** Called once instead of `onReady` when the shaders turn out to be unavailable. */
  onFailed: () => void
}

/** The room a star's name takes, from the star. */
export interface NameReach {
  left: number
  right: number
}

export type { SkyOrb } from "./orb-uniforms"

export interface SkyRenderer {
  /** Hang the orb in the sky, or take it down with null. Under reduced motion this repaints. */
  orb: (glow: SkyOrb | null) => void
  /** Move the lamp and send a shock ring through the gas. */
  pulse: (x: number, y: number) => void
  /** Move the lamp only. */
  aim: (x: number, y: number) => void
  /**
   * Something flies from one point of the screen to another (CSS px, y down) in `seconds`: the dust parts behind it and
   * closes again. Answers with the loose stars it takes along, which are gone meanwhile. Nothing, under reduced motion.
   */
  part: (from: Offset, to: Offset, seconds: number) => Offset[]
  /** A small shock ring from a point of the screen (CSS px, y down). The lamp stays. */
  ring: (at: Offset) => void
  /** Focus one anchor (its index in `getAnchors`): the gas dims and the star reveals itself. null releases. */
  focus: (index: number | null) => void
  /** The pan changed: under reduced motion, where no loop runs, this draws it on the next frame. */
  moved: () => void
  stop: () => void
}

const NO_PAN: Offset = { x: 0, y: 0 }
const MAX_SPARKS = 16
const MAX_RIPPLES = 4
/** Ways through the dust at once, how long one takes to close, and how far from it a star is shaken. */
const MAX_PARTS = 10
const PART_CLOSES_S = 1.05
const SHAKES_PX = 15
const SMALL_RING = 0.4
const MAX_DPR = 1.5
/** How far what a planet sheds goes, in radiuses. */
const SHEDS = 4.5
/** How fast the gas makes room for a name that changed sides, per second. */
const NAME_RATE = 6

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

/** A linked program with its uniforms, and the params object it was last fed. */
function createPass(ctx: WebGL2RenderingContext, program: WebGLProgram) {
  const loc = (n: string) => ctx.getUniformLocation(program, n)
  return {
    program,
    fed: null as SkyParams | null,
    tuned: SKY_UNIFORM_SLOTS.map(([key, kind]) => ({ at: loc(uniformName(key)), key, kind })),
    at: {
      res: loc("uRes"), dpr: loc("uDpr"), time: loc("uTime"),
      pointer: loc("uPointer"), stir: loc("uStir"), ring: loc("uRing"), look: loc("uLook"), pan: loc("uPan"), cellFrom: loc("uCellFrom"),
      sparkCount: loc("uSparkCount"), spark: loc("uSpark"), sparkB: loc("uSparkB"),
      ripple: loc("uRipple"), planet: loc("uPlanet"), galaxy: loc("uGalaxy"), name: loc("uName"), comet: loc("uComet"),
      starTints: loc("uStarTints"), tones: loc("uTones"), world: loc("uWorld"), worldAt: loc("uWorldAt"), unit: loc("uUnit"),
      anchorCount: loc("uAnchorCount"), focusIndex: loc("uFocusIndex"), focusAmount: loc("uFocusAmount"),
      focusTime: loc("uFocusTime"), focusMotion: loc("uFocusMotion"), focusFx: loc("uFocusFx"), focusArms: loc("uFocusArms"),
      partCount: loc("uPartCount"), part: loc("uPart"), partAt: loc("uPartAt"),
      orb: loc("uOrb"), orbColor: loc("uOrbColor"), orbFringe: loc("uOrbFringe"), orbLens: loc("uOrbLens"), farCell: loc("uFarCell"),
    },
  }
}

type Pass = ReturnType<typeof createPass>

/**
 * The living sky: raw WebGL2. The gas is worked out once per cell of the grid into a small texture, then one screen
 * pass reads it and draws the stars over it; a GPU that cannot do that gets both in a single, slower pass. Coordinates in
 * and out are 0..1 of the resting view with y up; what hangs there is drawn at its copy nearest to the view (world.ts),
 * and the stream
 * comes round with the world. The shaders link in the background (see `onReady`), and on a device that cannot keep up the resolution steps down by itself (see quality.ts).
 * Returns null when WebGL2 is unavailable so the caller can show a fallback.
 */
export function createSkyRenderer(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  opts: SkyRendererOptions,
): SkyRenderer | null {
  let gl: WebGL2RenderingContext | null = null
  try {
    gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      powerPreference: "high-performance",
    })
  } catch {
    gl = null
  }
  if (!gl) return null
  const ctx = gl

  // Null: this GPU cannot draw the gas apart, so everything goes in one pass.
  let cells = createCellTarget(ctx)
  /** The programs in drawing order, the screen always last; null until they are linked. */
  let passes: Pass[] | null = null
  let cancelLink = () => {}
  const vao = ctx.createVertexArray()

  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  let cssW = 1
  let cssH = 1
  let laidOut = opts.getParams().seed
  let sparks: Sparkle[] = layoutSkySparkles(laidOut, opts.getAnchors())
  const flare = new Float32Array(MAX_SPARKS)
  const sparkA = new Float32Array(MAX_SPARKS * 4)
  const sparkB = new Float32Array(MAX_SPARKS * 4)
  /** Where in the sky (CSS px, y up), when and how strong. */
  const ripples = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0, y: 0, at: 0, strength: 0 }))
  const rippleData = new Float32Array(MAX_RIPPLES * 4)
  const ringData = new Float32Array(PUSH.rings * 4)
  const tints = new Float32Array(12)
  const tones = Float32Array.from(TONES.flatMap(hexToRgb))
  const names = new Float32Array(MAX_SPARKS * 2)
  const galaxyData = new Float32Array(GALAXIES.length * 4)
  const planetData = new Float32Array(planetsOf({ width: 1, height: 1 }).length * 4)
  /** The comet there is, and where in the sky it is counted from: the sky may move while it falls. */
  let comet = { id: -1, x: 0, y: 0 }
  let rippleNext = 0
  let parts: { way: readonly number[]; at: number; seconds: number }[] = []
  const partWays = new Float32Array(MAX_PARTS * 4)
  const partTimes = new Float32Array(MAX_PARTS * 2)
  const t0 = performance.now()
  // Reduced motion freezes the clock on a well-developed frame.
  const clock = () => (reduced ? 14 : (performance.now() - t0) / 1000)
  let lastClock = 0
  let targetX = 0.5
  let targetY = 0.5
  let lampX = 0.5
  let lampY = 0.5
  let lookX = 0
  let lookY = 0
  const stir = createStir()
  let inside = false
  let lastTouched = -1e9
  /** What the light was last pointed at when that was a place of the sky, not the pointer: it moves with the sky. */
  let aimedAt: Offset | null = null
  /** Whether the hand on the sky also leans it. A finger that may be moving it does not: the stars would slip from under it. */
  let leans = true
  /** The press that will hang a sparkle if it ends as a tap. */
  let pressed: { id: number; x: number; y: number } | null = null
  let movedFrame = 0
  // Focus: `focusIndex` is the star shown (kept while it fades out); `focusAmount` ramps 0..1 linearly.
  let focusWant = 0
  /** The origin the shader counts from, and what it is told of it: worked out again only when it moves. */
  let origin: Offset = { x: 0, y: 0 }
  let focusIndex = -1
  let focusAmount = 0
  let focusStart = 0
  let orbGlow: SkyOrb | null = null
  let raf = 0
  let visible = true
  let alive = true
  let quality = startQuality(performance.now())
  let lastPaint = -Infinity
  /** Whether the last frame was skipped because another screen covers the sky. */
  let resting = opts.isHidden()
  /** The timing of the first frames behind the portal: what one costs (NaN until known) and how to stop it. */
  let costMs = Number.NaN
  let cancelSample: (() => void) | null = null

  const toUv = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect()
    return [
      clamp01((e.clientX - r.left) / Math.max(r.width, 1)),
      clamp01(1 - (e.clientY - r.top) / Math.max(r.height, 1)),
    ]
  }
  const pan = () => opts.getPan?.() ?? NO_PAN
  /** Where in the sky (CSS px, y up) a place of the resting view (0..1) is drawn: at its copy nearest to the view. */
  const placed = (x: number, y: number): Offset => {
    const at = { x: x * cssW, y: y * cssH }
    if (!opts.getPan) return at
    const moved = opts.getPan()
    const world = worldSize({ width: cssW, height: cssH })
    return { x: nearestCopy(at.x, cssW / 2 - moved.x, world.x), y: nearestCopy(at.y, cssH / 2 + moved.y, world.y) }
  }
  const touch = (x: number, y: number) => {
    targetX = x
    targetY = y
    aimedAt = null
    inside = true
    lastTouched = performance.now() / 1000
  }
  const aim = (x: number, y: number) => {
    touch(x, y)
    aimedAt = { x, y }
    leans = true
  }
  const ripple = (x: number, y: number, now: number, strength = 1) => {
    ripples[rippleNext] = { ...placed(x, y), at: now, strength: reduced ? 0 : strength }
    rippleNext = (rippleNext + 1) % MAX_RIPPLES
    if (reduced) paint()
  }
  const point = (e: PointerEvent): [number, number] => {
    const at = toUv(e)
    touch(...at)
    leans = !opts.getPan || e.pointerType !== "touch"
    return at
  }
  const onMove = (e: PointerEvent) => {
    point(e)
    if (pressed && !isTap(e.clientX - pressed.x, e.clientY - pressed.y, e.pointerType)) pressed = null
  }
  const onLeave = () => {
    inside = false
    pressed = null
  }
  // A click on open sky hangs a new sparkle and sends a shock ring through the gas.
  const onDown = (e: PointerEvent) => {
    // A second finger makes it a pinch.
    const second = pressed !== null && pressed.id !== e.pointerId
    pressed = null
    if (e.button > 0 || second) return
    if (opts.isHidden() || !opts.canDropSparkle()) return
    const target = e.target as Element | null
    if (target?.closest?.("a,button,input,textarea,select,label")) return
    const at = point(e)
    if (opts.getPan) pressed = { id: e.pointerId, x: e.clientX, y: e.clientY }
    else hang(...at)
  }
  const onUp = (e: PointerEvent) => {
    const tap = pressed?.id === e.pointerId && isTap(e.clientX - pressed.x, e.clientY - pressed.y, e.pointerType)
    pressed = null
    if (tap && !opts.isHidden() && opts.canDropSparkle()) hang(...point(e))
  }
  /** Hangs a sparkle at a point of the screen (0..1, y up): on the place of the sky that is there now. */
  const hang = (onX: number, onY: number) => {
    const { x: panX, y: panY } = pan()
    const x = onX - panX / cssW
    const y = onY + panY / cssH
    const now = clock()
    const rand = Math.random()
    sparks = pushSparkle(
      sparks,
      {
        x, y, reach: 0.045 + 0.08 * rand, core: 0.006 + 0.008 * rand,
        tint: pickTint(Math.random()), phase: Math.random() * 6.283,
        born: reduced ? now - 10 : now, user: true,
      },
      MAX_SPARKS,
    )
    ripple(x, y, now)
  }
  const onLost = (e: Event) => {
    e.preventDefault()
    cancelAnimationFrame(raf)
    raf = 0
    cancelSample?.()
    cancelSample = null
  }

  function paint() {
    if (!alive) return
    const p = opts.getParams()
    if (!passes) {
      // Still linking: the plain void, the same color as the stage behind the canvas.
      ctx.clearColor(...hexToRgb(p.voidColor), 1)
      ctx.clear(ctx.COLOR_BUFFER_BIT)
      return
    }
    if (p.seed !== laidOut) {
      sparks = layoutSkySparkles(p.seed, opts.getAnchors())
        .concat(sparks.filter((s) => s.user))
        .slice(0, MAX_SPARKS)
      laidOut = p.seed
    }
    const t = clock()
    const dt = Math.min(Math.max(t - lastClock, 0), 0.1)
    lastClock = t

    // With no hand on it, the lamp wanders so the sky never sits dead. With less motion it stays where it was left.
    const idle = !reduced && (!inside || performance.now() / 1000 - lastTouched > 6)
    const g = driftPos(t * 0.6)
    // From here on y goes up.
    const density = canvas.width / cssW
    const step = panStep(density, window.devicePixelRatio || 1)
    const moved = pan()
    const panX = snapPan(moved.x, step)
    const panY = -snapPan(moved.y, step) + 0
    origin = { x: originFor(panX, p.pixel), y: originFor(panY, p.pixel) }
    // As the shader counts: from the origin.
    const [nearX, nearY] = [panX + origin.x, panY + origin.y]
    if (aimedAt) {
      const at = placed(aimedAt.x, aimedAt.y)
      targetX = clamp01((at.x + panX) / cssW)
      targetY = clamp01((at.y + panY) / cssH)
    }
    // The light and the lean belong to the screen, so the parallax stays as small wherever the sky is.
    const wantX = idle ? g[0] : targetX
    const wantY = idle ? g[1] : targetY
    const ease = (rate: number) => (reduced ? 1 : 1 - Math.exp(-dt * rate))
    const k = ease(idle ? 1.5 : 7)
    lampX += (wantX - lampX) * k
    lampY += (wantY - lampY) * k
    const free = idle || !leans
    const lean = ease(free ? 1.5 : 7)
    lookX += (((free ? g[0] : targetX) - 0.5) * 2 - lookX) * lean
    lookY += (((free ? g[1] : targetY) - 0.5) * 2 - lookY) * lean

    // Only a hand that moves stirs the gas, and what it leaves lies in the sky, which may be moved under it.
    stir.step(dt, t, targetX * cssW - panX, targetY * cssH - panY, !reduced && !idle && !aimedAt)

    focusAmount = reduced ? focusWant : stepFocusAmount(focusAmount, focusWant, dt)
    if (focusAmount === 0 && focusWant === 0) focusIndex = -1
    const fxTime = Math.max(t - focusStart, 0)
    const fx = focusFx(fxTime, 17 + Math.max(focusIndex, 0) * 31)

    const minSide = Math.min(cssW, cssH)
    const n = Math.min(sparks.length, MAX_SPARKS)
    for (let i = 0; i < n; i++) {
      const s = sparks[i]
      const reach = s.reach * minSide
      const at = placed(s.x, s.y)
      const d = Math.hypot(at.x + panX - lampX * cssW, at.y + panY - lampY * cssH)
      const want = reduced ? 0 : Math.exp(-(d * d) / Math.max(reach * reach * 0.6, 400))
      flare[i] += (want - flare[i]) * (reduced ? 1 : 1 - Math.exp(-dt * 6))
      sparkA.set([at.x - origin.x, at.y - origin.y, reach, s.born], i * 4)
      sparkB.set([s.tint, s.phase, flare[i], Math.max(s.core * minSide, 1.5)], i * 4)
    }

    // Labels ride the same parallax as the sparkles they name.
    opts.onLayerShift(
      Math.floor(lookX * p.parallax * 1.2 * 28),
      -Math.floor(lookY * p.parallax * 1.2 * 28),
      { x: panX, y: -panY + 0 },
    )

    if (parts.length > 0) {
      parts = parts.filter((p) => t < p.at + p.seconds + PART_CLOSES_S)
      parts.forEach(({ way, at, seconds }, i) => {
        partWays.set([way[0] - origin.x, way[1] - origin.y, way[2] - origin.x, way[3] - origin.y], i * 4)
        partTimes.set([at, seconds], i * 2)
      })
    }

    ripples.forEach(({ x, y, at, strength }, i) => rippleData.set([x - origin.x, y - origin.y, at, strength], i * 4))
    ringData.set(stir.rings)
    for (let i = 0; i < ringData.length; i += 4) {
      ringData[i] -= origin.x
      ringData[i + 1] -= origin.y
    }

    const o = orbUniforms(orbGlow, cssH)
    if (orbGlow) {
      const at = placed(orbGlow.x / cssW, 1 - orbGlow.y / cssH)
      ;[o.orb[0], o.orb[1]] = [at.x - origin.x, at.y - origin.y]
    }
    const size = { width: cssW, height: cssH }
    // Whether something as large as this shows on the screen, with all it can lean.
    const inView = (at: Offset, reach: number) =>
      Math.abs(at.x + panX - cssW / 2) < cssW / 2 + reach + MAX_PARALLAX_PX && Math.abs(at.y + panY - cssH / 2) < cssH / 2 + reach + MAX_PARALLAX_PX
    const world = worldSize(size)
    const unit = galaxyUnit(size)
    GALAXIES.forEach((g, i) => {
      const at = placed(g.x, g.y)
      const radius = g.radius * unit
      galaxyData.set([at.x - origin.x, at.y - origin.y, radius, inView(at, radius * 1.12) ? 1 : 0], i * 4)
    })
    planetsOf(size).forEach((planet, i) => {
      const at = placed(planet.x, planet.y)
      const radius = planet.radius * minSide
      const reach = Math.max(planet.reach.x, planet.reach.y)
      planetData.set([at.x - origin.x, at.y - origin.y, radius, inView(at, radius * SHEDS) ? reach : 0], i * 4)
    })
    const named = opts.getNames?.() ?? []
    const turn = reduced || !passes[0].fed ? 1 : 1 - Math.exp(-dt * NAME_RATE)
    for (let i = 0; i < MAX_SPARKS; i++) {
      names[i * 2] += ((named[i]?.left ?? 0) - names[i * 2]) * turn
      names[i * 2 + 1] += ((named[i]?.right ?? 0) - names[i * 2 + 1]) * turn
    }
    const falls = reduced ? null : cometAt(t, size)
    if (falls && falls.id !== comet.id) comet = { id: falls.id, x: panX, y: panY }
    const feed = (pass: Pass) => {
      const { at: U } = pass
      ctx.useProgram(pass.program)
      // The params rarely change, and a program keeps its uniforms: they are parsed and sent only when they do.
      if (pass.fed !== p) {
        pass.fed = p
        for (const { at, key, kind } of pass.tuned) {
          if (!at) continue
          const v = p[key]
          if (kind === "c") ctx.uniform3fv(at, hexToRgb(String(v)))
          else ctx.uniform1f(at, Number(v))
        }
        ctx.uniform3fv(U.tones, tones)
        p.starTints.forEach((hex, i) => tints.set(hexToRgb(hex), i * 3))
        ctx.uniform3fv(U.starTints, tints)
      }
      ctx.uniform2f(U.res, canvas.width, canvas.height)
      ctx.uniform1f(U.dpr, density)
      ctx.uniform1f(U.time, t)
      ctx.uniform2f(U.pan, nearX, nearY)
      ctx.uniform2f(U.cellFrom, firstCell(nearX, p.pixel, density), firstCell(nearY, p.pixel, density))
      ctx.uniform2f(U.farCell, ...cellsAt(origin, p.pixel))
      ctx.uniform2f(U.world, world.x, world.y)
      ctx.uniform2f(U.worldAt, ...worldAt(origin, size))
      ctx.uniform1f(U.unit, unit)
      ctx.uniform4fv(U.galaxy, galaxyData)
      ctx.uniform4fv(U.planet, planetData)
      ctx.uniform2fv(U.name, names)
      ctx.uniform4f(U.comet, falls ? falls.head.x - comet.x - origin.x : 0, falls ? falls.head.y - comet.y - origin.y : 0, falls?.tail ?? 1, falls?.light ?? 0)
      ctx.uniform2f(U.pointer, stir.at.x - origin.x, stir.at.y - origin.y)
      ctx.uniform3f(U.stir, stir.drag.x, stir.drag.y, stir.energy)
      ctx.uniform4fv(U.ring, ringData)
      ctx.uniform2f(U.look, lookX, lookY)
      ctx.uniform1i(U.sparkCount, n)
      ctx.uniform1i(U.anchorCount, Math.min(opts.getAnchors().length, n))
      ctx.uniform1i(U.focusIndex, focusIndex)
      ctx.uniform1f(U.focusAmount, easeFocus(focusAmount))
      ctx.uniform1f(U.focusTime, fxTime)
      ctx.uniform1f(U.focusMotion, reduced ? 0 : 1)
      ctx.uniform4f(U.focusFx, fx.flicker, fx.swell, 0, 0)
      ctx.uniform4f(U.focusArms, fx.arms[0], fx.arms[1], fx.arms[2], fx.arms[3])
      ctx.uniform4f(U.orb, ...o.orb)
      ctx.uniform3f(U.orbColor, ...o.color)
      ctx.uniform1f(U.orbFringe, o.fringe)
      ctx.uniform4f(U.orbLens, ...o.lens)
      ctx.uniform4fv(U.spark, sparkA)
      ctx.uniform4fv(U.sparkB, sparkB)
      ctx.uniform4fv(U.ripple, rippleData)
      ctx.uniform1i(U.partCount, parts.length)
      if (parts.length > 0) {
        ctx.uniform4fv(U.part, partWays)
        ctx.uniform2fv(U.partAt, partTimes)
      }
    }

    ctx.bindVertexArray(vao)
    if (cells) {
      const { cols, rows } = cellGrid(cssW, cssH, p.pixel)
      cells.resize(cols, rows)
      feed(passes[0])
      cells.begin()
      ctx.drawArrays(ctx.TRIANGLES, 0, 3)
      cells.bind()
    }
    feed(passes[passes.length - 1])
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null)
    ctx.viewport(0, 0, canvas.width, canvas.height)
    ctx.drawArrays(ctx.TRIANGLES, 0, 3)
  }

  /** Fits the buffer to the canvas at the current quality. Changing it clears it, so a paint must follow at once. */
  function fit(): boolean {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const density = bufferDensity(dpr, opts.getParams().pixel, QUALITY_LEVELS[quality.level].scale)
    cssW = Math.max(canvas.clientWidth, 1)
    cssH = Math.max(canvas.clientHeight, 1)
    // The nudge keeps a product that should be whole (1200 * 2/3) from losing a pixel to rounding.
    const w = Math.max(Math.floor(cssW * density + 1e-6), 1)
    const h = Math.max(Math.floor(cssH * density + 1e-6), 1)
    if (canvas.width === w && canvas.height === h) return false
    canvas.width = w
    canvas.height = h
    return true
  }

  function resize() {
    const changed = fit()
    if (changed) quality = resizedQuality(quality, performance.now())
    if (changed || reduced) paint()
  }

  /** Ends the hidden timing and starts at the level it suggests. */
  function applySample() {
    if (!cancelSample) return
    cancelSample()
    cancelSample = null
    quality = startQuality(performance.now(), guessLevel(costMs))
    if (quality.level > 0) opts.onQuality?.(quality.level)
    if (fit()) paint()
  }

  function draw(now: number) {
    const { fps } = QUALITY_LEVELS[quality.level]
    // A little under the cap's interval, so a screen's own jitter does not turn 30 fps into 20.
    if (fps !== null && now - lastPaint < 1000 / fps - 4) return
    lastPaint = now
    const before = quality.level
    quality = frameDrawn(quality, now)
    if (quality.level !== before) {
      fit()
      opts.onQuality?.(quality.level)
    }
    paint()
  }

  function frame(now: number) {
    raf = 0
    // Behind other screens the sky only idles; it wakes the moment it is shown.
    if (opts.isHidden()) resting = true
    else {
      if (resting) {
        resting = false
        applySample()
        // With no timing to start from, a slow device needs the first verdict sooner.
        quality = holdQuality(quality, now, Number.isNaN(costMs) ? undefined : UNCOVER_MS)
      }
      draw(now)
    }
    if (alive && visible && !document.hidden) raf = requestAnimationFrame(frame)
  }

  function wake() {
    if (!alive || !passes || reduced || raf || !visible || document.hidden) return
    quality = holdQuality(quality, performance.now())
    raf = requestAnimationFrame(frame)
  }

  function link() {
    const fragments = cells ? [buildCellFragment(), buildScreenFragment()] : [buildSkyFragment()]
    cancelLink = linkPrograms(ctx, fragments, (programs) => {
      if (programs) {
        passes = programs.map((program) => createPass(ctx, program))
        begin()
      } else if (cells && !ctx.isContextLost()) {
        cells.dispose()
        cells = null
        link()
      } else opts.onFailed()
    })
  }

  function begin() {
    paint()
    // Behind the portal nobody sees the sky yet: time a few frames now, so the crossing already runs at a level that fits.
    if (opts.isHidden() && !reduced && !document.hidden) {
      cancelSample = sampleDrawCost(ctx, paint, (ms, last) => {
        costMs = ms
        if (last) applySample()
      })
    }
    wake()
    opts.onReady()
  }

  stage.addEventListener("pointermove", onMove)
  stage.addEventListener("pointerdown", onDown)
  stage.addEventListener("pointerup", onUp)
  stage.addEventListener("pointerleave", onLeave)
  stage.addEventListener("pointercancel", onLeave)
  canvas.addEventListener("webglcontextlost", onLost)
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((en) => en.isIntersecting)
          wake()
        })
      : null
  io?.observe(stage)
  document.addEventListener("visibilitychange", wake)
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null
  ro?.observe(canvas)

  fit()
  paint()
  link()

  return {
    orb: (glow) => {
      orbGlow = glow
      // Reduced motion has no loop, so the orb's slow drift repaints on demand.
      if (reduced) paint()
    },
    aim,
    moved: () => {
      if (!reduced || movedFrame) return
      movedFrame = requestAnimationFrame(() => {
        movedFrame = 0
        paint()
      })
    },
    focus: (index) => {
      const next = index !== null && index >= 0 && index < opts.getAnchors().length ? index : null
      if (next === null) {
        focusWant = 0
      } else {
        // A new star restarts the reveal clock; the dim simply stays.
        if (next !== focusIndex || focusWant === 0) focusStart = clock()
        focusIndex = next
        focusWant = 1
      }
      // Reduced motion has no loop, so repaint on demand.
      if (reduced) paint()
    },
    part: (from, to, seconds) => {
      if (reduced || !passes) return []
      const p = opts.getParams()
      const { x: panX, y: panY } = pan()
      const inSky = (at: Offset) => ({ x: at.x - panX, y: cssH - at.y + panY })
      const [a, b] = [inSky(from), inSky(to)]
      parts = [...parts.slice(1 - MAX_PARTS), { way: [a.x, a.y, b.x, b.y], at: clock(), seconds }]
      const lean = (depth: number) =>
        [Math.floor(lookX * p.parallax * depth * 28), Math.floor(lookY * p.parallax * depth * 28)] as const
      return looseStarsBeside(a, b, SHAKES_PX, { pixel: p.pixel, stars: p.stars, starDrift: p.starDrift, time: clock(), shift: lean })
        .map((star) => ({ x: star.x + panX, y: cssH - star.y + panY }))
    },
    ring: (at) => {
      const { x: panX, y: panY } = pan()
      ripple((at.x - panX) / cssW, (cssH - at.y + panY) / cssH, clock(), SMALL_RING)
    },
    pulse: (x, y) => {
      aim(x, y)
      ripple(x, y, clock())
    },
    stop: () => {
      alive = false
      cancelAnimationFrame(raf)
      cancelAnimationFrame(movedFrame)
      raf = 0
      ro?.disconnect()
      io?.disconnect()
      document.removeEventListener("visibilitychange", wake)
      stage.removeEventListener("pointermove", onMove)
      stage.removeEventListener("pointerdown", onDown)
      stage.removeEventListener("pointerup", onUp)
      stage.removeEventListener("pointerleave", onLeave)
      stage.removeEventListener("pointercancel", onLeave)
      canvas.removeEventListener("webglcontextlost", onLost)
      cancelLink()
      cancelSample?.()
      cells?.dispose()
      passes?.forEach((pass) => ctx.deleteProgram(pass.program))
      ctx.deleteVertexArray(vao)
    },
  }
}
