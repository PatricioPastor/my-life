import { describe, expect, it } from "vitest"
import { restAt, STEP_S } from "../flight/flight"
import { createChance, createTrail } from "./emitters"
import { createPool, KINDS, lineGlyph, PARTICLE_GLYPHS, TRAIL_SLOTS, type Pool } from "./particles"

const list = (pool: Pool) => {
  const out: { x: number; y: number; glyph: string; tone: string }[] = []
  pool.each((x, y, glyph, tone) => out.push({ x, y, glyph: PARTICLE_GLYPHS[glyph], tone: TRAIL_SLOTS[tone] }))
  return out
}
const NOZZLES = [{ x: -50, y: -10, dx: -1, dy: 0 }, { x: -50, y: 10, dx: -1, dy: 0 }]

describe("the particles", () => {
  it("never pass the pool's size: the oldest gives its place", () => {
    const pool = createPool(20)
    for (let i = 0; i < 500; i++) pool.emit("exhaust", i, 0, 0, 0, 1)
    expect(pool.alive).toBe(20)
    expect(list(pool).map((p) => p.x).sort((a, b) => a - b)[0]).toBe(480)
  })

  it("all die, and are gone in under a second and a half", () => {
    const pool = createPool(300)
    const trail = createTrail(pool, createChance(1))
    for (let i = 0; i < 3; i++) trail.bump(0, 0, 1, 0, 1)
    trail.muzzle(restAt(0, 0, 0), 0, 0, 1, 0)
    trail.brake({ ...restAt(0, 0, 0), vx: 300 }, 1, 100)
    expect(pool.alive).toBeGreaterThan(80)
    for (let t = 0; t < 1; t += STEP_S) pool.step(STEP_S, null)
    expect(pool.alive).toBe(0)
    expect(list(pool)).toEqual([])
  })

  it("every kind has characters and tones for its whole life", () => {
    for (const kind of KINDS) {
      const pool = createPool(1)
      pool.emit(kind, 0, 0, 40, 0, 0.5)
      while (pool.alive > 0) {
        for (const p of list(pool)) {
          expect(p.glyph).toBeTruthy()
          expect(p.tone).toBeTruthy()
        }
        pool.step(STEP_S, null)
      }
    }
  })

  it("a flame drags its next colour behind it, and what only sits there drags nothing", () => {
    const pool = createPool(4)
    pool.emit("exhaust", 0, 0, 300, 0, 0.5)
    pool.step(0.05, null)
    const [behind, head, ...rest] = list(pool)
    expect(rest).toEqual([])
    expect(head.x - behind.x).toBeGreaterThan(4)
    expect(head.x - behind.x).toBeLessThan(12)
    expect(TRAIL_SLOTS.indexOf(behind.tone as never)).toBeGreaterThanOrEqual(TRAIL_SLOTS.indexOf(head.tone as never))
    pool.clear()
    pool.emit("exhaust", 0, 0, 0, 0, 0.5)
    pool.emit("spark", 0, 0, 300, 0, 0.5)
    pool.step(0.05, null)
    expect(list(pool)).toHaveLength(2)
  })

  it("a line runs along its movement", () => {
    expect([lineGlyph(1, 0), lineGlyph(1, 1), lineGlyph(0, 1), lineGlyph(1, -1), lineGlyph(-1, 0), lineGlyph(-1, 1)]).toEqual(
      ["-", "\\", "|", "/", "-", "/"],
    )
  })

  it("nothing is left without a cause: a still ship leaves no trail", () => {
    const pool = createPool(200)
    const trail = createTrail(pool)
    for (let i = 0; i < 600; i++) trail.step(STEP_S, restAt(0, 0, 0), NOZZLES, 100)
    expect(pool.alive).toBe(0)
  })

  it("exhaust leaves from the engines, and more thrust is more of it", () => {
    const burn = (thrust: number) => {
      const pool = createPool(500)
      const trail = createTrail(pool)
      for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), thrust }, NOZZLES, 100)
      return pool
    }
    const [idle, full] = [burn(0.25), burn(1)]
    expect(full.alive).toBeGreaterThan(idle.alive * 3)
    for (const p of list(full)) {
      expect(p.x).toBeCloseTo(250, -1.2)
      expect(Math.abs(p.y - 200)).toBeLessThan(18)
    }
    full.step(0.1, null)
    expect(Math.max(...list(full).map((p) => p.x))).toBeLessThan(250)
  })

  it("boosted the exhaust is longer, thicker and hotter, and gone in under a second all the same", () => {
    const burn = (boost: number) => {
      const pool = createPool(600)
      const trail = createTrail(pool)
      for (let i = 0; i < 60; i++) {
        trail.step(STEP_S, { ...restAt(300, 200, 0), thrust: 1, boost }, NOZZLES, 100)
        pool.step(STEP_S, null)
      }
      const left = list(pool)
      const share = (tones: string[]) => left.filter((p) => tones.includes(p.tone)).length / left.length
      const far = Math.min(...left.map((p) => p.x))
      for (let t = 0; t < 0.99; t += STEP_S) pool.step(STEP_S, null)
      return { count: left.length, far, hot: share(["hot", "warm"]), after: pool.alive }
    }
    const [plain, fast] = [burn(0), burn(1)]
    expect(fast.count).toBeGreaterThan(plain.count * 1.2)
    expect(250 - fast.far).toBeGreaterThan((250 - plain.far) * 1.25)
    expect(fast.hot).toBeGreaterThan(plain.hot)
    expect([plain.after, fast.after]).toEqual([0, 0])
  })

  it("a drift throws sparks from the side it slides to, more the more it slips, and none from the other", () => {
    const slip = (slide: number) => {
      const pool = createPool(500)
      const trail = createTrail(pool)
      // The nose to the right, sliding down the screen: its right side.
      for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), slide, drift: 1 }, NOZZLES, 100)
      return list(pool)
    }
    const [little, much, other] = [slip(0.3), slip(0.8), slip(-0.8)]
    expect(little.length).toBeGreaterThan(3)
    expect(much.length).toBeGreaterThan(little.length * 2)
    expect(much.every((p) => p.y > 205)).toBe(true)
    expect(other.every((p) => p.y < 195)).toBe(true)
    expect(slip(0.02)).toEqual([])
  })

  it("in reverse it puffs ahead, from both sides of the nose, and the engines are out", () => {
    const pool = createPool(500)
    const trail = createTrail(pool)
    for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), thrust: -0.6 }, NOZZLES, 100)
    const born = list(pool)
    expect(born.length).toBeGreaterThan(8)
    expect(born.every((p) => p.x > 330)).toBe(true)
    expect(born.some((p) => p.y > 210) && born.some((p) => p.y < 190)).toBe(true)
  })

  it("a mote shaken off its place comes back to it, also when the sky moves meanwhile", () => {
    const pool = createPool(4)
    pool.emit("mote", 100, 100, 300, -200, 1.1)
    let far = 0
    for (let t = 0; t < 1; t += STEP_S) {
      if (Math.abs(t - 0.3) < STEP_S / 2) pool.slide(40, 10)
      pool.step(STEP_S, null)
      const [p] = list(pool)
      if (t < 0.29) far = Math.max(far, Math.hypot(p.x - 100, p.y - 100))
    }
    expect(far).toBeGreaterThan(18)
    const [p] = list(pool)
    expect(Math.hypot(p.x - 140, p.y - 110)).toBeLessThan(5)
  })

  it("a ring is drawn along its own round, not along its way out", () => {
    const pool = createPool(4)
    pool.emit("ring", 0, 0, 100, 0, 0.5)
    pool.emit("ring", 0, 0, 0, 100, 0.5)
    expect(list(pool).map((p) => p.glyph)).toEqual(["|", "-"])
  })

  it("dust appears along the way and parts as the ship passes", () => {
    const pool = createPool(200)
    const trail = createTrail(pool, createChance(3))
    const s = { ...restAt(0, 0, 0), vx: 300 }
    const spread: number[] = []
    for (let i = 0; i < 200; i++) {
      s.x += s.vx * STEP_S
      trail.step(STEP_S, s, [], 100)
      if (i === 20) spread.push(Math.max(...list(pool).map((p) => Math.abs(p.y))))
      pool.step(STEP_S, { x: s.x, y: s.y, speed: 1 })
    }
    const behind = list(pool).filter((p) => p.x < s.x)
    expect(behind.length).toBeGreaterThan(3)
    expect(Math.max(...behind.map((p) => Math.abs(p.y)))).toBeGreaterThan(spread[0])
  })

  it("the same flight leaves the same trail", () => {
    const once = () => {
      const pool = createPool(100)
      createTrail(pool).bump(0, 0, 0, 1, 1)
      return list(pool)
    }
    expect(once()).toEqual(once())
  })
})
