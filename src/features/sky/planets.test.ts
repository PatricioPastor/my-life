// @vitest-environment node
import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { PLANET_ART } from "./planet-glsl"
import { PLANET_IDS, planetsOf } from "./planets"
import { buildScreenFragment } from "./shaders"
import { worldSize } from "./world"

const SCREENS = [[1440, 900], [1920, 1080], [1024, 768], [390, 844], [360, 640]].map(([width, height]) => ({ width: width!, height: height! }))

describe.each(SCREENS)("the planets at $width x $height", (size) => {
  const side = Math.min(size.width, size.height)
  const planets = planetsOf(size)
  /** The whole of it on the screen the sky rests on. */
  const whole = planets.filter(({ x, y, radius, reach }) => {
    const [across, up] = [(radius * reach.x * side) / size.width, (radius * reach.y * side) / size.height]
    return x - across > -0.01 && x + across < 1.01 && y - up > 0 && y + up < 1
  })

  it("are four to six, each of its own size, and some are there at rest", () => {
    expect(planets.map((p) => p.id)).toEqual([...PLANET_IDS])
    expect(planets.length).toBeGreaterThanOrEqual(4)
    expect(planets.length).toBeLessThanOrEqual(6)
    expect(new Set(planets.map((p) => p.radius)).size).toBe(planets.length)
    expect(whole.length).toBeGreaterThanOrEqual(size.width < 640 ? 1 : 2)
  })

  it("none is on another, nor on its own copy round the world", () => {
    const world = worldSize(size)
    planets.forEach((a, i) =>
      planets.slice(i + 1).forEach((b) => {
        const near = (d: number, round: number) => Math.abs(d - round * Math.round(d / round))
        const [dx, dy] = [near((a.x - b.x) * size.width, world.x), near((a.y - b.y) * size.height, world.y)]
        const apart = dx > (a.radius * a.reach.x + b.radius * b.reach.x) * side || dy > (a.radius * a.reach.y + b.radius * b.reach.y) * side
        expect(apart, `${a.id} ${b.id}`).toBe(true)
      }),
    )
  })
})

it("each one is drawn its own way, in flat tones, and only one of them is warm", () => {
  const skins = PLANET_ART.split(/(?:else )?if \(which == \d\) \{|\} else \{/).filter((part) => part.includes("{ col = vec3("))
  expect(skins).toHaveLength(PLANET_IDS.length)
  const warm = skins.filter((skin) => {
    const mids = [...skin.matchAll(/vec3\(([\d., ]+)\)/g)].map((m) => m[1]!.split(",").map(Number))
    return mids.some(([r, g, b]) => r! > 0.7 && b! < r! * 0.6 && g! < r! * 0.7)
  })
  expect(warm).toHaveLength(1)
  expect(hexToRgb("#EF5A5A")[0]).toBeGreaterThan(0.9)
  // Only where its cell says there is one.
  expect(buildScreenFragment()).toContain("if (look.planet > 0) {")
})
