// @vitest-environment node
import { describe, expect, it } from "vitest"
import { NEBULA } from "@/shared/lib/palette"
import { GALAXIES, RAMPS } from "./galaxies"
import { stillSky } from "./still-sky"

describe("stillSky", () => {
  const image = stillSky()
  const svg = decodeURIComponent(image.slice('url("data:image/svg+xml,'.length, -2))

  it("is one image CSS can take, the same every time", () => {
    expect(image).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\)$/)
    expect(stillSky()).toBe(image)
    expect(image.length).toBeLessThan(200_000)
  })

  it("draws the galaxy the sky rests on in square cells of its own tones, and no warm one", () => {
    const tones = [...svg.matchAll(/<path fill="(#\w+)"/g)].map((m) => m[1])
    const own = GALAXIES[0]!.arms.flatMap(({ ramp }) => RAMPS[ramp] as readonly string[])
    for (const tone of tones) expect(own).toContain(tone)
    expect(tones).toContain(NEBULA.hot)
    expect(tones).toContain(NEBULA.ice)
    expect((svg.match(/M/g) ?? []).length).toBeGreaterThan(1500)
    expect(svg).not.toContain("NaN")
  })
})
