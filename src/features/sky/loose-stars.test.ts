// @vitest-environment node
import { describe, expect, it } from "vitest"
import { DUST_ROUND } from "./far"
import { looseStarsBeside, type LooseField } from "./loose-stars"
import { buildCellFragment, buildScreenFragment } from "./shaders"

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

  it("are as many as the sky draws, to the last layer: in patches, a little under half of what each layer could hold", () => {
    // One cell in 111, 71 and 167, of 6, 6 and 12 px.
    const [width, half] = [60_000, 400]
    const found = looseStarsBeside({ x: 0, y: 500 }, { x: width, y: 500 }, half, FIELD)
    const could = width * half * 2 * (0.009 / 36 + 0.014 / 36 + 0.006 / 144)
    expect(found.length / could).toBeGreaterThan(0.41)
    expect(found.length / could).toBeLessThan(0.5)
    expect(looseStarsBeside(...PATH, 16, { ...FIELD, stars: 0 })).toEqual([])
  })

  it("leave calm places between: squares of 240 px with hardly any, here and very far away", () => {
    for (const far of [0, 100_000, -100_000]) {
      const squares = new Map<string, number>()
      for (const { x, y } of looseStarsBeside({ x: far, y: far + 1200 }, { x: far + 24_000, y: far + 1200 }, 1200, FIELD)) {
        const key = `${Math.floor(x / 240)} ${Math.floor(y / 240)}`
        squares.set(key, (squares.get(key) ?? 0) + 1)
      }
      const full = [...squares.values()].filter((n) => n > 8).length
      expect(full, `${far}`).toBeGreaterThan(400)
      expect(full, `${far}`).toBeLessThan(800)
    }
  })

  it("are counted as the shader counts them, which comes round very far away and is the same there", () => {
    const round = DUST_ROUND * FIELD.pixel
    const near = looseStarsBeside({ x: 0, y: 300 }, { x: 3000, y: 300 }, 300, FIELD)
    expect(near.length).toBeGreaterThan(20)
    for (const [i, j] of [[1, 0], [-2, 3]]) {
      const far = looseStarsBeside({ x: i * round, y: 300 + j * round }, { x: 3000 + i * round, y: 300 + j * round }, 300, FIELD)
      expect(far.map(({ x, y }) => ({ x: x - i * round, y: y - j * round }))).toEqual(near)
    }
    const cells = buildCellFragment()
    expect(cells).toContain("dusty(a, l) || dusty(b, l)")
    expect(cells).toContain("vec2 a = dustCell(floor(low / side), wide)")
    expect(buildScreenFragment()).toContain("vec2 id = dustCell(floor(sp), dustWide(l));")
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
