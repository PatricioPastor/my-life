import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { PALETTE, PRISM } from "@/shared/lib/palette"
import { oklabOf } from "./film"
import { SKY } from "./sky-params"

const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const hue = (hex: string) => {
  const [, a, b] = oklabOf(hex)
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
}
const chroma = (hex: string) => Math.hypot(oklabOf(hex)[1], oklabOf(hex)[2])

describe("oklabOf", () => {
  it("knows white, black and the sRGB red of Ottosson's reference", () => {
    const near = (hex: string, want: number[]) => oklabOf(hex).forEach((v, i) => expect(v, `${hex} ${i}`).toBeCloseTo(want[i], 3))
    near("#ffffff", [1, 0, 0])
    near("#000000", [0, 0, 0])
    near("#ff0000", [0.628, 0.2249, 0.1258])
  })
})

describe("the prismatic sky", () => {
  it("lies on the site's neutral near-black", () => {
    expect(SKY.voidColor).toBe(PALETTE.void)
    expect(lum(SKY.voidColor)).toBeLessThan(0.004)
    expect(chroma(SKY.voidColor)).toBeLessThan(0.02)
  })

  it("splits into light blue, green and pink, never the yellows and oranges between them", () => {
    for (const [hex, from, to] of [[SKY.filmSkyColor, 215, 255], [SKY.filmLeafColor, 145, 180], [SKY.filmRoseColor, 335, 360]] as const) {
      expect(hue(hex), hex).toBeGreaterThanOrEqual(from)
      expect(hue(hex), hex).toBeLessThanOrEqual(to)
    }
  })

  it("gives back white: its pearl has almost no color and more light than any of the three", () => {
    expect(chroma(SKY.filmPearlColor)).toBeLessThan(0.01)
    for (const hex of [SKY.filmSkyColor, SKY.filmLeafColor, SKY.filmRoseColor]) expect(lum(SKY.filmPearlColor)).toBeGreaterThan(lum(hex))
  })

  it("hangs its stars in the shared prism, readable on the void, and never in the signal's yellow", () => {
    expect(SKY.starTints).toEqual([PRISM.sky, PRISM.leaf, PRISM.rose, PRISM.pearl])
    for (const tint of SKY.starTints) expect(contrast(tint, SKY.voidColor), tint).toBeGreaterThan(7)
    expect(SKY.starTints).not.toContain(PALETTE.signal)
    expect(SKY.starColor).toBe(PALETTE.ink)
  })
})
