// @vitest-environment node
import { describe, expect, it } from "vitest"
import { looseStarsBeside, type LooseField } from "./loose-stars"

const FIELD: LooseField = { pixel: 6, stars: 1, starDrift: 1.2, time: 20, shift: () => [0, 0] }
const PATH = [{ x: 100, y: 100 }, { x: 640, y: 320 }] as const

describe("the loose stars beside a way through the sky", () => {
  it("are always the same ones for the same sky, and none is far from the way", () => {
    const found = looseStarsBeside(...PATH, 16, FIELD)
    expect(looseStarsBeside(...PATH, 16, FIELD)).toEqual(found)
    const [a, b] = PATH
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    for (const { x, y } of found) {
      expect(Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / length).toBeLessThanOrEqual(16)
    }
  })

  it("are as many as the sky draws, to the last layer", () => {
    // One cell in 111, 71 and 100, of 6, 6 and 12 px.
    const [width, half] = [30_000, 60]
    const found = looseStarsBeside({ x: 0, y: 500 }, { x: width, y: 500 }, half, FIELD)
    const expected = width * half * 2 * (0.009 / 36 + 0.014 / 36 + 0.01 / 144)
    expect(found.length).toBeGreaterThan(expected * 0.9)
    expect(found.length).toBeLessThan(expected * 1.1)
    expect(looseStarsBeside(...PATH, 16, { ...FIELD, stars: 0 })).toEqual([])
  })

  it("over a texture are about half, and leave calm places between", () => {
    const wide = (field: LooseField) => looseStarsBeside({ x: 0, y: 1200 }, { x: 24_000, y: 1200 }, 1200, field)
    const [all, some] = [wide(FIELD), wide({ ...FIELD, patches: true })]
    expect(some.length / all.length).toBeGreaterThan(0.38)
    expect(some.length / all.length).toBeLessThan(0.52)
    // Each one was there before: none is added.
    const known = new Set(all.map(({ x, y }) => `${x} ${y}`))
    expect(some.every(({ x, y }) => known.has(`${x} ${y}`))).toBe(true)
    // By squares of 240 px: before none was nearly empty, now a good share is.
    const calm = (list: typeof all) => {
      const squares = new Map<string, number>()
      for (const { x, y } of list) if (x >= 0 && x < 24_000 && y >= 0 && y < 2400) squares.set(`${Math.floor(x / 240)} ${Math.floor(y / 240)}`, (squares.get(`${Math.floor(x / 240)} ${Math.floor(y / 240)}`) ?? 0) + 1)
      return 1 - [...squares.values()].filter((n) => n > 8).length / 1000
    }
    expect(calm(all)).toBeLessThan(0.01)
    expect(calm(some)).toBeGreaterThan(0.2)
  })

  it("move as their layers do: down with time, and with the lean of the sky", () => {
    const all = looseStarsBeside({ x: 0, y: 300 }, { x: 4000, y: 300 }, 300, FIELD)
    const later = looseStarsBeside({ x: 0, y: 300 }, { x: 4000, y: 300 }, 300, { ...FIELD, time: 24, shift: (depth) => [Math.floor(depth * 20), 0] })
    const has = (list: typeof all, x: number, y: number) => list.some((s) => Math.abs(s.x - x) < 1e-6 && Math.abs(s.y - y) < 1e-6)
    const inside = all.filter((s) => s.x > 100 && s.y > 100 && s.y < 500)
    expect(inside.length).toBeGreaterThan(50)
    const moves = [0.3, 0.7, 1.1].map((depth) => [Math.floor(depth * 20), Math.floor(24 * 1.2 * depth) - Math.floor(20 * 1.2 * depth)])
    expect(inside.every((s) => moves.some(([x, y]) => has(later, s.x - x, s.y - y)))).toBe(true)
  })
})
