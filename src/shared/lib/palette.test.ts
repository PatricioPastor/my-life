import { describe, expect, it } from "vitest"
import { EMBER_GAS, GOLD, MINERAL, NEBULA, PALETTE, PORTAL, STAR_COLORS, STAR_TINT, WARP } from "./palette"

describe("PALETTE", () => {
  it("holds the void, the ink and the signal", () => {
    expect(PALETTE).toEqual({ void: "#0B0613", ink: "#FBFEF9", signal: "#FFC600" })
  })
})

describe("NEBULA", () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
    const [top, low] = [Math.max(r, g, b), Math.min(r, g, b)]
    const turn = top === r ? (g - b) / (top - low) : top === g ? 2 + (b - r) / (top - low) : 4 + (r - g) / (top - low)
    return (turn * 60 + 360) % 360
  }

  it("goes from the violet dark to a core that is nearly white, with a cold side and two sparks", () => {
    expect(Object.keys(NEBULA)).toEqual(["dusk", "plum", "orchid", "magenta", "hot", "blush", "pearl", "night", "ice", "cyan", "amber", "coral"])
  })

  it("has nothing between cyan and yellow: no green and no mint beside the pink", () => {
    for (const [name, hex] of Object.entries(NEBULA)) expect(hue(hex) >= 180 || hue(hex) < 40, name).toBe(true)
    const warm = Object.entries(NEBULA).filter(([, hex]) => hue(hex) < 40).map(([name]) => name)
    expect(warm).toEqual(["amber", "coral"])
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
  it("indexes ice, cyan, blush and pearl in that order", () => {
    expect(STAR_COLORS).toEqual(["ice", "cyan", "blush", "pearl"])
    expect(STAR_TINT).toEqual({ ice: 0, cyan: 1, blush: 2, pearl: 3 })
  })
})

describe("MINERAL, GOLD and WARP", () => {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, v, i) => sum + v * [0.21, 0.72, 0.07][i], 0)

  const blueOverRed = (hex: string) => parseInt(hex.slice(5, 7), 16) - parseInt(hex.slice(1, 3), 16)

  it("a rock is cool slate, and never gets as light as the ship", () => {
    expect(MINERAL.map(light)).toEqual([...MINERAL.map(light)].sort((a, b) => a - b))
    expect(light(MINERAL[MINERAL.length - 1])).toBeLessThan(light(NEBULA.pearl) * 0.82)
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
