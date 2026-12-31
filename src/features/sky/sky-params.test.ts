import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { SKY, resolveSkyParams } from "./sky-params"

describe("resolveSkyParams", () => {
  it("is the one sky, in cells of 6 px", () => {
    expect(resolveSkyParams()).toEqual(SKY)
    expect(SKY.pixel).toBe(6)
  })

  it("applies overrides", () => {
    expect(resolveSkyParams({ stars: 3 })).toEqual({ ...SKY, stars: 3 })
  })

  it("accepts a pixel size only inside 2..16", () => {
    expect(resolveSkyParams({ pixel: 9 }).pixel).toBe(9)
    for (const pixel of [1, 40, Number.NaN]) expect(resolveSkyParams({ pixel }).pixel).toBe(6)
  })

  it("does not mutate the shared sky", () => {
    resolveSkyParams({ pixel: 12 })
    expect(SKY.pixel).toBe(6)
  })
})

const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Degrees round the wheel of the screen's own colors, and how far from gray. */
const hue = (hex: string) => {
  const [r, g, b] = hexToRgb(hex)
  const [top, low] = [Math.max(r, g, b), Math.min(r, g, b)]
  const turn = top === r ? (g - b) / (top - low) : top === g ? 2 + (b - r) / (top - low) : 4 + (r - g) / (top - low)
  return [(turn * 60 + 360) % 360, top - low]
}

describe("the colors of the sky", () => {
  it("lie on the site's dark, which is a violet night", () => {
    expect(SKY.voidColor).toBe(PALETTE.void)
    expect(lum(SKY.voidColor)).toBeLessThan(0.004)
    expect(hue(SKY.voidColor)[0]).toBeGreaterThan(250)
    expect(hue(SKY.voidColor)[0]).toBeLessThan(275)
  })

  it("are, for its stars, ice, cyan, blush and pearl: no mint, whose green fought the pink", () => {
    expect(SKY.starTints).toEqual([NEBULA.ice, NEBULA.cyan, NEBULA.blush, NEBULA.pearl])
    for (const tint of SKY.starTints) {
      const [turn, strong] = hue(tint)
      if (strong! > 0.08) expect(turn! > 175 && turn! < 330, tint).toBe(true)
    }
  })

  it("are readable on the void, and never the signal's yellow", () => {
    for (const tint of SKY.starTints) expect((lum(tint) + 0.05) / (lum(SKY.voidColor) + 0.05), tint).toBeGreaterThan(7)
    expect(SKY.starTints).not.toContain(PALETTE.signal)
    expect(SKY.starColor).toBe(PALETTE.ink)
  })
})
