import { describe, expect, it, vi } from "vitest"
import { STEP_S } from "../flight/flight"
import { createChance } from "../particles/emitters"
import { createPool, PARTICLE_GLYPHS, TRAIL_SLOTS } from "../particles/particles"
import { SHIP_IDS } from "../ships/catalog"
import { createTrigger, GUNS } from "./gun"
import { createShots, SHOTS, type Bell } from "./shots"

const run = (seconds: number, step: () => void) => {
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) step()
}

describe.each(SHIP_IDS)("the trigger of %s", (id) => {
  const count = (seconds: number, held: (t: number) => boolean) => {
    const trigger = createTrigger()
    const at: number[] = []
    let [t, was] = [0, false]
    run(seconds, () => {
      if (held(t) !== was) trigger.hold((was = held(t)))
      if (trigger.step(STEP_S, GUNS[id])) at.push(t)
      t += STEP_S
    })
    return at
  }

  it("a tap is one shot, however short, and holding is short bursts with a pause between them", () => {
    expect(count(1, (t) => t < 0.03)).toHaveLength(1)
    const trigger = createTrigger()
    trigger.hold(true)
    trigger.hold(false)
    expect(trigger.step(STEP_S, GUNS[id])).toBe(true)
    expect(trigger.busy).toBe(false)
    const at = count(3, () => true)
    const gaps = at.slice(1).map((t, i) => t - at[i])
    expect(at.length).toBeGreaterThan(8)
    expect(at.length / 3).toBeLessThan(8)
    expect(Math.max(...gaps)).toBeGreaterThan(Math.min(...gaps) * 1.8)
  })

  it("is no faster for a frantic hand", () => {
    expect(count(3, (t) => Math.floor(t / 0.02) % 2 === 0).length / 3).toBeLessThan(10)
  })
})

describe("the shots", () => {
  const fire = (bells: readonly Bell[] = [], loose: readonly { x: number; y: number }[] = [], over = {}) => {
    const pool = createPool(200)
    const rang: string[] = []
    const shots = createShots(pool, createChance(2))
    const flight = { x: 100, y: 100, dx: 1, dy: 0, vx: 0, vy: 0, ...over }
    shots.fire(GUNS.grillo, flight, { bells: () => bells, part: () => loose, rang: (bell) => rang.push(bell.id) })
    return { pool, shots, rang }
  }
  const heads = (shots: ReturnType<typeof createShots>) => {
    const out: { x: number; y: number }[] = []
    shots.each((x, y, glyph, tone) => {
      expect(PARTICLE_GLYPHS[glyph]).toBeTruthy()
      expect(TRAIL_SLOTS[tone]).toBeTruthy()
      out.push({ x, y })
    })
    return out
  }

  it("fly straight and die in under a second, and with none alive there is nothing to do", () => {
    const { shots } = fire()
    expect(shots.alive).toBe(1)
    run(0.2, () => shots.step(STEP_S))
    expect(Math.max(...heads(shots).map((p) => p.x))).toBeGreaterThan(200)
    expect(heads(shots).every((p) => Math.abs(p.y - 100) < 1)).toBe(true)
    run(0.8, () => shots.step(STEP_S))
    expect(shots.alive).toBe(0)
    expect(heads(shots)).toEqual([])
  })

  it("take the ship's speed with them", () => {
    const [still, moving] = [fire(), fire([], [], { vx: 300, vy: 80 })]
    for (const { shots } of [still, moving]) run(0.2, () => shots.step(STEP_S))
    const x = (s: typeof still) => Math.max(...heads(s.shots).map((p) => p.x))
    expect(x(moving) - x(still)).toBeCloseTo(60, 0)
    expect(Math.max(...heads(moving.shots).map((p) => p.y))).toBeCloseTo(116, 0)
  })

  it("ring what they reach, once, and end there; not what they were fired from inside of", () => {
    const star = { id: "now", x: 260, y: 104, radius: 20 }
    const { shots, rang, pool } = fire([star, { id: "under", x: 90, y: 100, radius: 40 }, { id: "beside", x: 200, y: 160, radius: 20 }])
    run(1, () => shots.step(STEP_S))
    expect(rang).toEqual(["now"])
    expect(shots.alive).toBe(0)
    expect(pool.alive).toBeGreaterThan(12)
    run(1.2, () => pool.step(STEP_S, null))
    expect(pool.alive).toBe(0)
  })

  it("a rock on the way takes one, in sparks, before what is behind it can ring; where there is none the star rings as ever", () => {
    const star = { id: "now", x: 260, y: 104, radius: 20 }
    for (const rock of [190, null]) {
      const pool = createPool(200)
      const rang = vi.fn()
      const hit = vi.fn((x: number) => rock !== null && x >= rock)
      const shots = createShots(pool, createChance(2))
      shots.fire(GUNS.grillo, { x: 100, y: 100, dx: 1, dy: 0, vx: 0, vy: 0 }, { bells: () => [star], part: () => [], rang, hit })
      run(1, () => shots.step(STEP_S))
      expect(shots.alive).toBe(0)
      const left: string[] = []
      pool.each((_x, _y, glyph) => void left.push(PARTICLE_GLYPHS[glyph]))
      if (rock === null) {
        expect(rang).toHaveBeenCalledExactlyOnceWith(star)
        continue
      }
      expect(rang).not.toHaveBeenCalled()
      const [x, y, vx, vy] = hit.mock.lastCall as unknown as number[]
      expect(x).toBeGreaterThanOrEqual(rock)
      expect(x).toBeLessThan(rock + 12)
      expect([y, vx, vy]).toEqual([100, GUNS.grillo.speed, 0])
      // The seven sparks, and none of the ring's characters.
      expect(pool.alive).toBeGreaterThanOrEqual(7)
      expect(pool.alive).toBeLessThan(20)
    }
  })

  it("shake the loose stars they pass by, which come back to where they were", () => {
    const { shots, pool } = fire([], [{ x: 220, y: 112 }])
    const near = () => {
      const out: { x: number; y: number }[] = []
      pool.each((x, y) => void (Math.hypot(x - 220, y - 112) < 60 && out.push({ x, y })))
      return out
    }
    let far = 0
    let back = Infinity
    let t = 0
    run(1.9, () => {
      shots.step(STEP_S)
      pool.step(STEP_S, null)
      const away = near().map((p) => Math.hypot(p.x - 220, p.y - 112))
      far = Math.max(far, ...away)
      if ((t += STEP_S) > 0.9) back = Math.min(back, ...away)
    })
    expect(far).toBeGreaterThan(14)
    expect(back).toBeLessThan(6)
    expect(pool.alive).toBe(0)
  })

  it("never pass the pool's size, and go along with the sky when it moves", () => {
    const pool = createPool(50)
    const shots = createShots(pool, createChance(2))
    for (let i = 0; i < 60; i++) shots.fire(GUNS.mula, { x: i, y: 0, dx: 0, dy: 1, vx: 0, vy: 0 }, null)
    expect(shots.alive).toBe(SHOTS)
    const before = heads(shots)
    shots.slide(-12, 5)
    heads(shots).forEach((p, i) => expect(p).toEqual({ x: before[i].x - 12, y: before[i].y + 5 }))
    shots.clear()
    expect(shots.alive).toBe(0)
  })
})
