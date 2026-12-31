// @vitest-environment node
import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { NEBULA } from "@/shared/lib/palette"
import { GALAXIES, galaxyUnit, RAMP_STEPS, RAMPS, SPARKS, TONES } from "./galaxies"
import { buildCellFragment } from "./shaders"
import { worldSize } from "./world"

const SCREENS = [[1440, 900], [1920, 1080], [1024, 768], [390, 844]].map(([width, height]) => ({ width: width!, height: height! }))
const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe("the tones of the gas", () => {
  it("go from the dark to the core in the colors of the sky, each step lighter than the last", () => {
    for (const [name, ramp] of Object.entries(RAMPS)) {
      expect(ramp, name).toHaveLength(RAMP_STEPS)
      const light = ramp.map(lum)
      expect(light, name).toEqual([...light].sort((a, b) => a - b))
    }
    expect(RAMPS.rose).toEqual(expect.arrayContaining([NEBULA.dusk, NEBULA.magenta, NEBULA.hot, NEBULA.blush]))
  })

  it("are never warm: amber and coral are sparks, one cell in dozens, and no ramp has them", () => {
    expect(SPARKS).toEqual([NEBULA.amber, NEBULA.coral])
    expect(TONES.slice(-2)).toEqual([...SPARKS])
    for (const hex of Object.values(RAMPS).flat()) {
      const [r, , b] = hexToRgb(hex)
      expect(b!, hex).toBeGreaterThan(r! * 0.6)
    }
    expect(buildCellFragment()).toContain("hash12(cell + uFarCell + 7.0) > 0.984")
  })
})

describe("the galaxies", () => {
  it("are of different size, lean, openness and colors", () => {
    expect(GALAXIES.length).toBeGreaterThanOrEqual(3)
    for (const key of ["radius", "lean", "open"] as const) expect(new Set(GALAXIES.map((g) => g[key])).size, key).toBe(GALAXIES.length)
    expect(new Set(GALAXIES.map((g) => g.arms.map((a) => a.ramp).join())).size).toBe(GALAXIES.length)
  })

  it.each(SCREENS)("one of them is whole in the view the sky rests on, and large, at $width x $height", (size) => {
    const { x, y, radius } = GALAXIES[0]!
    expect(Math.abs(x - 0.5)).toBeLessThan(0.1)
    expect(Math.abs(y - 0.5)).toBeLessThan(0.1)
    expect((radius * galaxyUnit(size) * 2) / Math.min(size.width, size.height)).toBeGreaterThan(1)
  })

  it("the large ones hang on the stream, which goes from one to the next", () => {
    for (const { x, y } of GALAXIES.filter((g) => g.radius > 0.4)) {
      const [u, v] = [(x + 0.8) / 2.6, (y + 0.6) / 2.2]
      const up = u + v - 1 - 0.045 * Math.sin(Math.PI * 2 * u) - 0.03 * Math.sin(Math.PI * 4 * u)
      expect(Math.abs(up - Math.round(up))).toBeLessThan(0.05)
    }
  })

  it("no galaxy reaches over itself round the world, and where two of its copies show each cell takes the nearest", () => {
    for (const size of SCREENS) {
      const world = worldSize(size)
      for (const g of GALAXIES) expect(g.radius * galaxyUnit(size) * 1.12 * 2).toBeLessThan(Math.min(world.x, world.y) * 1.01)
    }
    expect(buildCellFragment()).toContain("vec2 nearest(vec2 d){ return d - uWorld * floor(d / uWorld + 0.5); }")
  })
})
