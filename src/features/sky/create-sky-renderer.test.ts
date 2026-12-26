import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSkyRenderer, type SkyRenderer, type SkyRendererOptions } from "./create-sky-renderer"
import { fakeCanvas, fakeGl, type FakeGl } from "./fake-gl"
import { resolveSkyParams } from "./sky-params"

const FIELD_CALL = "= field("

let observed: (() => void)[] = []
class FakeResizeObserver {
  constructor(private readonly cb: () => void) {}
  observe() {
    observed.push(this.cb)
  }
  disconnect() {
    observed = observed.filter((cb) => cb !== this.cb)
  }
}

let fake: FakeGl
let running: SkyRenderer | null = null
let reduced = false

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
  })
  vi.stubGlobal("ResizeObserver", FakeResizeObserver)
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }))
  vi.stubGlobal("devicePixelRatio", 1)
  fake = fakeGl()
})
afterEach(() => {
  running?.stop()
  running = null
  reduced = false
  observed = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function start(over: Partial<SkyRendererOptions> = {}, width = 1200, height = 600) {
  const { canvas, size } = fakeCanvas(fake, width, height)
  const stage = document.createElement("div")
  const calls = { ready: vi.fn(), failed: vi.fn(), shift: vi.fn() }
  const params = resolveSkyParams("ember")
  const renderer = createSkyRenderer(canvas, stage, {
    getParams: () => params,
    getAnchors: () => [],
    isHidden: () => false,
    canDropSparkle: () => true,
    onLayerShift: calls.shift,
    onReady: calls.ready,
    onFailed: calls.failed,
    ...over,
  })
  running = renderer
  return { renderer, canvas, stage, size, ...calls }
}

const onScreen = () => fake.draws.filter((d) => !d.offscreen)
const offScreen = () => fake.draws.filter((d) => d.offscreen)

describe("the two passes", () => {
  it("draws the gas once per cell off screen, then the screen, which never runs the field", () => {
    start()
    vi.advanceTimersByTime(100)
    const [cells, screen] = fake.draws
    expect(cells).toMatchObject({ offscreen: true, width: 201, height: 101 })
    expect(cells.fragment).toContain(FIELD_CALL)
    expect(screen).toMatchObject({ offscreen: false, width: 1200, height: 600 })
    expect(screen.fragment).not.toContain("field(")
    expect(offScreen().length).toBe(onScreen().length)
  })

  it("sizes the texture per cell again on resize, and repaints at once so the cleared canvas never shows", () => {
    const { size, canvas } = start({ isHidden: () => true })
    vi.advanceTimersByTime(1000)
    const before = onScreen().length
    size.width = 600
    size.height = 900
    observed.forEach((cb) => cb())
    expect(canvas.width).toBe(600)
    expect(fake.textures.at(-1)).toEqual({ width: 101, height: 151 })
    expect(onScreen().length).toBe(before + 1)
    expect(offScreen().at(-1)).toMatchObject({ width: 101, height: 151 })
  })

  it("keeps the single pass when the off-screen target cannot be drawn", () => {
    fake.outcome.framebuffer = false
    const { ready } = start()
    vi.advanceTimersByTime(100)
    expect(fake.compiled).toHaveLength(1)
    expect(offScreen()).toHaveLength(0)
    expect(onScreen()[0].fragment).toContain(FIELD_CALL)
    expect(fake.alive.framebuffer).toBe(0)
    expect(fake.alive.texture).toBe(0)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("falls back to the single pass when a driver rejects the two programs", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    fake.outcome.valid = (fragment) => !fragment.includes("uCells")
    const { ready, failed } = start()
    vi.advanceTimersByTime(200)
    expect(onScreen()[0].fragment).toContain(FIELD_CALL)
    expect(offScreen()).toHaveLength(0)
    expect(ready).toHaveBeenCalledTimes(1)
    expect(failed).not.toHaveBeenCalled()
  })
})

describe("compiling without blocking", () => {
  it("asks the driver nothing it would have to wait for until the programs are linked, then draws and says so", () => {
    fake.outcome.linked = false
    const { ready } = start()
    vi.advanceTimersByTime(500)
    expect(fake.compiled).toHaveLength(2)
    expect(fake.waits).toEqual([])
    expect(fake.draws).toHaveLength(0)
    expect(ready).not.toHaveBeenCalled()
    fake.outcome.linked = true
    vi.advanceTimersByTime(20)
    expect(onScreen().length).toBeGreaterThan(0)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("gives the driver a moment first when it cannot be asked", () => {
    fake.outcome.parallel = false
    const { ready } = start()
    vi.advanceTimersByTime(60)
    expect(fake.waits).toEqual([])
    vi.advanceTimersByTime(200)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("draws the first frame even while hidden, so the crossing never finds an empty sky", () => {
    const { ready } = start({ isHidden: () => true })
    vi.advanceTimersByTime(12)
    expect(onScreen()).toHaveLength(1)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("reports a failure once, and never as ready, when nothing compiles", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    fake.outcome.valid = () => false
    const { ready, failed } = start()
    vi.advanceTimersByTime(1000)
    expect(failed).toHaveBeenCalledTimes(1)
    expect(ready).not.toHaveBeenCalled()
    expect(fake.draws).toHaveLength(0)
  })

  it("fails instead of waiting forever when the context is lost while compiling", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    fake.outcome.linked = false
    const { failed } = start()
    vi.advanceTimersByTime(50)
    fake.outcome.lost = true
    vi.advanceTimersByTime(50)
    expect(failed).toHaveBeenCalledTimes(1)
  })

  it("returns null without WebGL2", () => {
    const canvas = document.createElement("canvas")
    vi.spyOn(canvas, "getContext").mockReturnValue(null)
    const none = { getParams: () => resolveSkyParams(), getAnchors: () => [], isHidden: () => false }
    const rest = { canDropSparkle: () => true, onLayerShift: () => {}, onReady: () => {}, onFailed: () => {} }
    expect(createSkyRenderer(canvas, document.createElement("div"), { ...none, ...rest })).toBeNull()
  })
})

describe("pausing and stopping", () => {
  it("paints nothing while hidden and wakes when shown", () => {
    let hidden = true
    fake.outcome.gpuMs = 0
    start({ isHidden: () => hidden })
    // Past the first frame and the timing sample.
    vi.advanceTimersByTime(2000)
    const idle = onScreen().length
    vi.advanceTimersByTime(2000)
    expect(onScreen().length).toBe(idle)
    hidden = false
    vi.advanceTimersByTime(40)
    expect(onScreen().length).toBeGreaterThan(idle)
  })

  it("releases every GL object it made, also when stopped in the middle of compiling", () => {
    for (const linked of [true, false]) {
      fake = fakeGl()
      fake.outcome.linked = linked
      const { renderer } = start({ isHidden: () => true })
      vi.advanceTimersByTime(linked ? 25 : 200)
      renderer!.stop()
      running = null
      const drawn = fake.draws.length
      vi.advanceTimersByTime(1000)
      expect(fake.draws.length).toBe(drawn)
      for (const [kind, n] of Object.entries(fake.alive)) expect(n, `${kind} linked=${linked}`).toBe(0)
    }
  })

  it("stops the loop when the context is lost", () => {
    const { canvas } = start()
    vi.advanceTimersByTime(200)
    const lost = new Event("webglcontextlost", { cancelable: true })
    canvas.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    const drawn = fake.draws.length
    vi.advanceTimersByTime(500)
    expect(fake.draws.length).toBe(drawn)
  })

  it("under reduced motion paints on demand only, at full scale", () => {
    reduced = true
    const { renderer, canvas } = start()
    vi.advanceTimersByTime(3000)
    expect(onScreen()).toHaveLength(1)
    renderer!.focus(null)
    renderer!.pulse(0.5, 0.5)
    expect(onScreen()).toHaveLength(3)
    expect(canvas.width).toBe(1200)
  })
})

describe("adapting to a slow device", () => {
  /** Runs frames by hand, as far apart as `interval` says at that moment. */
  function frameByFrame(count: number, interval: () => number) {
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => queue.push(cb))
    vi.stubGlobal("cancelAnimationFrame", () => {
      queue.length = 0
    })
    return () => {
      for (let i = 0; i < count; i++) {
        vi.advanceTimersByTime(interval())
        const due = queue.splice(0)
        due.forEach((cb) => cb(performance.now()))
      }
    }
  }

  it("lowers the resolution after sustained slow frames, repainting in the same frame, and keeps the cell grid", () => {
    let canvas: HTMLCanvasElement | null = null
    // What a device limited by its pixels does: fewer of them, faster frames.
    const frames = frameByFrame(60, () => (canvas && canvas.width < 1200 ? 20 : 80))
    canvas = start().canvas
    frames()
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(400)
    // The canvas keeps its size on the page and the gas its cells.
    expect(offScreen().every((d) => d.width === 201 && d.height === 101)).toBe(true)
    // Every frame drew exactly once: no cleared canvas was ever shown.
    const times = onScreen().map((d) => d.at)
    expect(new Set(times).size).toBe(times.length)
  })

  it("gives the full look back when fewer pixels do not make it faster", () => {
    const frames = frameByFrame(60, () => 80)
    const { canvas } = start()
    frames()
    expect(canvas.width).toBe(1200)
  })

  it("starts lower when the hidden sample behind the portal was slow, and at full scale when it was fast", () => {
    fake.outcome.gpuMs = 25
    const slow = start({ isHidden: () => true })
    vi.advanceTimersByTime(2000)
    expect(slow.canvas.width).toBe(800)
    slow.renderer!.stop()
    fake = fakeGl()
    fake.outcome.gpuMs = 2
    const fast = start({ isHidden: () => true })
    vi.advanceTimersByTime(2000)
    expect(fast.canvas.width).toBe(1200)
    expect(fake.alive.sync ?? 0).toBe(0)
  })
})
