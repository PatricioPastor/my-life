// The onboarding's hardware reading, reused as the entry does (cached, one throwaway context at most).
import { classifyRenderer } from "@/features/onboarding/gpu"
import { probeRenderer } from "@/features/onboarding/gpu-probe"
import { createCanvasPainter } from "./canvas-painter"
import { createFramePacer, type PacerLevel } from "./frame-pacer"
import { createGlPainter } from "./gl-painter"
import { primaryFamily } from "./glyph-atlas"
import { gridFor } from "./glyphs"
import { PORTAL_PALETTE } from "./portal-palette"
import { createTunnelFrames, type TunnelBuild, type TunnelPalette } from "./tunnel-frames"
import type { TunnelPainter, TunnelView } from "./tunnel-painter"
import type { TunnelState } from "./tunnel-state"

export type { TunnelBuild, TunnelBuildFrame, TunnelBuildParticle, TunnelPalette } from "./tunnel-frames"

export interface TunnelOptions {
  /** Read every frame, so a state change never restarts the loop. */
  getState: () => TunnelState
  /** Seeds the ring colors and the heartbeat; by default drawn once per visit so every visit paints its own. */
  seed?: number
  /** A canvas layered above this one for the 2D painter, whose blurred copy it shows; WebGL2 makes its own bloom. */
  bloom?: HTMLCanvasElement | null
  /** Defaults to the portal in the colors of the sky; a trip to another place can tint the same tunnel instead of forking it. */
  palette?: TunnelPalette
  /** Grows the portal from nothing before it lives; left out (or under reduced motion) the tunnel is there at once. */
  build?: TunnelBuild
  /** Caps the frame rate (a light version for a browser without acceleration); left out, only a slow device is capped. */
  maxFps?: number
}

export interface TunnelRenderer {
  /** Repaints the current frame; the only way a static (reduced motion) tunnel reacts to a state change. */
  refresh: () => void
  stop: () => void
}

/** A coarser grid arrives on a beat this bright, whose wave hides the change; or after this many frames without one. */
const REGRID_BLOOM = 0.6
const REGRID_WAIT = 60

/** How much the last tunnel had to give up on this device, so the next one (the short warp to the memories) starts there. */
let settled: PacerLevel | undefined

/** Whether to try WebGL2 at all: not where the browser would emulate it in software, which is slower than 2D. */
function acceleratedGl(): boolean {
  return typeof WebGL2RenderingContext !== "undefined" && classifyRenderer(probeRenderer()) !== "software"
}

/**
 * An ASCII tunnel racing toward the viewer. It is drawn with WebGL2 on a canvas of its own, laid where `canvas` is, and
 * on `canvas` itself with 2D calls where WebGL2 is unavailable, lost or emulated.
 * `stage` receives the pointer so the vanishing point can lean toward it.
 * Returns null when neither can start.
 */
export function createTunnelRenderer(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  options: TunnelOptions,
): TunnelRenderer | null {
  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  const palette: TunnelPalette = options.palette ?? PORTAL_PALETTE
  const bloom = options.bloom ?? null
  const frames = createTunnelFrames({
    palette,
    seed: options.seed ?? Math.floor(Math.random() * 0x100000000),
    build: options.build,
    still: reduced,
  })

  let pointerX = 0.5
  let pointerY = 0.5
  let last = performance.now()
  let raf = 0
  let visible = true
  let alive = true
  let share = 1
  let regridWait = 0
  let view: TunnelView | null = null
  const pacer = createFramePacer({ now: last, maxFps: options.maxFps, start: options.maxFps ? undefined : settled })

  // next/font hashes the family name; the CSS variable carries the real one.
  const family = getComputedStyle(canvas).getPropertyValue("--font-silkscreen").trim() || "Silkscreen"
  let glCanvas: HTMLCanvasElement | null = null
  let painter: TunnelPainter | null = acceleratedGl() ? startGl() : null
  painter ??= startCanvas()
  if (!painter) return null

  // A fresh canvas per run: a released context never comes back on the canvas that held it, and React keeps its own
  // canvas between StrictMode's two runs. It also leaves `canvas` free to take a 2D context later.
  function startGl(): TunnelPainter | null {
    const own = document.createElement("canvas")
    own.className = canvas.className
    own.setAttribute("aria-hidden", "true")
    own.style.background = palette.deep
    const gl = createGlPainter(own, { colors: frames.colors, deep: palette.deep, wait: reduced, onLost: leaveGl })
    if (!gl) return null
    glCanvas = own
    canvas.before(own)
    // Still laid out, so it goes on telling the size and the visibility of the tunnel.
    canvas.style.visibility = "hidden"
    if (bloom) bloom.style.display = "none"
    return gl
  }

  function startCanvas(): TunnelPainter | null {
    return createCanvasPainter(canvas, bloom, frames.colors, palette.deep)
  }

  function closeGl() {
    painter?.dispose()
    glCanvas?.remove()
    glCanvas = null
    canvas.style.visibility = ""
    if (bloom) bloom.style.display = ""
  }

  // Lost context or shaders that do not compile: the same tunnel goes on, from the same instant, in 2D.
  function leaveGl() {
    if (!alive || !glCanvas) return
    closeGl()
    painter = startCanvas()
    resize()
  }

  function draw(dt: number) {
    // While the GPU's shaders compile nothing is on screen yet, so the tunnel waits instead of building unseen.
    if (!alive || !painter?.ready()) return
    const shown = frames.step(dt, options.getState(), pointerX, pointerY)
    painter.paint(shown)
    if (pacer.cellShare() === share) regridWait = 0
    else if (shown.bloom > REGRID_BLOOM || ++regridWait > REGRID_WAIT) resize()
  }

  /** Whether the real font can draw already; canvas text does not trigger its download by itself. */
  function fontReady(font: string): boolean {
    try {
      return document.fonts?.check?.(font) ?? true
    } catch {
      return true
    }
  }

  function resize() {
    const width = Math.max(canvas.clientWidth, 1)
    const height = Math.max(canvas.clientHeight, 1)
    share = pacer.cellShare()
    const grid = gridFor(width, height, share)
    // The first family alone: loading the whole list fails as soon as one metric fallback has no local font.
    const wanted = `${grid.font}px ${primaryFamily(family)}`
    view = {
      width,
      height,
      dpr: Math.min(window.devicePixelRatio || 1, 1.5),
      grid,
      font: `${grid.font}px ${family}, ui-monospace, Menlo, Consolas, monospace`,
      fontReady: fontReady(wanted),
    }
    frames.resize(width, height, grid)
    painter?.resize(view)
    // Draw now with whatever font there is, and again with the real one once its download settles, either way.
    if (!view.fontReady && document.fonts?.load) {
      const asked = view.font
      const settle = () => {
        if (!alive || view?.font !== asked) return
        view = { ...view, fontReady: true }
        painter?.resize(view)
        if (reduced || !raf) draw(0)
      }
      document.fonts.load(wanted).then(settle, settle)
    }
    draw(0)
  }

  function frame(now: number) {
    raf = 0
    // A paced loop skips frames that come too soon; the skipped time is still counted on the next one it draws.
    if (pacer.tick(now)) {
      const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1)
      last = now
      draw(dt)
    }
    if (alive && visible && !document.hidden) raf = requestAnimationFrame(frame)
  }

  function wake() {
    if (alive && !reduced && !raf && visible && !document.hidden) {
      last = performance.now()
      pacer.resume(last)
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
      if (!options.maxFps) settled = pacer.level()
      if (glCanvas) closeGl()
      else painter?.dispose()
    },
  }
}
