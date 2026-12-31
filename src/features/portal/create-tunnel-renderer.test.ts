import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RendererInfo } from "@/features/onboarding/gpu"
import type { TunnelBuildFrame, TunnelOptions } from "./create-tunnel-renderer"
import { PORTAL_PALETTE } from "./portal-palette"

const probe = vi.fn<() => RendererInfo>(() => ({ webgl2: false }))
vi.mock("@/features/onboarding/gpu-probe", () => ({ probeRenderer: () => probe() }))
const { createTunnelRenderer } = await import("./create-tunnel-renderer")

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  probe.mockReturnValue({ webgl2: false })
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
  it("paints the portal in the colors of the sky by default", () => {
    expect(paint().fills[0]).toBe(PORTAL_PALETTE.deep)
  })

  it("paints with the palette it is given instead, background and rings", () => {
    const cool = { rings: ["#7fe3f2", "#8fa4ff", "#b38cff", "#e27bea"], deep: "#05060f" }
    const { fills } = paint(cool)
    expect(fills[0]).toBe("#05060f")
    expect(fills).not.toContain(PORTAL_PALETTE.deep)
    for (const own of PORTAL_PALETTE.rings) expect(fills).not.toContain(own)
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

/** A WebGL2 context that answers every call, counts what it creates and deletes, and draws nothing. */
function fakeGl({ compiles = true } = {}) {
  const live = { count: 0 }
  const calls: string[] = []
  const draws: number[] = []
  const uploads: unknown[] = []
  let source: unknown = null
  const lose = vi.fn()
  const fixed: Record<string, unknown> = {
    getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext: lose } : null),
    getShaderParameter: () => compiles,
    getProgramParameter: () => compiles,
    getShaderInfoLog: () => "",
    getProgramInfoLog: () => "",
    getUniformLocation: (_p: unknown, name: string) => ({ name }),
    isContextLost: () => false,
    drawArraysInstanced: (_m: number, _f: number, _c: number, n: number) => draws.push(n),
    texImage2D: (...args: unknown[]) => {
      source = args.at(-1)
      if (source instanceof HTMLCanvasElement) uploads.push(source)
    },
  }
  const gl = new Proxy(fixed, {
    get: (t, prop: string) => {
      if (prop in t) return t[prop]
      if (/^[A-Z0-9_]+$/.test(prop)) return prop
      return () => {
        calls.push(prop)
        if (prop.startsWith("create")) {
          live.count++
          return { prop }
        }
        if (prop.startsWith("delete")) live.count--
      }
    },
  })
  return { gl, live, calls, draws, uploads, lose }
}

