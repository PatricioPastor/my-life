import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets"
import { buildScreenFragment } from "@/features/sky/shaders"
import { cornerBoxes, planetDisc, skyKeepOut, tagKeepOut } from "./sky-keep-out"

const planet = { x: 0.87, y: 0.2, radius: 0.07 }

describe("skyKeepOut", () => {
  it("holds one box per facet star and the three calm corners", () => {
    expect(skyKeepOut(1440, 900)).toHaveLength(FACETS.length + 3)
  })

  it("covers the bottom right corner, where the ship rests, so the orb never drifts into it", () => {
    for (const [width, height] of [[360, 640], [390, 844], [1440, 900]] as const) {
      const covers = (x: number, y: number) =>
        skyKeepOut(width, height).some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
      expect(covers(width - 90, height - 50), `${width}`).toBe(true)
      expect(covers(width - 200, height - 50), `${width}`).toBe(true)
    }
  })

  it("covers the top-left and the bottom-left corners", () => {
    const boxes = skyKeepOut(1440, 900)
    const covers = (x: number, y: number) =>
      boxes.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
    expect(covers(60, 46)).toBe(true)
    expect(covers(120, 900 - 40)).toBe(true)
  })

  it("adds the planet where the sky draws it, flipping y to screen space", () => {
    const boxes = skyKeepOut(1440, 900, planet)
    expect(boxes).toHaveLength(FACETS.length + 4)
    const box = boxes.at(-1)!
    expect((box.left + box.right) / 2).toBeCloseTo(0.87 * 1440)
    expect((box.top + box.bottom) / 2).toBeCloseTo(0.8 * 900)
    expect(box.right - box.left).toBeCloseTo(2 * 0.07 * 900)
  })

  it("has the planet's disc where it is drawn, which leans two thirds of what the stars do, on every round of the world", () => {
    for (const x of [0, 3744, -7488]) {
      const disc = planetDisc(planet, 1440, 900, { x, y: 0 }, { x: 30, y: -12 })
      expect([disc.x, disc.y, disc.radius].map((v) => Number(v.toFixed(3)))).toEqual([0.87 * 1440 + 20, 0.8 * 900 - 8, 63])
    }
    expect(buildScreenFragment()).toContain("uPlanet.xy + shift(0.8)")
    expect(buildScreenFragment()).toContain("vec2 sh = shift(1.2);")
  })
})

describe("keep-outs of a panned sky", () => {
  const PAN = { x: 100, y: -40 }

  it("moves what belongs to the sky (the stars and the planet) and leaves what belongs to the screen", () => {
    const rest = skyKeepOut(1440, 900, planet)
    const moved = skyKeepOut(1440, 900, planet, PAN)
    const controls = cornerBoxes(1440, 900)
    expect(moved).toHaveLength(rest.length)
    for (const box of controls) expect(moved).toContainEqual(box)
    const sky = (boxes: typeof rest) => boxes.filter((b) => !controls.some((c) => c.left === b.left && c.top === b.top && c.right === b.right))
    sky(rest).forEach((b, i) => {
      expect(sky(moved)[i]!.left).toBeCloseTo(b.left + 100)
      expect(sky(moved)[i]!.top).toBeCloseTo(b.top - 40)
    })
  })

  it("are the same after any rounds of the world, and take each star where its nearest copy is", () => {
    const rounds = (x: number, y: number) => skyKeepOut(1440, 900, planet, { x: PAN.x + x * 3744, y: PAN.y + y * 1980 })
    for (const [x, y] of [[1, 0], [-2, 3]] as const) expect(rounds(x, y)).toEqual(skyKeepOut(1440, 900, planet, PAN))
    const across = skyKeepOut(1440, 900, planet, { x: -3000, y: 0 })
    expect(across[0]!.left).toBeCloseTo(skyKeepOut(1440, 900)[0]!.left - 3000 + 3744)
    const names = tagKeepOut(1440, 900, { x: 4, y: 0 }, planet, { x: -3000, y: 0 })
    expect((names[0]!.left + names[0]!.right) / 2).toBeCloseTo(0.21 * 1440 + 744 + 4)
  })

  it("keeps the tag off a name on the side it is drawn on now", () => {
    const proyectos = FACETS.find((f) => f.id === "projects")!
    const cx = proyectos.x * 1440 + 252
    const label = (turned: boolean) =>
      tagKeepOut(1440, 900, { x: 0, y: 0 }, planet, { x: 252, y: 0 }, (id) => turned && id === "projects").filter((b) => Math.abs(b.right - b.left) > 60)
    expect(label(false).some((b) => b.left < cx + 60 && b.right > cx + 60)).toBe(true)
    expect(label(true).some((b) => b.left < cx - 60 && b.right > cx - 60)).toBe(true)
  })
})
