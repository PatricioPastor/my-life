import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { oklabOf } from "./film"
import { SKY_PRESETS, resolveSkyParams } from "./sky-params"
import { SKY_VARIANTS } from "./variant"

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

describe("the prismatic skies", () => {
  const names = [SKY_VARIANTS.A, SKY_VARIANTS.B, SKY_VARIANTS.C]

  it("are three presets drawn with the film, on one near-black void", () => {
    expect(names).toEqual(["prisma", "nacar", "aurora"])
    const skies = names.map((n) => resolveSkyParams(n))
    expect(skies.map((p) => p.film)).toEqual([1, 1, 1])
    expect(new Set(skies.map((p) => p.voidColor)).size).toBe(1)
    expect(lum(skies[0].voidColor)).toBeLessThan(0.004)
  })

  it("leaves every other sky on its own ramp", () => {
    for (const name of Object.keys(SKY_PRESETS) as (keyof typeof SKY_PRESETS)[]) {
      if (!(names as string[]).includes(name)) expect(resolveSkyParams(name).film, name).toBe(0)
    }
  })

  it("take light blue, green and pink, never the yellows and oranges between them", () => {
    for (const p of names.map((n) => resolveSkyParams(n))) {
      for (const [hex, from, to] of [[p.filmSkyColor, 215, 255], [p.filmLeafColor, 145, 180], [p.filmRoseColor, 335, 360]] as const) {
        expect(hue(hex), hex).toBeGreaterThanOrEqual(from)
        expect(hue(hex), hex).toBeLessThanOrEqual(to)
      }
    }
  })

  it("go from the calmest to the most colourful: Nácar, Prisma, Aurora", () => {
    const [a, b, c] = names.map((n) => resolveSkyParams(n)).map((p) => (chroma(p.filmSkyColor) + chroma(p.filmLeafColor) + chroma(p.filmRoseColor)) / 3)
    expect(b).toBeLessThan(a)
    expect(a).toBeLessThan(c)
  })

  it("tint the stars, and so the place titles, to be read on the void", () => {
    for (const p of names.map((n) => resolveSkyParams(n))) {
      expect(new Set(p.starTints).size).toBe(4)
      for (const tint of p.starTints) expect(contrast(tint, p.voidColor), tint).toBeGreaterThan(7)
      expect(p.starTints.map((t) => t.toUpperCase())).not.toContain("#FFC600")
      expect(p.starColor).toBe("#FBFEF9")
    }
  })
})
