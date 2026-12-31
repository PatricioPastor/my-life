import { describe, expect, it } from "vitest"
import { advance, apart, isKeptOut, scatter, wrapped, type Drifter, type KeepOut } from "./drift"

const VIEW = { width: 1440, height: 900 }
const WORLD = { width: 3744, height: 1980 }
const RADII = [44, 42, 30, 27, 25, 17, 15, 14]
const STARS: KeepOut[] = [
  { left: 300, top: 200, right: 520, bottom: 330 },
  { left: 900, top: 120, right: 1080, bottom: 240 },
  { left: 1150, top: 560, right: 1390, bottom: 860 },
]
const rock = (over: Partial<Drifter> = {}): Drifter => ({ x: 200, y: 265, vx: 10, vy: 0, cruiseX: 10, cruiseY: 0, radius: 30, ...over })

describe("a world that comes around", () => {
  it("puts any place in one lap, however far it is", () => {
    expect(wrapped(5, 100)).toBe(5)
    expect(wrapped(-5, 100)).toBe(95)
    expect(wrapped(100_005, 100)).toBe(5)
    expect(wrapped(-100_005, 100, -50)).toBe(-5)
  })

  it("measures the short way round", () => {
    expect(apart(90, 10, 100)).toBe(20)
    expect(apart(10, 90, 100)).toBe(-20)
  })
})

describe("where rocks start", () => {
  const place = (seed: number) => scatter({ seed, world: WORLD, radii: RADII, keepOut: STARS })

  it("is the same for a seed and another for the next one", () => {
    expect(place(3)).toEqual(place(3))
    expect(place(3)).not.toEqual(place(4))
  })

  it("is spread over the whole world and out of everything that matters", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const all = place(seed)
      expect(all).toHaveLength(RADII.length)
      for (const [i, a] of all.entries()) {
        expect(isKeptOut(a, WORLD, STARS, { x: 0, y: 0 })).toBe(false)
        const speed = Math.hypot(a.cruiseX, a.cruiseY)
        expect(speed).toBeGreaterThan(2)
        expect(speed).toBeLessThan(16)
        for (const b of all.slice(i + 1)) {
          expect(Math.hypot(apart(a.x, b.x, WORLD.width), apart(a.y, b.y, WORLD.height))).toBeGreaterThan(a.radius + b.radius + 60)
        }
      }
    }
  })

  it("usually leaves one to three in sight, wherever the visitor is", () => {
    const counts: number[] = []
    for (let seed = 1; seed <= 20; seed++) {
      for (const d of [place(seed)]) {
        for (let i = 0; i < 12; i++) {
          const [ox, oy] = [i * 611, i * 377]
          counts.push(d.filter((r) => wrapped(r.x + ox, WORLD.width) < VIEW.width && wrapped(r.y + oy, WORLD.height) < VIEW.height).length)
        }
      }
    }
    expect(counts.reduce((a, b) => a + b, 0) / counts.length).toBeGreaterThan(0.8)
    expect(counts.filter((n) => n > 3).length / counts.length).toBeLessThan(0.12)
  })
})

describe("steering around what matters", () => {
  const run = (d: Drifter, boxes: readonly KeepOut[], seconds: number, each: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      expect(advance(d, 1 / 60, WORLD, boxes, { x: 0, y: 0 })).toBe(true)
      each()
    }
  }

  it("goes round a star and its name without ever touching them, and on along its way", () => {
    const d = rock({ y: 255, vx: 14, cruiseX: 14 })
    let widest = 0
    run(d, STARS, 45, () => {
      expect(isKeptOut(d, WORLD, STARS, { x: 0, y: 0 })).toBe(false)
      widest = Math.max(widest, Math.abs(d.y - 255))
    })
    expect(d.x).toBeGreaterThan(560)
    expect(widest).toBeGreaterThan(60)
    run(d, [], 12)
    expect(d.vx).toBeCloseTo(14, 1)
    expect(d.vy).toBeCloseTo(0, 1)
  })

  it("turns before it gets there: its path has no corners", () => {
    const d = rock({ y: 255, vx: 14, cruiseX: 14 })
    let before = { vx: d.vx, vy: d.vy }
    run(d, STARS, 40, () => {
      expect(Math.hypot(d.vx - before.vx, d.vy - before.vy)).toBeLessThan(1.2)
      before = { vx: d.vx, vy: d.vy }
    })
  })

  it("a rock that was pushed hard calms down to its own pace", () => {
    const d = rock({ x: 2000, y: 1500, vx: -160, vy: 90 })
    run(d, STARS, 12)
    expect(d.vx).toBeCloseTo(10, 0)
    expect(d.vy).toBeCloseTo(0, 0)
  })

  it("meets what belongs to the sky on the other side of the world too", () => {
    const edge: KeepOut[] = [{ left: -40, top: 200, right: 60, bottom: 330 }]
    const d = rock({ x: WORLD.width - 120, y: 260, vx: 14, cruiseX: 14 })
    run(d, edge, 20, () => expect(isKeptOut(d, WORLD, edge, { x: 0, y: 0 })).toBe(false))
  })

  it("a control stays on the screen: the sky moves and the rock is taken along by its side", () => {
    const control: KeepOut[] = [{ left: 600, top: 300, right: 800, bottom: 500, fixed: true }]
    const d = rock({ x: 500, y: 400, vx: 0, cruiseX: 0 })
    const offset = { x: 0, y: 0 }
    let at = d.x
    for (let i = 0; i < 240; i++) {
      offset.x += 4
      expect(advance(d, 1 / 60, WORLD, control, offset)).toBe(true)
      expect(isKeptOut(d, WORLD, control, offset)).toBe(false)
      const seen = wrapped(d.x + offset.x, WORLD.width, -400)
      expect(Math.abs(seen - at)).toBeLessThan(12)
      at = seen
    }
  })

  it("says so when there is no way out", () => {
    const wall: KeepOut[] = [{ left: -100, top: -100, right: 1500, bottom: 1000 }]
    expect(advance(rock(), 1 / 60, WORLD, wall, { x: 0, y: 0 })).toBe(false)
  })
})
