import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSkyRenderer, type SkyRenderer, type SkyRendererOptions } from "./create-sky-renderer"
import { fakeCanvas, fakeGl, type FakeGl } from "./fake-gl"
import { COMET_EVERY_S } from "./comets"
import { GALAXIES, galaxyUnit } from "./galaxies"
import { planetsOf } from "./planets"
import { resolveSkyParams } from "./sky-params"

const GAS_CALL = "= gasAt("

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
  const params = resolveSkyParams()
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

describe("a shot through the sky", () => {
  const parts = () => fake.uniforms.uPartCount?.[0]

  it("parts the dust along its way, for about a second and a half, and asks the shader for nothing otherwise", () => {
    const { renderer } = start()
    vi.advanceTimersByTime(100)
    expect(parts()).toBe(0)
    renderer!.part({ x: 200, y: 100 }, { x: 700, y: 400 }, 0.5)
    vi.advanceTimersByTime(50)
    expect(parts()).toBe(1)
    // Places of the sky: y up.
    expect(fake.uniforms.uPart.slice(0, 4)).toEqual([200, 500, 700, 200])
    expect(fake.uniforms.uPartAt[1]).toBeCloseTo(0.5)
    vi.advanceTimersByTime(1700)
    expect(parts()).toBe(0)
  })

  it("belongs to the sky that is there, also once it has been moved", () => {
    const { renderer } = start({ getPan: () => ({ x: 60, y: -30 }) })
    vi.advanceTimersByTime(100)
    renderer!.part({ x: 200, y: 100 }, { x: 700, y: 100 }, 0.5)
    vi.advanceTimersByTime(50)
    expect(fake.uniforms.uPart.slice(0, 4)).toEqual([140, 470, 640, 470])
  })

  it("answers with the loose stars beside it, on the screen, and never keeps more ways than it can draw", () => {
    const { renderer } = start()
    vi.advanceTimersByTime(100)
    const stars = renderer!.part({ x: 0, y: 300 }, { x: 1200, y: 300 }, 0.5)
    // Few: the void between the galaxies is clean.
    expect(stars.length).toBeGreaterThan(1)
    for (const { y } of stars) expect(Math.abs(y - 300)).toBeLessThan(18)
    for (let i = 0; i < 30; i++) renderer!.part({ x: 0, y: 10 * i }, { x: 1200, y: 10 * i }, 0.5)
    vi.advanceTimersByTime(50)
    expect(parts()).toBe(10)
  })

  it("does nothing with less motion", () => {
    reduced = true
    const { renderer } = start()
    vi.advanceTimersByTime(100)
    expect(renderer!.part({ x: 0, y: 300 }, { x: 1200, y: 300 }, 0.5)).toEqual([])
    expect(parts()).toBe(0)
  })

  it("a star that is reached sends a small ring through the gas, and the hand stays where it was", () => {
    const { renderer } = start()
    vi.advanceTimersByTime(100)
    const hand = fake.uniforms.uPointer
    renderer!.ring({ x: 300, y: 200 })
    vi.advanceTimersByTime(17)
    expect(fake.uniforms.uRipple.slice(0, 2)).toEqual([300, 400])
    expect(fake.uniforms.uRipple[3]).toBeGreaterThan(0)
    expect(fake.uniforms.uRipple[3]).toBeLessThan(0.6)
    expect(fake.uniforms.uPointer).toEqual(hand)
  })
})

