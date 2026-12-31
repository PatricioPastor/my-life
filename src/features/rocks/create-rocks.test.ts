import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createRocks, type RockEvent, type Rocks, type RocksOptions, type SeenRock } from "./create-rocks"
import { isKeptOut, type KeepOut } from "./drift"

const VIEW = { width: 1440, height: 900 }
const WORLD = { width: 3744, height: 1980 }
const PHONE = { view: { width: 390, height: 844 }, world: { width: 1014, height: 2194 } }

let drawImage: ReturnType<typeof vi.fn>
let made: HTMLCanvasElement[]
let host: HTMLElement
let rocks: Rocks
let now: number
let events: RockEvent[]
let play: ReturnType<typeof vi.fn>
const offset = { x: 0, y: 0 }

const create = (options: RocksOptions = {}, room = { view: VIEW, world: WORLD }) => {
  rocks = createRocks(host, { seed: 4, sound: { play } as never, onEvent: (e) => events.push({ ...e }), ...options })
  rocks.resize({ ...room, dpr: 1 })
  return rocks
}
/** Runs frames; says whether the last one asked for another. */
const run = (seconds: number, hz = 60) => {
  let more = false
  for (let i = 0; i < Math.round(seconds * hz); i++) more = rocks.frame((now += 1000 / hz), offset)
  return more
}
/** Moves the sky until something of this kind is in the middle of the view. */
const find = (wanted: (r: SeenRock) => boolean = () => true): SeenRock => {
  for (let y = 0; y < WORLD.height; y += 300) {
    for (let x = 0; x < WORLD.width; x += 400) {
      offset.x = x
      offset.y = y
      run(1 / 60)
      const r = rocks.seen().find((r) => r.x > 250 && r.x < 1190 && r.y > 250 && r.y < 650 && wanted(r))
      if (r) return r
    }
  }
  throw new Error("no such rock")
}
const strike = (r: SeenRock) => rocks.hit(r.x, r.y, 800, 0)
const shown = () => made.filter((c) => c.isConnected && c.style.display !== "none").length

beforeEach(() => {
  now = 1000
  events = []
  made = []
  offset.x = offset.y = 0
  play = vi.fn()
  drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    if (!made.includes(this)) made.push(this)
    return new Proxy({}, { get: (_, key) => (key === "drawImage" ? drawImage : () => {}), set: () => true })
  } as never)
  host = document.createElement("div")
  document.body.append(host)
})
afterEach(() => {
  rocks?.dispose()
  host.remove()
  vi.restoreAllMocks()
})

