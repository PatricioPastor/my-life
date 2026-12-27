import { describe, expect, it } from "vitest"
import { EMBER_GAS, PALETTE, PORTAL, PRISM, STAR_COLORS, STAR_TINT } from "./palette"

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
