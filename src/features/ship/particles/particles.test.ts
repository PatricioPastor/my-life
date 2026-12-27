import { describe, expect, it } from "vitest"
import { restAt, STEP_S } from "../flight/flight"
import { createChance, createTrail } from "./emitters"
import { createPool, KINDS, lineGlyph, PARTICLE_GLYPHS, PARTICLE_TONES, type Pool } from "./particles"

const list = (pool: Pool) => {
  const out: { x: number; y: number; glyph: string; tone: string }[] = []
  pool.each((x, y, glyph, tone) => out.push({ x, y, glyph: PARTICLE_GLYPHS[glyph], tone: PARTICLE_TONES[tone] }))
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
    trail.warp(0, 0, "out")
    trail.warp(0, 0, "in")
    trail.bump(0, 0, 1, 0, 1)
    trail.brake({ ...restAt(0, 0, 0), vx: 300 }, 1, 100)
    expect(pool.alive).toBeGreaterThan(100)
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