describe("rocks in the sky", () => {
  it("are few, fewer on a phone, and the same for a seed", () => {
    create()
    const count = rocks.count
    expect(count).toBeGreaterThanOrEqual(6)
    expect(count).toBeLessThanOrEqual(9)
    run(0.1)
    const first = rocks.seen().map((r) => ({ ...r }))
    rocks.dispose()
    create()
    run(0.1)
    expect(rocks.seen()).toEqual(first)
    rocks.dispose()
    create({}, PHONE)
    expect(rocks.count).toBeLessThan(count)
    expect(rocks.count).toBeGreaterThanOrEqual(4)
  })

  it("come in sizes, from about 28 to 90 px", () => {
    create()
    const sizes = new Map<string, number>()
    for (let y = 0; y < WORLD.height; y += 300) {
      for (let x = 0; x < WORLD.width; x += 400) {
        Object.assign(offset, { x, y })
        run(1 / 60)
        for (const r of rocks.seen()) sizes.set(r.id, r.radius * 2)
      }
    }
    expect(sizes.size).toBe(rocks.count)
    expect(Math.min(...sizes.values())).toBeGreaterThanOrEqual(26)
    expect(Math.min(...sizes.values())).toBeLessThan(40)
    expect(Math.max(...sizes.values())).toBeGreaterThan(74)
    expect(Math.max(...sizes.values())).toBeLessThanOrEqual(92)
  })

  it("a world or fifty away it is the same sky, and it never jumps on the way", () => {
    create({ reduced: true })
    const r = { ...find() }
    const home = { ...offset }
    for (const laps of [1, -1, 50]) {
      offset.x = home.x + laps * WORLD.width
      offset.y = home.y - laps * WORLD.height
      run(1 / 60)
      const again = rocks.seen().find((s) => s.id === r.id)!
      expect(again.x).toBeCloseTo(r.x, 3)
      expect(again.y).toBeCloseTo(r.y, 3)
    }
    Object.assign(offset, home)
    let at = r.x
    for (let i = 0; i < 20; i++) {
      offset.x += 9
      run(1 / 60)
      const x = rocks.seen().find((s) => s.id === r.id)!.x
      expect(x - at).toBeCloseTo(9, 3)
      at = x
    }
  })

  it("costs nothing while none is in sight: nothing on the page, nothing drawn, no more frames", () => {
    create()
    let empty = false
    for (let y = 0; y < WORLD.height && !empty; y += 90) {
      for (let x = 0; x < WORLD.width && !empty; x += 130) {
        Object.assign(offset, { x, y })
        run(1 / 60)
        empty = rocks.seen().length === 0
      }
    }
    expect(empty).toBe(true)
    drawImage.mockClear()
    expect(run(0.4)).toBe(false)
    expect(shown()).toBe(0)
    expect(drawImage).not.toHaveBeenCalled()
  })

  it("turns slowly: its characters are chosen again a few times a second, not on every frame", () => {
    create()
    find()
    run(0.5)
    let pictures = 0
    for (let i = 0; i < 60; i++) {
      drawImage.mockClear()
      expect(run(1 / 60)).toBe(true)
      if (drawImage.mock.calls.length > 0) pictures++
    }
    expect(pictures).toBeGreaterThan(2)
    expect(pictures).toBeLessThan(36)
  })

  it("never enters what it has to leave free, in the sky or on the screen", () => {
    create()
    const boxes: KeepOut[] = [
      { left: 200, top: 150, right: 480, bottom: 330 }, { left: 700, top: 420, right: 980, bottom: 560 },
      { left: 2100, top: 900, right: 2500, bottom: 1200 }, { left: 40, top: 820, right: 500, bottom: 880, fixed: true },
    ]
    rocks.setKeepOut(boxes)
    run(1)
    for (let i = 0; i < 900; i++) {
      offset.x += 3
      offset.y += Math.sin(i / 40) * 3
      run(1 / 30, 30)
      for (const r of rocks.seen()) {
        if (r.fading) continue
        const at = { x: r.x - offset.x, y: r.y - offset.y, vx: 0, vy: 0, cruiseX: 0, cruiseY: 0, radius: r.radius }
        expect(isKeptOut(at, WORLD, boxes, offset)).toBe(false)
      }
    }
  })
})

