// @vitest-environment node
import { describe, expect, it } from "vitest"
import { cellsAt, DUST_ROUND, originFor, worldAt } from "./far"
import { worldSize } from "./world"

const PANS = [0, 1, -1535, 1537, -40_000, 1e6 + 0.25, -3e8]
const SIZE = { width: 1440, height: 900 }

describe("the origin the shader counts from", () => {
  it("is never far from the view, and is where the sky starts until the view goes a long way", () => {
    for (const pan of PANS) expect(Math.abs(pan + originFor(pan, 6))).toBeLessThanOrEqual(1536)
    expect(originFor(700, 6)).toBe(0)
    expect(Object.is(originFor(-3, 6), 0)).toBe(true)
  })

  it("moves by whole cells that keep the dither (4) and the double cells", () => {
    for (const pan of PANS) for (const pixel of [2, 5, 6, 16]) expect(Math.abs((originFor(pan, pixel) / pixel) % 8)).toBe(0)
  })

  it("is told in whole cells, few enough for a float to hold", () => {
    expect(cellsAt({ x: 0, y: 0 }, 6)).toEqual([0, 0])
    for (const cell of cellsAt({ x: 3072 * 123_457, y: -3072 * 98_765 }, 6)) expect(Number.isInteger(cell / 2) && Math.abs(cell) <= DUST_ROUND).toBe(true)
    // The blocks the plus stars and the clusters come in fit in a round of the grid.
    for (const block of [24, 40, 64]) expect(DUST_ROUND % block).toBe(0)
  })
})

describe("where in the world it is", () => {
  it("is the same place after any rounds of the world, however many", () => {
    const world = worldSize(SIZE)
    expect(worldAt({ x: 0, y: 0 }, SIZE)).toEqual([0.8 / 2.6, 0.6 / 2.2].map((v) => expect.closeTo(v, 6)))
    for (const [m, n] of [[1, 0], [-3, 2], [100_000, -100_000]] as const) {
      const [x, y] = worldAt({ x: 700 + m * world.x, y: -300 + n * world.y }, SIZE)
      const [rx, ry] = worldAt({ x: 700, y: -300 }, SIZE)
      expect(x).toBeCloseTo(rx, 9)
      expect(y).toBeCloseTo(ry, 9)
    }
  })

  it("goes from 0 to 1 over it", () => {
    for (let x = -9000; x < 9000; x += 333) for (const v of worldAt({ x, y: x }, SIZE)) expect(v >= 0 && v < 1).toBe(true)
  })
})
