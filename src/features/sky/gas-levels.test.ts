import { describe, expect, it } from "vitest"
import { gasLevels } from "./gas-levels"
import { buildCellFragment } from "./shaders"
import { SKY } from "./sky-params"

const SCREENS = [[1440, 900], [1920, 1080], [390, 844]] as const

describe("gasLevels", () => {
  it("leaves room between void and all lit, at every moment of an hour", () => {
    for (const [w, h] of SCREENS)
      for (let t = 0; t < 3600; t += 90) {
        const [from, to] = gasLevels(t, w, h, SKY)
        expect(to - from).toBeGreaterThanOrEqual(0.12 - 1e-9)
        expect(from).toBeGreaterThan(-0.5)
        expect(to).toBeLessThan(2)
      }
  })

  it("follows the shares it is asked for: less of the view lit starts at more gas", () => {
    for (const [w, h] of SCREENS) {
      const [wide, narrow] = [0.5, 0.25].map((lit) => gasLevels(14, w, h, { ...SKY, lit }))
      expect(narrow[0]).toBeGreaterThan(wide[0])
      expect(narrow[1]).toBeCloseTo(wide[1])
    }
  })

  it("moves slowly, as the gas does", () => {
    for (let t = 0; t < 1200; t += 60) {
      const [a, b] = [gasLevels(t, 1440, 900, SKY), gasLevels(t + 1, 1440, 900, SKY)]
      expect(Math.abs(a[0] - b[0])).toBeLessThan(0.05)
      expect(Math.abs(a[1] - b[1])).toBeLessThan(0.05)
    }
  })

  it("weighs the view it is asked for: the gas is not as thick everywhere, and what is beside the start is another", () => {
    const rest = gasLevels(14, 1440, 900, SKY)
    expect(gasLevels(14, 1440, 900, SKY, { x: 0, y: 0 })).toEqual(rest)
    // Right after a small step it is almost the same, and a screen away it is not.
    expect(Math.abs(gasLevels(14, 1440, 900, SKY, { x: 20, y: 0 })[0] - rest[0])).toBeLessThan(0.05)
    expect(Math.abs(gasLevels(14, 1440, 900, SKY, { x: 0, y: -900 })[0] - rest[0])).toBeGreaterThan(0.1)
  })

  it("weighs the same gas as the shader draws", () => {
    const cells = buildCellFragment()
    for (const line of [
      "return (vnoise(p, uFar[0]) + 0.5 * vnoise(mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + 17.1, uFar[1])) / 1.5;",
      "vec2 fold = vec2(swell(p + vec2(0.0, t * 0.7)), swell(p + vec2(5.2, 1.3) - t * 0.5));",
      "float n = swell(p + uWarp * fold + vec2(t * 0.4, -t * 0.25));",
      "- uBandOffset - 0.22 * sin(along * 2.3 + t * 3.0) - (fold.x - 0.5) * 0.35;",
      "float raw = n + exp(-across * across / (uBandWidth * uBandWidth)) * uBand * 0.5;",
      "float light = smoothstep(uGas.x, uGas.y, raw);",
    ]) expect(cells).toContain(line)
  })
})