describe("shooting at one", () => {
  it("empty sky is not a rock", () => {
    create()
    const r = find()
    expect(rocks.hit(r.x + r.radius * 1.6, r.y, 800, 0)).toBeNull()
    expect(events).toHaveLength(0)
  })

  it("the first hits crack it, push it and spin it; then it opens and is gone", () => {
    create()
    const r = find((r) => r.size === "small")
    const id = r.id
    const x = r.x
    expect(strike(r)).toBe("cracked")
    expect(play).toHaveBeenLastCalledWith("crack", expect.any(Number))
    drawImage.mockClear()
    run(0.25)
    expect(drawImage).toHaveBeenCalled()
    const after = rocks.seen().find((s) => s.id === id)!
    expect(after.state).toBe("cracked")
    expect(after.x - x).toBeGreaterThan(4)
    expect(strike(after)).toBe("opened")
    expect(play).toHaveBeenLastCalledWith("glass", expect.any(Number))
    expect(rocks.seen().some((s) => s.id === id)).toBe(false)
    expect(rocks.hit(after.x, after.y, 800, 0)).toBeNull()
    run(2.5)
    expect(play).toHaveBeenCalledWith("inward", expect.any(Number))
    expect(events.map((e) => e.type)).toEqual(["crack", "open"])
    expect(events[1]).toMatchObject({ id, x: expect.any(Number), y: expect.any(Number), radius: r.radius })
  })

  it("it comes back later, whole, and never where it can be seen to appear", () => {
    create()
    const r = find((r) => r.size === "small")
    const id = r.id
    strike(r)
    strike(r)
    let back: SeenRock | undefined
    const home = { ...offset }
    for (let i = 0; i < 60 && !back; i++) {
      run(1)
      expect(rocks.seen().some((s) => s.id === id)).toBe(false)
      if (i < 10) continue
      for (let y = 0; y < WORLD.height && !back; y += 300) {
        for (let x = 0; x < WORLD.width && !back; x += 400) {
          Object.assign(offset, { x, y })
          run(1 / 60)
          back = rocks.seen().find((s) => s.id === id)
        }
      }
      if (!back) Object.assign(offset, home)
    }
    expect(back?.state).toBe("whole")
  })

  it("a large one splits in two that drift apart, and each of them opens", () => {
    create()
    const r = find((r) => r.size === "large")
    const [x, y] = [r.x, r.y]
    expect([strike(r), strike(r), strike(r)]).toEqual(["cracked", "cracked", "split"])
    run(0.05)
    const halves = () => rocks.seen().filter((s) => s.size === "half")
    expect(halves()).toHaveLength(2)
    for (const h of halves()) expect(Math.hypot(h.x - x, h.y - y)).toBeLessThan(r.radius)
    const gap = () => Math.hypot(halves()[0].x - halves()[1].x, halves()[0].y - halves()[1].y)
    const before = gap()
    run(1.2)
    expect(gap()).toBeGreaterThan(before + 20)
    const [a] = halves()
    const id = a.id
    expect([strike(a), strike(a)]).toEqual(["cracked", "opened"])
    expect(halves().map((h) => h.id)).not.toContain(id)
    expect(halves()).toHaveLength(1)
  })

  it("what a hit needs is made before it is needed, a piece in each frame", () => {
    create()
    const r = find((r) => r.size === "large")
    run(0.5)
    let before = made.length
    strike(r)
    // A stage for its chips, and nothing else.
    expect(made.length).toBeLessThanOrEqual(before + 1)
    run(0.5)
    before = made.length
    strike(r)
    expect(strike(r)).toBe("split")
    expect(made.length).toBeLessThanOrEqual(before + 1)
  })

  it("hours of shooting take no more room than the first minutes", () => {
    create()
    const play = (rounds: number) => {
      for (let i = 0; i < rounds; i++) {
        Object.assign(offset, { x: (i * 431) % WORLD.width, y: (i * 277) % WORLD.height })
        run(1 / 30, 30)
        for (const r of [...rocks.seen()]) strike(r)
        run(0.3, 30)
      }
    }
    play(500)
    const [canvases, children] = [made.length, host.childElementCount]
    play(1500)
    expect(made.length).toBeLessThanOrEqual(canvases + 4)
    expect(host.childElementCount).toBeLessThanOrEqual(children + 4)
    expect(events.filter((e) => e.type === "open").length).toBeGreaterThan(20)
  }, 30_000)
})

