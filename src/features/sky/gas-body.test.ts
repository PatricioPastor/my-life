import { describe, expect, it } from "vitest"
import { gasBody } from "./gas-body"
import { SKY } from "./sky-params"

const SCREENS = [[1440, 900], [390, 844]] as const

describe("gasBody", () => {
  it("is the density that splits the light of the gas in two, so it stays inside what gas there can be", () => {
    for (const [w, h] of SCREENS)
      for (let t = 0; t < 3600; t += 120) {
        const body = gasBody(t, w, h, SKY)
        expect(body).toBeGreaterThan(0)
        expect(body).toBeLessThanOrEqual(1)
      }
  })

  it("follows how much gas there is: more of it, a denser middle", () => {
    for (const [w, h] of SCREENS) expect(gasBody(14, w, h, SKY)).toBeGreaterThan(gasBody(14, w, h, { ...SKY, density: 0.3 }))
  })

  it("moves as slowly as the gas does", () => {
    for (let t = 0; t < 1200; t += 60) expect(Math.abs(gasBody(t + 1, 1440, 900, SKY) - gasBody(t, 1440, 900, SKY))).toBeLessThan(0.03)
  })

  it("answers something usable where there is no gas at all", () => {
    expect(gasBody(14, 1440, 900, { ...SKY, density: -5 })).toBeGreaterThan(0)
  })
})