describe("createTunnelRenderer painter", () => {
  /** Every canvas the page makes answers WebGL2 with `gl()` and 2D with a recording context. */
  function mounted(gl: () => unknown, extra: Partial<TunnelOptions> = {}, create = createTunnelRenderer) {
    vi.stubGlobal("WebGL2RenderingContext", class {})
    const two = recordingContext()
    const asked: { canvas: HTMLCanvasElement; kind: string }[] = []
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      asked.push({ canvas: this, kind })
      return (kind === "webgl2" ? gl() : two.ctx) as never
    })
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => callbacks.push(cb))
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
    const stage = document.createElement("div")
    const canvas = sizedCanvas(320, 200)
    const bloom = document.createElement("canvas")
    stage.append(canvas, bloom)
    const renderer = create(canvas, stage, { getState: () => "idle", seed: 1, bloom, ...extra })
    const own = () => [...stage.querySelectorAll("canvas")].filter((c) => c !== canvas && c !== bloom)
    const on = (kind: string, c: HTMLCanvasElement) => asked.some((a) => a.kind === kind && a.canvas === c)
    let now = performance.now()
    const tick = (ms = 17) => callbacks.at(-1)!((now += ms))
    return { renderer, stage, canvas, bloom, own, on, two, tick, callbacks }
  }

  beforeEach(() => probe.mockReturnValue({ webgl2: true, renderer: "ANGLE (Intel HD Graphics 620)" }))

  it("draws all the glyphs in one instanced call on its own WebGL2 canvas, with no 2D text and no CSS bloom", () => {
    const fake = fakeGl()
    const { renderer, own, canvas, bloom, on, two, tick } = mounted(() => fake.gl)
    expect(own()).toHaveLength(1)
    expect(on("2d", canvas)).toBe(false)
    expect(bloom.style.display).toBe("none")
    two.glyphs.length = 0
    fake.draws.length = 0
    tick()
    // The same instances twice: once small for the bloom, once on screen.
    expect(fake.draws).toHaveLength(2)
    expect(fake.draws[0]).toBeGreaterThan(20)
    expect(fake.draws[1]).toBe(fake.draws[0])
    expect(two.glyphs).toHaveLength(0)
    renderer!.stop()
  })

  it.each([
    ["WebGL2 is unavailable", () => null, { webgl2: true }],
    ["acceleration is software", () => fakeGl().gl, { webgl2: true, renderer: "SwiftShader" }],
    ["the shaders do not compile", () => fakeGl({ compiles: false }).gl, { webgl2: true }],
  ])("falls back to the 2D canvas when %s", (_name, gl, info) => {
    probe.mockReturnValue(info)
    const { renderer, own, canvas, bloom, on, two, tick } = mounted(gl)
    tick()
    expect(own()).toHaveLength(0)
    expect(on("2d", canvas)).toBe(true)
    expect(bloom.style.display).toBe("")
    expect(canvas.style.visibility).toBe("")
    expect(two.glyphs.length).toBeGreaterThan(50)
    renderer!.stop()
  })

  it("moves to the 2D canvas when the context is lost, without restarting the build", () => {
    const fake = fakeGl()
    const dts: number[] = []
    const build = vi.fn((dt: number) => {
      dts.push(dt)
      return frameOf({ core: 1, coreSize: 0.2 })
    })
    const { renderer, own, canvas, on, two, tick } = mounted(() => fake.gl, { build })
    tick()
    const before = build.mock.calls.length
    two.glyphs.length = 0
    own()[0].dispatchEvent(new Event("webglcontextlost", { cancelable: true }))
    expect(own()).toHaveLength(0)
    expect(on("2d", canvas)).toBe(true)
    expect(two.glyphs.length).toBeGreaterThan(0)
    tick()
    expect(build.mock.calls.length).toBeGreaterThan(before)
    renderer!.stop()
  })

  it("releases its context, its GL objects and its canvas on stop, mount after mount", () => {
    for (let n = 0; n < 3; n++) {
      const fake = fakeGl()
      const { renderer, own, canvas, bloom, tick } = mounted(() => fake.gl)
      tick()
      expect(fake.live.count).toBeGreaterThan(0)
      renderer!.stop()
      expect(fake.lose).toHaveBeenCalledTimes(1)
      expect(fake.live.count).toBe(0)
      expect(own()).toHaveLength(0)
      expect([canvas.style.visibility, bloom.style.display]).toEqual(["", ""])
      vi.restoreAllMocks()
    }
  })

  it("draws at once with the fallback font and rebuilds the atlas once the font settles, even if a metric fallback fails", async () => {
    let settle = () => {}
    const asked: string[] = []
    let loaded = false
    const fonts = {
      check: () => loaded,
      load: (font: string) => {
        asked.push(font)
        return new Promise((_r, reject) => (settle = () => reject(new Error("NetworkError"))))
      },
    }
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true })
    try {
      const fake = fakeGl()
      const { renderer, tick } = mounted(() => fake.gl)
      expect(fake.draws.length).toBeGreaterThan(0)
      expect(fake.uploads).toHaveLength(1)
      tick()
      expect(fake.uploads).toHaveLength(1)
      loaded = true
      settle()
      await new Promise((r) => setTimeout(r, 0))
      expect(asked).toHaveLength(1)
      expect(asked[0]).not.toContain(",")
      // The next frame carries the real font, and the ones after it reuse that atlas.
      tick()
      expect(fake.uploads).toHaveLength(2)
      tick()
      expect(fake.uploads).toHaveLength(2)
      renderer!.stop()
    } finally {
      delete (document as { fonts?: unknown }).fonts
    }
  })

  it("draws one still frame under reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }))
    const fake = fakeGl()
    const { renderer } = mounted(() => fake.gl)
    expect(fake.draws).toHaveLength(2)
    renderer!.refresh()
    expect(fake.draws).toHaveLength(4)
    renderer!.stop()
  })

  it("stops asking for frames while the tab is hidden and goes on when it returns", () => {
    const fake = fakeGl()
    const { renderer, tick, callbacks } = mounted(() => fake.gl)
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    tick()
    const asked = callbacks.length
    document.dispatchEvent(new Event("visibilitychange"))
    expect(callbacks).toHaveLength(asked)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event("visibilitychange"))
    expect(callbacks).toHaveLength(asked + 1)
    renderer!.stop()
  })

  it("halves its rate and then coarsens its grid on a device that stays late, and the next tunnel starts there", async () => {
    vi.resetModules()
    const fresh = (await import("./create-tunnel-renderer")).createTunnelRenderer
    const slow = fakeGl()
    const first = mounted(() => slow.gl, {}, fresh)
    for (let i = 0; i < 400; i++) first.tick(60)
    first.renderer!.stop()
    // One atlas for the starting grid and one for each of the two coarser ones.
    expect(slow.uploads).toHaveLength(3)

    const next = fakeGl()
    const second = mounted(() => next.gl, {}, fresh)
    next.draws.length = 0
    for (let i = 0; i < 60; i++) second.tick(16.7)
    // Two draws a frame, on every other frame.
    expect(next.draws.length / 2).toBeGreaterThanOrEqual(28)
    expect(next.draws.length / 2).toBeLessThanOrEqual(32)
    expect(next.uploads).toHaveLength(1)
    second.renderer!.stop()
  })
})