describe("the two passes", () => {
  it("draws the gas once per cell off screen, then the screen, which never works it out", () => {
    start()
    vi.advanceTimersByTime(100)
    const [cells, screen] = fake.draws
    expect(cells).toMatchObject({ offscreen: true, width: 204, height: 104 })
    expect(cells.fragment).toContain(GAS_CALL)
    expect(screen).toMatchObject({ offscreen: false, width: 1200, height: 600 })
    expect(screen.fragment).not.toContain("spiral(")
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
    expect(fake.textures.at(-1)).toEqual({ width: 104, height: 154 })
    expect(onScreen().length).toBe(before + 1)
    expect(offScreen().at(-1)).toMatchObject({ width: 104, height: 154 })
  })

  it("keeps the single pass when the off-screen target cannot be drawn", () => {
    fake.outcome.framebuffer = false
    const { ready } = start()
    vi.advanceTimersByTime(100)
    expect(fake.compiled).toHaveLength(1)
    expect(offScreen()).toHaveLength(0)
    expect(onScreen()[0].fragment).toContain(GAS_CALL)
    expect(fake.alive.framebuffer).toBe(0)
    expect(fake.alive.texture).toBe(0)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("falls back to the single pass when a driver rejects the two programs", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    fake.outcome.valid = (fragment) => !fragment.includes("uCells")
    const { ready, failed } = start()
    vi.advanceTimersByTime(200)
    expect(onScreen()[0].fragment).toContain(GAS_CALL)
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
    expect(offScreen().every((d) => d.width === 204 && d.height === 104)).toBe(true)
    // Every frame drew exactly once: no cleared canvas was ever shown.
    const times = onScreen().map((d) => d.at)
    expect(new Set(times).size).toBe(times.length)
  })

  it("says when it had to lower itself, for what shares the device with it to do the same, and when it is over", () => {
    let canvas: HTMLCanvasElement | null = null
    const onQuality = vi.fn()
    let ms = 80
    const frames = frameByFrame(60, () => (canvas && canvas.width < 1200 ? 20 : ms))
    canvas = start({ onQuality }).canvas
    frames()
    expect(onQuality.mock.calls.at(-1)).toEqual([2])
    ms = 16
    for (let i = 0; i < 30; i++) frames()
    expect(onQuality.mock.calls.at(-1)).toEqual([0])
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

describe("the pan", () => {
  const RIGHT = { pointerId: 1, pointerType: "mouse", button: 0, bubbles: true }
  const press = (stage: HTMLElement, type: string, x: number, y: number, over: PointerEventInit = {}) =>
    stage.dispatchEvent(new PointerEvent(type, { ...RIGHT, clientX: x, clientY: y, ...over }))
  /** The canvas fills a screen of 1200 x 600, at its corner. */
  const placed = (canvas: HTMLCanvasElement) =>
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 1200, height: 600 } as DOMRect)
  const sparks = () => fake.uniforms.uSparkCount![0]!
  const spark = (i: number) => fake.uniforms.uSpark!.slice(i * 4, i * 4 + 2)

  it("moves the picture under the same grid of texels: whole buffer pixels, no texel more, no draw more", () => {
    let pan = { x: 0, y: 0 }
    const { shift } = start({ getPan: () => pan })
    vi.advanceTimersByTime(100)
    expect(fake.uniforms.uPan).toEqual([0, 0])
    expect(fake.uniforms.uCellFrom).toEqual([-2, -2])
    const [frames, textures] = [onScreen().length, fake.textures.length]
    pan = { x: 100.4, y: -51.3 }
    vi.advanceTimersByTime(16)
    // y up in the shader, y down for the labels, which get the very same step.
    expect(fake.uniforms.uPan).toEqual([100, 51])
    expect(fake.uniforms.uCellFrom).toEqual([-18, -10])
    expect(shift.mock.lastCall![2]).toEqual({ x: 100, y: -51 })
    expect(onScreen()).toHaveLength(frames + 1)
    expect(offScreen()).toHaveLength(frames + 1)
    expect(fake.textures).toHaveLength(textures)
  })

  it("hangs a sparkle when a press ends as a tap, on the place of the sky that is there", () => {
    const { stage, canvas } = start({ getPan: () => ({ x: 120, y: 60 }) })
    placed(canvas)
    vi.advanceTimersByTime(50)
    const before = sparks()
    press(stage, "pointerdown", 600, 300)
    vi.advanceTimersByTime(20)
    expect(sparks()).toBe(before)
    press(stage, "pointerup", 602, 300)
    vi.advanceTimersByTime(20)
    expect(sparks()).toBe(before + 1)
    // 602 px across and 300 up on the screen, less the pan (120 right, 60 down).
    expect(spark(before).map(Math.round)).toEqual([482, 360])
    expect(fake.uniforms.uRipple!.slice(0, 2).map(Math.round)).toEqual([482, 360])
  })

  it("hangs nothing when the press was a drag, even one that came back, or when it was cancelled", () => {
    const { stage, canvas } = start({ getPan: () => ({ x: 0, y: 0 }) })
    placed(canvas)
    vi.advanceTimersByTime(50)
    const before = sparks()
    press(stage, "pointerdown", 600, 300)
    press(stage, "pointermove", 640, 300)
    press(stage, "pointermove", 600, 300)
    press(stage, "pointerup", 600, 300)
    press(stage, "pointerdown", 600, 300)
    press(stage, "pointercancel", 600, 300)
    press(stage, "pointerup", 600, 300)
    vi.advanceTimersByTime(20)
    expect(sparks()).toBe(before)
  })

  it("still hangs it on the press itself in a sky that does not pan", () => {
    const { stage, canvas } = start()
    placed(canvas)
    vi.advanceTimersByTime(50)
    const before = sparks()
    press(stage, "pointerdown", 600, 300)
    vi.advanceTimersByTime(20)
    expect(sparks()).toBe(before + 1)
  })

  it("does not lean the sky under a finger, which would slide the stars away from it; the gas still follows it", () => {
    const { stage, canvas } = start({ getPan: () => ({ x: 0, y: 0 }) })
    placed(canvas)
    vi.advanceTimersByTime(500)
    const idle = fake.uniforms.uLook![0]!
    press(stage, "pointermove", 1190, 300, { pointerType: "touch" })
    vi.advanceTimersByTime(600)
    expect(Math.abs(fake.uniforms.uLook![0]! - idle)).toBeLessThan(0.2)
    expect(fake.uniforms.uPointer![0]).toBeGreaterThan(1000)
    press(stage, "pointermove", 1190, 300)
    vi.advanceTimersByTime(600)
    expect(fake.uniforms.uLook![0]).toBeGreaterThan(0.8)
  })

  /** What the shader is told, back on the screen. */
  const seen = (name: string, i = 0) => [0, 1].map((k) => Number((fake.uniforms[name]![i * 4 + k]! + fake.uniforms.uPan![k]!).toFixed(3)))
  const WORLD = { x: 3120, y: 1560 }
  const ANCHORS = [{ x: 0.2, y: 0.7, tint: 0 }, { x: 0.75, y: 0.45, tint: 1 }]

  it("hangs the stars, the planet and the memory star at their copy nearest to the view, anywhere in the world", () => {
    let pan = { x: 0, y: 0 }
    const { renderer } = start({ getPan: () => pan, getAnchors: () => ANCHORS })
    renderer!.orb({ x: 300, y: 200, radius: 40, energy: 1, color: [1, 1, 1], fringe: 0, peek: 0, lens: 20 })
    vi.advanceTimersByTime(50)
    const all = () => [seen("uSpark", 0), seen("uSpark", 1), seen("uPlanet"), seen("uOrb")]
    const rest = all()
    expect(rest[0]).toEqual([240, 420])
    expect(rest[3]).toEqual([300, 400])
    for (const [x, y] of [[1, 0], [0, -1], [-3, 2], [41, -77], [100_000, -100_000]] as const) {
      pan = { x: x * WORLD.x, y: y * WORLD.y }
      vi.advanceTimersByTime(17)
      expect(all()).toEqual(rest)
      // Near the origin it counts from, whatever the way there.
      expect(Math.max(...fake.uniforms.uPan!.map(Math.abs))).toBeLessThanOrEqual(1536)
      expect(fake.uniforms.uWorldAt!.every((v) => v >= 0 && v < 1)).toBe(true)
    }
    // Across the seam: half a world to the right, the star of the left is coming in from the right.
    pan = { x: -1900, y: 0 }
    vi.advanceTimersByTime(17)
    expect(seen("uSpark", 0)).toEqual([240 - 1900 + WORLD.x, 420])
    expect(seen("uSpark", 1)).toEqual([900 - 1900, 270].map((v, k) => (k === 0 ? v + WORLD.x : v)))
  })

  it("goes on across an origin with nothing moved on the screen", () => {
    let pan = { x: -1535, y: 0 }
    const { renderer } = start({ getPan: () => pan, getAnchors: () => ANCHORS })
    vi.advanceTimersByTime(50)
    renderer!.ring({ x: 700, y: 100 })
    renderer!.part({ x: 200, y: 100 }, { x: 700, y: 400 }, 2)
    vi.advanceTimersByTime(17)
    const [way, ripple, star] = [seen("uPart"), seen("uRipple"), seen("uSpark")]
    const origin = [...fake.uniforms.uFarCell!]
    pan = { x: -1538, y: 0 }
    vi.advanceTimersByTime(17)
    expect(fake.uniforms.uFarCell).not.toEqual(origin)
    expect(seen("uPart")).toEqual([way[0]! - 3, way[1]])
    expect(seen("uRipple")[0]).toBeCloseTo(ripple[0]! - 3, 3)
    expect(seen("uSpark")).toEqual([star[0]! - 3, star[1]])
  })

  it("a sky that never moves tells the shader it is where it starts", () => {
    start({ getAnchors: () => ANCHORS })
    vi.advanceTimersByTime(50)
    expect([...fake.uniforms.uFarCell!]).toEqual([0, 0])
    expect(fake.uniforms.uWorldAt!.map((v) => Number(v.toFixed(4)))).toEqual([Number((0.8 / 2.6).toFixed(4)), Number((0.8 / 2.6).toFixed(4))])
  })

  it("aims the light at a place of the sky, and keeps it there as the sky moves: the star there stays lit, the gas untouched", () => {
    let pan = { x: 0, y: 0 }
    const { renderer } = start({ getPan: () => pan, getAnchors: () => [{ x: 0.5, y: 0.5, tint: 0 }] })
    vi.advanceTimersByTime(50)
    const lit = () => fake.uniforms.uSparkB![2]!
    renderer!.aim(0.5, 0.5)
    vi.advanceTimersByTime(1500)
    expect(lit()).toBeGreaterThan(0.8)
    pan = { x: -200, y: 0 }
    vi.advanceTimersByTime(1500)
    expect(lit()).toBeGreaterThan(0.8)
    expect(fake.uniforms.uStir).toEqual([0, 0, 0])
  })

  it("under reduced motion draws one frame for however many moves came before it, and none by itself", () => {
    reduced = true
    let pan = { x: 0, y: 0 }
    const { renderer } = start({ getPan: () => pan })
    vi.advanceTimersByTime(1000)
    const before = onScreen().length
    for (let i = 1; i <= 5; i++) {
      pan = { x: i * 10, y: 0 }
      renderer!.moved()
    }
    vi.advanceTimersByTime(1000)
    expect(onScreen()).toHaveLength(before + 1)
    expect(fake.uniforms.uPan).toEqual([50, 0])
  })

  it("under reduced motion never leans by itself: a hand that rests, or goes, leaves the sky as it was", () => {
    reduced = true
    let pan = { x: 0, y: 0 }
    const { renderer, stage, canvas } = start({ getPan: () => pan })
    placed(canvas)
    vi.advanceTimersByTime(50)
    press(stage, "pointermove", 1100, 300)
    const look = () => {
      pan = { x: pan.x + 10, y: 0 }
      renderer!.moved()
      vi.advanceTimersByTime(20)
      return fake.uniforms.uLook![0]
    }
    const leaned = look()
    vi.advanceTimersByTime(8000)
    expect(look()).toBe(leaned)
    stage.dispatchEvent(new PointerEvent("pointerleave"))
    expect(look()).toBe(leaned)
  })

  it("with the loop running, being told it moved draws nothing more", () => {
    const { renderer } = start({ getPan: () => ({ x: 0, y: 0 }) })
    vi.advanceTimersByTime(100)
    const before = onScreen().length
    renderer!.moved()
    renderer!.moved()
    vi.advanceTimersByTime(160)
    expect(onScreen().length - before).toBeLessThanOrEqual(10)
  })
})

describe("the hand on the gas", () => {
  const stirred = (over: Partial<SkyRendererOptions> = {}) => {
    const sky = start(over)
    sky.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 600)
    vi.advanceTimersByTime(100)
    for (let i = 0; i <= 20; i++) {
      sky.stage.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 + i * 15, clientY: 300, bubbles: true }))
      vi.advanceTimersByTime(16)
    }
    return sky
  }

  it("stirs it while it moves, dragging it its way, and lets it be a second after it stops", () => {
    stirred()
    expect(fake.uniforms.uStir[0]).toBeGreaterThan(20)
    expect(fake.uniforms.uStir[2]).toBeGreaterThan(0.5)
    vi.advanceTimersByTime(1300)
    expect(fake.uniforms.uStir[2]).toBeLessThan(0.05)
    expect(Math.abs(fake.uniforms.uStir[0])).toBeLessThan(3)
    // The ring it left is where it stopped, 500 px across and 300 up.
    expect(fake.uniforms.uRing[0]).toBeGreaterThan(400)
    expect(fake.uniforms.uRing[0]).toBeLessThanOrEqual(500)
    expect(fake.uniforms.uRing[1]).toBeCloseTo(300)
  })

  it("is a place of the sky: moved with the sky under it, it does not stir", () => {
    let pan = { x: 0, y: 0 }
    const { stage, canvas } = start({ getPan: () => pan })
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 600)
    vi.advanceTimersByTime(100)
    for (let i = 0; i <= 20; i++) {
      pan = { x: i * 15, y: 0 }
      stage.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 + i * 15, clientY: 300, bubbles: true }))
      vi.advanceTimersByTime(16)
    }
    expect(fake.uniforms.uStir[2]).toBeLessThan(0.1)
  })

  it("lies where it was left when the shader counts from another origin", () => {
    let pan = { x: -1535, y: 0 }
    stirred({ getPan: () => pan })
    vi.advanceTimersByTime(600)
    const onScreen = (name: string) => fake.uniforms[name]![0]! + fake.uniforms.uPan![0]!
    const [ring, hand, origin] = [onScreen("uRing"), onScreen("uPointer"), fake.uniforms.uFarCell![0]]
    expect(ring).toBeGreaterThan(200)
    expect(hand).toBeCloseTo(500, 0)
    pan = { x: -1538, y: 0 }
    vi.advanceTimersByTime(17)
    expect(fake.uniforms.uFarCell![0]).not.toBe(origin)
    expect(onScreen("uRing")).toBeCloseTo(ring - 3, 3)
    expect(Math.abs(onScreen("uPointer") - hand)).toBeLessThan(4)
  })

  it("is still under reduced motion", () => {
    reduced = true
    const { renderer } = stirred()
    renderer?.moved()
    vi.advanceTimersByTime(50)
    expect(fake.uniforms.uStir).toEqual([0, 0, 0])
  })
})

