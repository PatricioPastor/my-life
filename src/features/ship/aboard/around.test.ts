import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { KeepOut } from "@/features/rocks"
import { createSkyPan } from "@/features/sky/pan-controller"
import { createAround, type Around, type AroundOptions } from "./around"

const VIEW = { width: 1440, height: 900 }
const WORLD = { x: 3744, y: 1980 }

let far: HTMLElement
let discs: HTMLElement
let pan: ReturnType<typeof createSkyPan>
let around: Around
let made: HTMLCanvasElement[]
let keepOut: KeepOut[]
let play: ReturnType<typeof vi.fn>
let bump: ReturnType<typeof vi.fn<AroundOptions["ship"]["bump"]>>
let ship: { x: number; y: number; vx: number; vy: number; visible: boolean }
let flown: boolean

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] })
  made = []
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    if (!made.includes(this)) made.push(this)
    return new Proxy({}, { get: () => () => {}, set: () => true })
  } as never)
  far = document.createElement("div")
  discs = document.createElement("div")
  document.body.append(far, discs)
  pan = createSkyPan()
  pan.resize(VIEW)
  keepOut = []
  play = vi.fn()
  bump = vi.fn()
  ship = { x: -500, y: -500, vx: 0, vy: 0, visible: true }
  flown = true
})
afterEach(() => {
  around?.dispose()
  far.remove()
  discs.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const create = (over: Partial<AroundOptions> = {}) => {
  around = createAround({
    rocksHost: far, warpHost: discs, sky: { pan, keepOut: () => keepOut }, sound: { play } as never, reduced: false, slow: false,
    ship: { frame: ship, size: () => 96, flown: () => flown, staying: () => 0, bump }, ...over,
  })
  return around
}
const run = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)
const drawn = (host: HTMLElement, part: string) => [...host.querySelectorAll<HTMLElement>(`[data-part=${part}]`)].filter((el) => el.style.display !== "none")
/** A canvas is centred on what it shows. */
const middle = ({ style }: HTMLElement) => {
  const [, x, y] = /translate3d\((-?[\d.e-]+)px, (-?[\d.e-]+)px/.exec(style.transform)!
  return { x: Number(x) + parseFloat(style.width) / 2, y: Number(y) + parseFloat(style.height) / 2 }
}
const rocks = () => drawn(far, "rock").map(middle)
const open = () => drawn(discs, "warp").map(middle)
/** Moves the sky until a rock is well inside the view. */
const find = () => {
  for (let y = 0; y < WORLD.y; y += 300) {
    for (let x = 0; x < WORLD.x; x += 400) {
      pan.follow({ x, y })
      run(0.05)
      const rock = rocks().find((r) => r.x > 300 && r.x < 1140 && r.y > 250 && r.y < 650)
      if (rock) return rock
    }
  }
  throw new Error("no rock")
}
const isIdle = (seconds = 1) => {
  run(0.1)
  const frames = vi.spyOn(window, "requestAnimationFrame")
  run(seconds)
  const idle = frames.mock.calls.length === 0
  frames.mockRestore()
  return idle
}

describe("the rocks", () => {
  it("float only while the sky is the view: elsewhere they stay as they were, with no frames, and go on after", () => {
    create()
    expect(isIdle()).toBe(true)
    expect(made).toHaveLength(0)
    around.setLive(true)
    find()
    run(1)
    const before = rocks()
    run(2)
    const moved = rocks()
    expect(moved).not.toEqual(before)
    around.setLive(false)
    expect(isIdle(30)).toBe(true)
    expect(rocks()).toEqual(moved)
    around.setLive(true)
    run(0.05)
    // From where they were, and not from where they would be by now.
    rocks().forEach((r, i) => expect(Math.hypot(r.x - moved[i]!.x, r.y - moved[i]!.y)).toBeLessThan(3))
    run(2)
    expect(rocks()).not.toEqual(moved)
  })

  it("go with the sky, and with less motion only then: still, they ask for no frames", () => {
    create({ reduced: true })
    around.setLive(true)
    const rock = find()
    expect(isIdle()).toBe(true)
    const { x, y } = pan.offset()
    pan.follow({ x: x - 60, y: y + 20 })
    run(0.05)
    expect(rocks().some((r) => Math.hypot(r.x - rock.x + 60, r.y - rock.y - 20) < 1.5)).toBe(true)
  })

  it("are in none of the places that are kept from them, nor when those change", () => {
    create()
    keepOut = [{ left: 0, top: 0, right: 1440, bottom: 900 }]
    around.setLive(true)
    run(1)
    expect(rocks()).toHaveLength(0)
    keepOut = []
    const rock = find()
    keepOut = [{ left: rock.x - 200, top: rock.y - 200, right: rock.x + 200, bottom: rock.y + 200, fixed: true }]
    run(1)
    for (const r of rocks()) expect(Math.abs(r.x - rock.x) > 200 || Math.abs(r.y - rock.y) > 200).toBe(true)
  })

  it("a new screen is a new room for them", () => {
    create()
    around.setLive(true)
    find()
    pan.resize({ width: 390, height: 844 })
    run(0.5)
    for (const r of rocks()) {
      expect(r.x).toBeLessThan(390 + 60)
      expect(r.y).toBeLessThan(844 + 60)
    }
  })

  it("answer a shot only where there is one, and only in the sky", () => {
    create()
    around.setLive(true)
    const { x, y } = find()
    expect(around.hit(x + 400, y + 400, 800, 0) && around.hit(x + 380, y - 390, 800, 0)).toBe(false)
    expect(around.hit(x, y, 800, 0)).toBe(true)
    expect(play).toHaveBeenLastCalledWith("crack", expect.any(Number))
    around.setLive(false)
    expect(around.hit(x, y, 800, 0)).toBe(false)
  })

  it("what happens to one is told, with where it was", () => {
    const onRock = vi.fn()
    create({ onRock })
    around.setLive(true)
    const { x, y } = find()
    for (let i = 0; i < 8; i++) around.hit(x, y, 1, 0)
    const [first, ...rest] = onRock.mock.calls.map(([event]) => event)
    expect(first).toMatchObject({ type: "crack", radius: expect.any(Number) })
    expect(Math.hypot(first.x - x, first.y - y)).toBeLessThan(2)
    expect(rest.some((e) => e.type === "open" || e.type === "split")).toBe(true)
    // Each one is its own: it can be kept.
    expect(rest[0]).not.toBe(first)
    expect(first.type).toBe("crack")
  })

  it("the one nearest to the ship is told only in the sky", () => {
    create()
    expect(around.nearestRock()).toBeNull()
    around.setLive(true)
    const { x, y } = find()
    Object.assign(ship, { x: x + 60, y })
    expect(Math.hypot(around.nearestRock()!.x - x, around.nearestRock()!.y - y)).toBeLessThan(2)
    around.setLive(false)
    expect(around.nearestRock()).toBeNull()
  })
})

describe("the ship against a rock", () => {
  it("flown it is pushed back, from where they touch; the knock is told once while they stay together", () => {
    create()
    around.setLive(true)
    const { x, y } = find()
    // Leaning on it, with the push held.
    Object.assign(ship, { x: x - 45, y, vx: 300, vy: 0 })
    run(0.2)
    const [[at, push, strength], ...rest] = bump.mock.calls
    expect(at.x).toBeCloseTo(ship.x + 38, -1)
    expect(push.x).toBeLessThan(-20)
    expect(strength).toBeGreaterThan(0)
    expect(strength).toBeLessThanOrEqual(1)
    expect(rest.length).toBeGreaterThan(0)
    expect(rest.every(([, , again]) => again === 0)).toBe(true)
    // What it was given is its own.
    expect(rest[0]![1]).not.toBe(push)
  })

  it("so fast that it was past the rock between two frames, it is met where they touched, and not let by", () => {
    create()
    around.setLive(true)
    const { x, y } = find()
    Object.assign(ship, { x: x + 62, y, vx: 7500, vy: 0 })
    run(0.02)
    expect(bump).toHaveBeenCalled()
    const [at, push, , from] = bump.mock.calls[0]!
    expect(from!.x).toBeLessThan(x)
    expect(Math.abs(from!.y - y)).toBeLessThan(3)
    expect(at.x).toBeGreaterThan(from!.x)
    expect(push.x).toBeLessThan(-20)
  })

  it("one that nobody flies pushes the rock and is not moved, and one out of sight touches nothing", () => {
    create()
    around.setLive(true)
    flown = false
    const { x, y } = find()
    ship.visible = false
    Object.assign(ship, { x: x - 45, y, vx: 300, vy: 0 })
    run(0.2)
    const near = () => Math.min(...rocks().map((r) => Math.hypot(r.x - x, r.y - y)))
    expect(near()).toBeLessThan(5)
    ship.visible = true
    run(0.4)
    expect(near()).toBeGreaterThan(8)
    expect(bump).not.toHaveBeenCalled()
  })

  it("with less motion the rock is still, and the ship meets it all the same", () => {
    create({ reduced: true })
    around.setLive(true)
    const { x, y } = find()
    expect(isIdle()).toBe(true)
    Object.assign(ship, { x: x - 45, y, vx: 300, vy: 0 })
    around.stirred()
    run(0.05)
    expect(bump).toHaveBeenCalled()
  })
})

describe("the discs", () => {
  it("open where they are told and follow that place; closed, they are nothing and ask for nothing", () => {
    create()
    const at = { x: 400, y: 300 }
    const shut = around.open("in", () => at)
    run(0.6)
    expect(open()).toHaveLength(1)
    expect(open()[0]!.x).toBeCloseTo(400, -1)
    at.x = 460
    run(0.1)
    expect(open()[0]!.x).toBeCloseTo(460, -1)
    shut()
    run(1.5)
    expect(open()).toHaveLength(0)
    expect(isIdle()).toBe(true)
    expect(play.mock.calls.map(([noise]) => noise)).toEqual(["tear", "seal"])
  })

  it("the way in and the way out are two; whoever opened one before cannot close what opened after", () => {
    create()
    const first = around.open("in", { x: 400, y: 300 })
    run(0.3)
    around.open("out", { x: 900, y: 500 })
    around.open("in", { x: 700, y: 200 })
    first()
    run(2)
    expect(open().map(({ x }) => Math.round(x / 10) * 10).sort()).toEqual([700, 900])
    around.close()
    run(1.5)
    expect(open()).toHaveLength(0)
  })

  it("cleared, both are gone at once", () => {
    create()
    around.open("in", { x: 400, y: 300 })
    around.open("out", { x: 900, y: 500 })
    run(0.4)
    around.clear()
    expect(open()).toHaveLength(0)
  })
})

it("a hidden tab stops everything, and it goes on from there", () => {
  let hidden = false
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden)
  create()
  around.setLive(true)
  find()
  const before = rocks()
  hidden = true
  document.dispatchEvent(new Event("visibilitychange"))
  expect(vi.getTimerCount()).toBe(0)
  run(60)
  hidden = false
  document.dispatchEvent(new Event("visibilitychange"))
  run(0.05)
  rocks().forEach((r, i) => expect(Math.hypot(r.x - before[i]!.x, r.y - before[i]!.y)).toBeLessThan(3))
  run(2)
  expect(rocks()).not.toEqual(before)
})

it("where no rock may be there are still discs, and all of it lets every press through", () => {
  create({ rocksHost: null })
  around.setLive(true)
  around.open("in", { x: 400, y: 300 })
  run(0.4)
  expect(open()).toHaveLength(1)
  around.dispose()
  create()
  around.setLive(true)
  find()
  around.open("in", { x: 400, y: 300 })
  run(0.4)
  for (const el of [...far.children, ...discs.children] as HTMLElement[]) {
    expect(el.getAttribute("aria-hidden")).toBe("true")
    expect(el.style.pointerEvents).toBe("none")
  }
})

it("leaves nothing behind", () => {
  create()
  around.setLive(true)
  find()
  around.open("in", { x: 400, y: 300 })
  around.open("out", { x: 900, y: 500 })
  run(0.4)
  around.dispose()
  expect(far.childElementCount + discs.childElementCount).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  pan.follow({ x: 9, y: 9 })
  document.dispatchEvent(new Event("visibilitychange"))
  expect(vi.getTimerCount()).toBe(0)
})
