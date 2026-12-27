import { describe, expect, it } from "vitest"
import { rgba } from "@/shared/lib/color"
import { PALETTE } from "@/shared/lib/palette"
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
  it("stands in with the sky's own pearl, light blue, green and pink over its void", () => {
    const css = skyFallbackGradient(SKY)
    const at = [rgba(SKY.filmPearlColor, 0.5), rgba(SKY.filmSkyColor, 0.2), rgba(SKY.filmLeafColor, 0.12), rgba(SKY.filmRoseColor, 0.1)].map((c) => css.indexOf(c))
    // White first and strongest, then the prism's order.
    expect(at[0]).toBeGreaterThan(0)
    expect([...at].sort((x, y) => x - y)).toEqual(at)
    expect(css.endsWith(PALETTE.void)).toBe(true)
  })
})