describe("what hangs in the sky", () => {
  const four = (name: string) => Array.from({ length: fake.uniforms[name]!.length / 4 }, (_, i) => fake.uniforms[name]!.slice(i * 4, i * 4 + 4))
  const SIZE = { width: 1200, height: 600 }

  it("tells the shader of every galaxy and planet, and which of them are not in the view, to leave them out", () => {
    let pan = { x: 0, y: 0 }
    start({ getPan: () => pan })
    vi.advanceTimersByTime(100)
    expect(four("uGalaxy")).toHaveLength(GALAXIES.length)
    expect(four("uGalaxy")[0]!.map(Math.round)).toEqual([GALAXIES[0]!.x * 1200, GALAXIES[0]!.y * 600, Math.round(GALAXIES[0]!.radius * galaxyUnit(SIZE)), 1])
    const planets = planetsOf(SIZE)
    const shown = () => planets.filter((_, i) => four("uPlanet")[i]![3]! > 0).map((p) => p.id)
    expect(shown()).toEqual(["planet", "ringed", "marble"])
    expect(four("uPlanet")[0]!.slice(0, 3).map(Math.round)).toEqual([1044, 120, 42])
    // A screen to the left, others come in.
    pan = { x: 1200, y: 0 }
    vi.advanceTimersByTime(17)
    expect(shown()).toContain("giant")
    expect(shown()).not.toContain("planet")
  })

  it("makes room for a name on the side it is, and goes over to the other side without a jump", () => {
    let names = [{ left: 0, right: 120 }]
    start({ getAnchors: () => [{ x: 0.5, y: 0.5, tint: 0 }], getNames: () => names })
    vi.advanceTimersByTime(100)
    expect(fake.uniforms.uName!.slice(0, 2)).toEqual([0, 120])
    names = [{ left: 120, right: 0 }]
    vi.advanceTimersByTime(34)
    expect(fake.uniforms.uName![0]).toBeGreaterThan(0)
    expect(fake.uniforms.uName![0]).toBeLessThan(60)
    vi.advanceTimersByTime(1500)
    expect(fake.uniforms.uName![0]).toBeCloseTo(120, 0)
  })

  it("lets a comet fall now and then, in the sky and not on the screen, and none with less motion", () => {
    const lit = () => {
      let [most, at] = [0, Number.NaN]
      for (let t = 0; t < COMET_EVERY_S * 1000; t += 100) {
        vi.advanceTimersByTime(100)
        if (fake.uniforms.uComet![3]! > most) [most, at] = [fake.uniforms.uComet![3]!, fake.uniforms.uComet![0]!]
      }
      return { most, at }
    }
    let pan = { x: 0, y: 0 }
    start({ getPan: () => pan })
    expect(lit().most).toBeGreaterThan(0.8)
    pan = { x: 0, y: 0 }
    running!.stop()
    reduced = true
    fake = fakeGl()
    start()
    vi.advanceTimersByTime(3000)
    expect(fake.uniforms.uComet![3]).toBe(0)
  })
})
