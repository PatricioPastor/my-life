import { describe, expect, it } from "vitest"
import { EMBER_GAS, GOLD, MINERAL, PALETTE, PORTAL, PRISM, STAR_COLORS, STAR_TINT, WARP } from "./palette"

describe("PALETTE", () => {
  it("holds the void, the ink and the signal", () => {
    expect(PALETTE).toEqual({ void: "#07070B", ink: "#FBFEF9", signal: "#FFC600" })
  })
})

describe("PRISM", () => {
  it("holds pearl and the three colors it splits into", () => {
    expect(PRISM).toEqual({ pearl: "#EEF2FB", sky: "#A9DBFF", leaf: "#A8EFCB", rose: "#FFBAD9" })
  })
})

describe("PORTAL, the ship's embers", () => {
  it("holds the ring colors, Coffee Bean and the near-black background", () => {
    expect(PORTAL.rings).toEqual(["#FFC15E", "#F7B05B", "#F7934C", "#CC5803"])
    expect(PORTAL.coffee).toBe("#1F1300")
    expect(PORTAL.deep).toBe("#0A0600")
  })
})

describe("EMBER_GAS", () => {
  it("builds the gas ramp from the portal palette only", () => {
    expect(EMBER_GAS).toEqual({
      haze: "#1F1300",
      dusk: "#532801",
      wine: "#CC5803",
      crimson: "#F7934C",
      hot: "#FFC15E",
    })
  })
})

describe("star colors", () => {
  it("indexes light blue, green, pink and pearl in that order", () => {
    expect(STAR_COLORS).toEqual(["sky", "leaf", "rose", "pearl"])
    expect(STAR_TINT).toEqual({ sky: 0, leaf: 1, rose: 2, pearl: 3 })
  })
})

describe("MINERAL, GOLD and WARP", () => {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, v, i) => sum + v * [0.21, 0.72, 0.07][i], 0)

  const blueOverRed = (hex: string) => parseInt(hex.slice(5, 7), 16) - parseInt(hex.slice(1, 3), 16)

  it("a rock is cool slate, and never gets as light as the ship", () => {
    expect(MINERAL.map(light)).toEqual([...MINERAL.map(light)].sort((a, b) => a - b))
    expect(light(MINERAL[MINERAL.length - 1])).toBeLessThan(light(PRISM.pearl) * 0.82)
    for (const hex of MINERAL) expect(blueOverRed(hex), hex).toBeGreaterThan(0)
  })

  it("its gold goes from a glimmer to full, and is not the signal", () => {
    expect(GOLD.map(light)).toEqual([...GOLD.map(light)].sort((a, b) => a - b))
    for (const hex of GOLD) expect(blueOverRed(hex), hex).toBeLessThan(-30)
    expect(GOLD as readonly string[]).not.toContain(PALETTE.signal)
  })

  it("a disc portal is green from its rim to its core, where it is nearly white", () => {
    expect(Object.keys(WARP)).toEqual(["deep", "moss", "leaf", "lime", "core"])
    const steps = Object.values(WARP)
    expect(steps.map(light)).toEqual([...steps.map(light)].sort((a, b) => a - b))
    for (const hex of steps) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      expect(g, hex).toBeGreaterThanOrEqual(Math.max(r, b))
    }
    expect(light(WARP.core)).toBeGreaterThan(235)
  })
})
