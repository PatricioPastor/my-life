import { describe, expect, it } from "vitest"
import { hexToRgb, rgba } from "@/shared/lib/color"
import { PALETTE, PRISM } from "@/shared/lib/palette"
import { SKY, resolveSkyParams, skyFallbackGradient } from "./sky-params"

describe("resolveSkyParams", () => {
  it("is the one sky, with the planet pinned top-right", () => {
    const p = resolveSkyParams()
    expect(p).toEqual(SKY)
    expect(p.planet).toBe(true)
    expect([p.planetX, p.planetY, p.planetRadius]).toEqual([0.87, 0.2, 0.07])
    expect(p.pixel).toBe(6)
  })

  it("applies overrides", () => {
    expect(resolveSkyParams({ warp: 3 })).toEqual({ ...SKY, warp: 3 })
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

describe("skyFallbackGradient", () => {
  it("stands in with contours of white that split into the sky's own light blue, green and pink, in that order", () => {
    const css = skyFallbackGradient(SKY)
    const [sky, leaf, rose, pearl] = SKY.starTints.map((hex) => css.indexOf(rgba(hex, 1).split(", 1)")[0]))
    expect(pearl).toBeGreaterThan(0)
    expect([pearl, sky, leaf, rose]).toEqual([pearl, sky, leaf, rose].sort((a, b) => a - b))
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

describe("the prismatic sky", () => {
  it("lies on the site's neutral near-black", () => {
    expect(SKY.voidColor).toBe(PALETTE.void)
    expect(lum(SKY.voidColor)).toBeLessThan(0.004)
    expect(hue(SKY.voidColor)[1]).toBeLessThan(0.02)
  })

  it("draws its stars and its bands with the shared prism: light blue, green, pink and a white with hardly any color", () => {
    expect(SKY.starTints).toEqual([PRISM.sky, PRISM.leaf, PRISM.rose, PRISM.pearl])
    for (const [hex, from, to] of [[PRISM.sky, 195, 215], [PRISM.leaf, 140, 165], [PRISM.rose, 325, 345]] as const) {
      expect(hue(hex)[0], hex).toBeGreaterThanOrEqual(from)
      expect(hue(hex)[0], hex).toBeLessThanOrEqual(to)
      expect(lum(PRISM.pearl)).toBeGreaterThan(lum(hex))
    }
    expect(hue(PRISM.pearl)[1]).toBeLessThan(0.06)
  })

  it("is readable on the void, and never in the signal's yellow", () => {
    for (const tint of SKY.starTints) expect((lum(tint) + 0.05) / (lum(SKY.voidColor) + 0.05), tint).toBeGreaterThan(7)
    expect(SKY.starTints).not.toContain(PALETTE.signal)
    expect(SKY.starColor).toBe(PALETTE.ink)
  })
})
