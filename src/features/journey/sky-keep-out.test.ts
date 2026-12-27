import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets"
import { accountWidth, controlBoxes, skyKeepOut, tagKeepOut } from "./sky-keep-out"

const planet = { x: 0.87, y: 0.2, radius: 0.07 }

describe("skyKeepOut", () => {
  it("holds one box per facet star, the name mark and the controls at both bottom corners", () => {
    expect(skyKeepOut(1440, 900)).toHaveLength(FACETS.length + 3)
  })

  it("covers the account control at the bottom right, so the orb never floats over it and takes its clicks", () => {
    for (const [width, height] of [[360, 640], [390, 844], [1440, 900]] as const) {
      const covers = (x: number, y: number) =>
        skyKeepOut(width, height).some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
      // "Cerrar sesión" and, before it, a username.
      expect(covers(width - 90, height - 50), `${width}`).toBe(true)
      expect(covers(width - 200, height - 50), `${width}`).toBe(true)
    }
  })

  it("covers the top-left name mark and the bottom-left controls", () => {
    const boxes = skyKeepOut(1440, 900)
    const covers = (x: number, y: number) =>
      boxes.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
    // "patriciopastor" sits at top-10 left-12; "Ver intro" at bottom-7 left-9.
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
})

describe("keep-outs of a panned sky", () => {
  const PAN = { x: 100, y: -40 }

  it("moves what belongs to the sky (the stars and the planet) and leaves what belongs to the screen", () => {
    const rest = skyKeepOut(1440, 900, planet)
    const moved = skyKeepOut(1440, 900, planet, PAN)
    const controls = controlBoxes(1440, 900)
    expect(moved).toHaveLength(rest.length)
    for (const box of controls) expect(moved).toContainEqual(box)
    const sky = (boxes: typeof rest) => boxes.filter((b) => !controls.some((c) => c.left === b.left && c.top === b.top && c.right === b.right))
    sky(rest).forEach((b, i) => {
      expect(sky(moved)[i]!.left).toBeCloseTo(b.left + 100)
      expect(sky(moved)[i]!.top).toBeCloseTo(b.top - 40)
    })
  })

  it("keeps the tag off a name on the side it is drawn on now", () => {
    const proyectos = FACETS.find((f) => f.id === "projects")!
    const cx = proyectos.x * 1440 + 252
    const label = (turned: boolean) =>
      tagKeepOut(1440, 900, { x: 252, y: 0 }, planet, { x: 252, y: 0 }, (id) => turned && id === "projects").filter((b) => Math.abs(b.right - b.left) > 60)
    expect(label(false).some((b) => b.left < cx + 60 && b.right > cx + 60)).toBe(true)
    expect(label(true).some((b) => b.left < cx - 60 && b.right > cx - 60)).toBe(true)
  })

  it("makes the account's corner as wide as what this visitor sees there", () => {
    expect(accountWidth({ status: "anonymous" })).toBeLessThan(200)
    expect(accountWidth({ status: "approved", username: "ana" })).toBeLessThan(accountWidth({ status: "approved", username: "un-nombre-bastante-largo" }))
    expect(accountWidth({ status: "approved", username: "x".repeat(60) })).toBeLessThanOrEqual(420)
  })
})
