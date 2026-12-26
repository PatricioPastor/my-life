import { afterEach, describe, expect, it, vi } from "vitest"
import { PORTAL } from "@/shared/lib/palette"
import { createTunnelRenderer, type TunnelBuildFrame, type TunnelOptions } from "./create-tunnel-renderer"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** A 2D context that records every fillStyle it is given and every glyph it writes, and draws nothing. */
function recordingContext() {
  const fills: string[] = []
  const glyphs: string[] = []
  let style = ""
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "fillStyle"
          ? style
          : prop === "fillText"
            ? (text: string, x: number, y: number) => glyphs.push(`${text}@${x},${y}`)
            : () => ({ addColorStop() {} }),
      set: (_t, prop, value) => {
        if (prop === "fillStyle") {
          style = String(value)
          fills.push(style)
        }
        return true
      },
    },
  )
  return { ctx, fills, glyphs }
}

function sizedCanvas(width = 0, height = 0) {
  const canvas = document.createElement("canvas")
  Object.defineProperty(canvas, "clientWidth", { value: width })
  Object.defineProperty(canvas, "clientHeight", { value: height })
  return canvas
}

function paint(palette?: { rings: readonly string[]; deep: string }, extra: Partial<TunnelOptions> = {}, size?: [number, number]) {
  const { ctx, fills, glyphs } = recordingContext()
  const canvas = sizedCanvas(...(size ?? [0, 0]))
  vi.spyOn(canvas, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  const stage = document.createElement("div")
  const renderer = createTunnelRenderer(canvas, stage, { getState: () => "granted", seed: 1, palette, ...extra })
  renderer?.stop()
  return { fills, glyphs }
}

const frameOf = (over: Partial<TunnelBuildFrame>): TunnelBuildFrame => ({
  particles: [],
  core: 0,
  coreSize: 0.05,
  reveal: 0,
  tunnel: 0,
  waves: [],
  rush: 0,
  ...over,
})

describe("createTunnelRenderer palette", () => {
  it("paints the warm portal by default", () => {
    expect(paint().fills[0]).toBe(PORTAL.deep)
  })

  it("paints with the palette it is given instead, background and rings", () => {
    const cool = { rings: ["#7fe3f2", "#8fa4ff", "#b38cff", "#e27bea"], deep: "#05060f" }
    const { fills } = paint(cool)
    expect(fills[0]).toBe("#05060f")
    expect(fills).not.toContain(PORTAL.deep)
    for (const warm of PORTAL.rings) expect(fills).not.toContain(warm)
  })
})

describe("createTunnelRenderer build", () => {
  const size: [number, number] = [320, 200]

  it("paints only the particles while nothing of the tunnel is revealed yet", () => {
    const particles = [
      { x: -0.4, y: 0, b: 0.5, c: 0 },
      { x: 0.4, y: 0.2, b: 0.9, c: 1 },
      { x: 0, y: -0.4, b: 0.3, c: 2 },
    ]
    const { glyphs } = paint(undefined, { getState: () => "idle", build: () => frameOf({ particles }) }, size)
    expect(glyphs).toHaveLength(3)
  })

  it("lights a dense point at the vanishing point as the core gathers", () => {
    const dark = paint(undefined, { getState: () => "idle", build: () => frameOf({}) }, size).glyphs
    const lit = paint(undefined, { getState: () => "idle", build: () => frameOf({ core: 1, coreSize: 0.15 }) }, size).glyphs
    expect(dark).toHaveLength(0)
    expect(lit.length).toBeGreaterThan(4)
  })

  it("paints the same frame as today once the build is done, so nothing cuts or swaps", () => {
    const today = paint(undefined, { getState: () => "idle" }, size)
    const built = paint(undefined, { getState: () => "idle", build: () => null }, size)
    expect(built.glyphs).toEqual(today.glyphs)
    expect(built.fills).toEqual(today.fills)
  })

  it("ignores the build under reduced motion and shows the finished portal", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }))
    const build = vi.fn(() => frameOf({}))
    const today = paint(undefined, { getState: () => "idle" }, size)
    const reduced = paint(undefined, { getState: () => "idle", build }, size)
    expect(build).not.toHaveBeenCalled()
    expect(reduced.glyphs).toEqual(today.glyphs)
  })
})

describe("createTunnelRenderer loop", () => {
  function looped(extra: Partial<TunnelOptions>) {
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => callbacks.push(cb))
    const cancel = vi.fn()
    vi.stubGlobal("cancelAnimationFrame", cancel)
    const { ctx } = recordingContext()
    const canvas = sizedCanvas(40, 40)
    vi.spyOn(canvas, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    const renderer = createTunnelRenderer(canvas, document.createElement("div"), { getState: () => "idle", seed: 1, ...extra })!
    return { renderer, callbacks, cancel }
  }

  it("draws every frame by default and only as often as maxFps allows when capped", () => {
    const drawn = (maxFps?: number) => {
      const build = vi.fn(() => frameOf({}))
      const { renderer, callbacks } = looped({ build, maxFps })
      build.mockClear()
      for (let i = 1; i <= 30; i++) callbacks[callbacks.length - 1](performance.now() + i * 16.7)
      renderer.stop()
      return build.mock.calls.length
    }
    expect(drawn()).toBe(30)
    expect(drawn(15)).toBeLessThanOrEqual(9)
    expect(drawn(15)).toBeGreaterThanOrEqual(6)
  })

  it("cancels its frame and drops its listeners on stop", () => {
    const remove = vi.spyOn(document, "removeEventListener")
    const { renderer, cancel } = looped({})
    renderer.stop()
    expect(cancel).toHaveBeenCalled()
    expect(remove).toHaveBeenCalledWith("visibilitychange", expect.any(Function))
  })
})
