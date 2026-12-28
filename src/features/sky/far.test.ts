// @vitest-environment node
import { describe, expect, it } from "vitest"
import { DUST_ROUND, farOf, NOISE_ROUND, originFor, RIVERS_APART } from "./far"
import { SKY } from "./sky-params"
import { worldSize } from "./world"

const SIDE = 900
const PANS = [0, 1, -1535, 1537, -40_000, 1e6 + 0.25, -3e8]
/** The octaves of the shader's fbm at a place, in full precision. */
function octaves(x: number, y: number, share: number) {
  let [px, py] = [(x / SIDE) * SKY.scale * share, (y / SIDE) * SKY.scale * share]
  return Array.from({ length: 5 }, () => {
    const at = [px, py] as const
    ;[px, py] = [(0.8 * px + 0.6 * py) * 2.03 + 17.1, (0.8 * py - 0.6 * px) * 2.03 + 17.1]
    return at
  })
}
/** How far apart two places of something that repeats are. */
const apart = (a: number, b: number, round: number) => Math.abs((((a - b) % round) + round * 1.5) % round - round / 2)

describe("the origin the shader counts from", () => {
  it("is never far from the view, and is where the sky starts until the view goes a long way", () => {
    for (const pan of PANS) expect(Math.abs(pan + originFor(pan, 6))).toBeLessThanOrEqual(1536)
    expect(originFor(700, 6)).toBe(0)
    expect(Object.is(originFor(-3, 6), 0)).toBe(true)
  })

  it("moves by whole cells that keep the dither (4) and the double cells", () => {
    for (const pan of PANS) for (const pixel of [2, 5, 6, 16]) expect(Math.abs((originFor(pan, pixel) / pixel) % 8)).toBe(0)
  })
})

describe("the noise far away", () => {
  it("is nothing at the start, so the sky it rests on is the one it always was", () => {
    const { noise, river, cells } = farOf({ x: 0, y: 0 }, SIDE, SKY)
    expect([...noise].every((v) => v === 0)).toBe(true)
    expect([...river, ...cells]).toEqual([0, 0, 0, 0])
  })

  it("is the same place of the same noise whatever origin it is counted from, on every octave", () => {
    for (const [x, y] of [[1e6, -2e6], [-3e8, 40], [2900, 1700], [123_456_789, 987_654_321]] as const) {
      for (const [sx, sy] of [[0, 0], [3072, 0], [-3072, 6144]] as const) {
        const origin = { x: Math.round(x / 3072) * 3072 + sx, y: Math.round(y / 3072) * 3072 + sy }
        const { noise } = farOf(origin, SIDE, SKY)
        ;[1, 0.45].forEach((share, s) => {
          const near = octaves(x - origin.x, y - origin.y, share)
          octaves(x, y, share).forEach((truth, i) => {
            const at = (s * 5 + i) * 4
            expect(apart(near[i]![0] + noise[at]! + noise[at + 2]!, truth[0], NOISE_ROUND)).toBeLessThan(2e-4)
            expect(apart(near[i]![1] + noise[at + 1]! + noise[at + 3]!, truth[1], NOISE_ROUND)).toBeLessThan(2e-4)
          })
        })
      }
    }
  })

  it("is told in whole cells and a share of one, which a float holds exactly", () => {
    const { noise, cells } = farOf({ x: 3072 * 123_457, y: -3072 * 98_765 }, SIDE, SKY)
    for (let i = 0; i < 10; i++) {
      expect(Number.isInteger(noise[i * 4])).toBe(true)
      expect(Math.abs(noise[i * 4]!)).toBeLessThanOrEqual(NOISE_ROUND / 2)
      expect(noise[i * 4 + 2]).toBeGreaterThanOrEqual(0)
      expect(noise[i * 4 + 2]).toBeLessThanOrEqual(1)
    }
    for (const cell of cells) expect(Number.isInteger(cell / 2) && Math.abs(cell) <= DUST_ROUND).toBe(true)
  })

  it("leaves the planet's own noise alone", () => {
    const { noise } = farOf({ x: 9e6, y: 9e6 }, SIDE, SKY)
    expect([...noise.slice(40)].every((v) => v === 0)).toBe(true)
  })
})

it("never comes round with the world: many rounds later the gas and the rivers are elsewhere", () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    const side = Math.min(size.width, size.height)
    const world = worldSize(size)
    for (let n = 1; n <= 8; n++) {
      for (const [x, y] of [[n, 0], [0, n], [n, n], [n, -n]] as const) {
        const { noise } = farOf({ x: x * world.x, y: y * world.y }, side, SKY)
        // The broadest octave, the one an eye would know again.
        expect(Math.hypot(noise[0]! + noise[2]!, noise[1]! + noise[3]!)).toBeGreaterThan(2)
      }
      const { river } = farOf({ x: world.x, y: 0 }, side, SKY)
      expect(Math.abs(river[1])).toBeGreaterThan(0.2)
      expect(Math.abs(river[1])).toBeLessThanOrEqual(RIVERS_APART / 2)
    }
  }
})