describe("the nearest one", () => {
  const near = (x: number, y: number) => ({ ...rocks.nearest({ x, y })! })

  it("is told in sight or out of it, the short way round the world, wherever the sky has been moved to", () => {
    expect(create().nearest({ x: 0, y: 0 })).not.toBeNull()
    const r = find()
    expect(near(r.x + 5, r.y)).toEqual({ x: r.x, y: r.y, radius: r.radius })
    const from = { x: r.x + 40, y: r.y + 10 }
    // The sky goes on under it, half a world and more: it is told on the other side when that is nearer.
    offset.x += WORLD.width * 0.6
    run(1 / 60)
    const at = near(from.x, from.y)
    expect(Math.abs(at.x - from.x)).toBeLessThanOrEqual(WORLD.width / 2)
    expect(Math.abs(at.y - from.y)).toBeLessThanOrEqual(WORLD.height / 2)
    offset.x += WORLD.width * 0.4
    run(1 / 60)
    expect(near(from.x, from.y).x).toBeCloseTo(r.x, 0)
  })

  it("is another once that one is gone, and none before there is a sky", () => {
    create()
    const r = find((r) => r.size === "small")
    const at = { x: r.x, y: r.y }
    strike(r)
    strike(r)
    run(1 / 60)
    const next = near(at.x, at.y)
    expect(Math.hypot(next.x - at.x, next.y - at.y)).toBeGreaterThan(20)
    rocks.dispose()
    expect(rocks.nearest(at)).toBeNull()
  })
})

describe("the ship and a rock", () => {
  it("push each other softly", () => {
    create()
    const r = find((r) => r.size === "small")
    expect(rocks.touch({ x: r.x - 300, y: r.y, vx: 200, vy: 0, radius: 40 })).toBeNull()
    const bounce = rocks.touch({ x: r.x - r.radius - 30, y: r.y, vx: 200, vy: 0, radius: 40 })!
    expect(bounce.x).toBeLessThan(0)
    expect(Math.abs(bounce.y)).toBeLessThan(30)
    expect(Math.hypot(bounce.x, bounce.y)).toBeLessThan(200)
    const x = r.x
    run(0.4)
    expect(rocks.seen().find((s) => s.id === r.id)!.x - x).toBeGreaterThan(8)
    expect(rocks.seen().find((s) => s.id === r.id)!.state).toBe("whole")
  })
})

it("goes round something that does not move, instead of coming back at it", () => {
  create()
  const r = find((r) => r.size === "small")
  const id = r.id
  run(1)
  const [x, y] = [r.x, r.y]
  run(1)
  const pace = Math.hypot(r.x - x, r.y - y)
  const [ux, uy] = [(r.x - x) / pace, (r.y - y) / pace]
  // Right in its way.
  const wall = { x: r.x + ux * (r.radius + 41), y: r.y + uy * (r.radius + 41), vx: 0, vy: 0, radius: 40 }
  let touched = 0
  for (let i = 0; i < 60 * 40; i++) {
    run(1 / 60)
    if (rocks.touch(wall)) touched++
  }
  expect(touched).toBeGreaterThan(0)
  expect(touched).toBeLessThan(5)
  const now = rocks.seen().find((s) => s.id === id)
  if (now) expect(Math.hypot(now.x - wall.x, now.y - wall.y)).toBeGreaterThan(wall.radius + now.radius * 1.3)
})

describe("with less motion", () => {
  it("rocks are still and ask for nothing; one that is hit fades and leaves a ring", () => {
    create({ reduced: true })
    const r = find((r) => r.size === "small")
    const at = { ...r }
    drawImage.mockClear()
    expect(run(2)).toBe(false)
    expect(drawImage).not.toHaveBeenCalled()
    expect(rocks.seen().find((s) => s.id === at.id)).toMatchObject({ x: at.x, y: at.y })
    expect(strike(r)).toBe("cracked")
    run(1 / 60)
    expect(drawImage).toHaveBeenCalled()
    expect(strike(r)).toBe("opened")
    expect(run(0.1)).toBe(true)
    expect(run(0.6)).toBe(false)
  })
})

it("put away, there is nothing; disposed, nothing is left", () => {
  create()
  find()
  rocks.show(false)
  expect(run(0.2)).toBe(false)
  expect(shown()).toBe(0)
  expect(rocks.seen()).toHaveLength(0)
  rocks.show(true)
  expect(run(0.2)).toBe(true)
  expect(shown()).toBeGreaterThan(0)
  rocks.dispose()
  expect(host.childElementCount).toBe(0)
})

it("where there is no canvas there are no rocks, and nothing breaks", () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => null)
  create()
  expect(() => run(1)).not.toThrow()
})
