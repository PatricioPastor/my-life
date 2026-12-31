import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets"
import { estimateLabelWidth, labelSide } from "@/features/facets/label-side"
import { labelBox, otherSide } from "@/features/facets/star-label"
import { MAX_PARALLAX_PX, planetsOf, type Planet } from "@/features/sky"
import { buildScreenFragment } from "@/features/sky/shaders"
import { cornerBoxes, planetBox, planetDisc, rockKeepOut, skyKeepOut, tagKeepOut } from "./sky-keep-out"

const planet: Planet = { id: "planet", x: 0.87, y: 0.2, radius: 0.07, reach: { x: 1, y: 1 } }
const planets = [planet]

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
    const boxes = skyKeepOut(1440, 900, planets)
    expect(boxes).toHaveLength(FACETS.length + 4)
    const box = boxes.at(-1)!
    expect((box.left + box.right) / 2).toBeCloseTo(0.87 * 1440)
    expect((box.top + box.bottom) / 2).toBeCloseTo(0.8 * 900)
    expect(box.right - box.left).toBeCloseTo(2 * 0.07 * 900)
  })

  it("adds all the planets, each with its rings, wherever in the world they are", () => {
    const all = planetsOf({ width: 1440, height: 900 })
    const boxes = skyKeepOut(1440, 900, all).slice(-all.length)
    expect(boxes).toEqual(all.map((p) => planetBox(p, 1440, 900, { x: 0, y: 0 })))
    const ringed = all.find((p) => p.id === "ringed")!
    const box = planetBox(ringed, 1440, 900, { x: 0, y: 0 })
    expect(box.right - box.left).toBeCloseTo(2 * ringed.radius * 900 * ringed.reach.x)
    // What rings when a shot reaches it is only its body.
    expect(planetDisc(ringed, 1440, 900, { x: 0, y: 0 }, { x: 0, y: 0 }).radius).toBeCloseTo(ringed.radius * 900)
  })

  it.each([[1440, 900], [1920, 1080], [1024, 768], [768, 1024], [390, 844], [360, 640]])(
    "no planet lies under a star, its name or a calm corner at %i x %i, however the sky leans",
    (width, height) => {
      const size = { width, height }
      const over = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
      for (const x of [-MAX_PARALLAX_PX, 0, MAX_PARALLAX_PX]) {
        for (const y of [-MAX_PARALLAX_PX, 0, MAX_PARALLAX_PX]) {
          for (const p of planetsOf(size)) {
            // A planet leans two thirds of what the stars do.
            const box = planetBox(p, width, height, { x: (x * 2) / 3, y: (y * 2) / 3 })
            for (const f of FACETS) {
              const [cx, cy] = [f.x * width + x, (1 - f.y) * height + y]
              const name = labelBox(f, labelSide(f.x * width, estimateLabelWidth(f.name), width), { x, y }, size)
              expect(over(box, name), `${p.id} ${f.id}`).toBe(false)
              expect(over(box, { left: cx - 24, top: cy - 24, right: cx + 24, bottom: cy + 24 }), `${p.id} ${f.id}`).toBe(false)
            }
            if (x === 0 && y === 0) for (const corner of cornerBoxes(width, height)) expect(over(box, corner), p.id).toBe(false)
          }
        }
      }
    },
  )

  it("has the planet's disc where it is drawn, which leans two thirds of what the stars do, on every round of the world", () => {
    for (const x of [0, 3744, -7488]) {
      const disc = planetDisc(planet, 1440, 900, { x, y: 0 }, { x: 30, y: -12 })
      expect([disc.x, disc.y, disc.radius].map((v) => Number(v.toFixed(3)))).toEqual([0.87 * 1440 + 20, 0.8 * 900 - 8, 63])
    }
    expect(buildScreenFragment()).toContain("planet.xy + shift(0.8)")
    expect(buildScreenFragment()).toContain("vec2 sh = shift(1.2);")
  })
})

describe("what a rock keeps clear of", () => {
  it.each([[1440, 900], [390, 844]])("at %i x %i: every star and its name however far they lean, on the side it is on now, and the planet", (width, height) => {
    const size = { width, height }
    for (const turned of [false, true]) {
      const hung = rockKeepOut(width, height, planets, () => turned).filter((b) => !b.fixed)
      expect(hung).toHaveLength(FACETS.length + 1)
      const holds = (b: { left: number; top: number; right: number; bottom: number }) =>
        hung.some((k) => k.left <= b.left + 1e-6 && k.top <= b.top + 1e-6 && k.right >= b.right - 1e-6 && k.bottom >= b.bottom - 1e-6)
      for (const x of [-MAX_PARALLAX_PX, MAX_PARALLAX_PX]) {
        for (const y of [-MAX_PARALLAX_PX, MAX_PARALLAX_PX]) {
          for (const f of FACETS) {
            const home = labelSide(f.x * width, estimateLabelWidth(f.name), width)
            expect(holds(labelBox(f, turned ? otherSide(home) : home, { x, y }, size)), f.id).toBe(true)
            const [cx, cy] = [f.x * width + x, (1 - f.y) * height + y]
            expect(holds({ left: cx - 24, top: cy - 24, right: cx + 24, bottom: cy + 24 }), f.id).toBe(true)
          }
          const disc = planetDisc(planet, width, height, { x: 0, y: 0 }, { x, y })
          expect(holds({ left: disc.x - disc.radius, top: disc.y - disc.radius, right: disc.x + disc.radius, bottom: disc.y + disc.radius })).toBe(true)
        }
      }
    }
  })

  it("the corners, which stay on the screen", () => {
    expect(rockKeepOut(1440, 900, planets).filter((b) => b.fixed)).toEqual(cornerBoxes(1440, 900).map((b) => ({ ...b, fixed: true })))
  })
})

describe("keep-outs of a panned sky", () => {
  const PAN = { x: 100, y: -40 }

  it("moves what belongs to the sky (the stars and the planet) and leaves what belongs to the screen", () => {
    const rest = skyKeepOut(1440, 900, planets)
    const moved = skyKeepOut(1440, 900, planets, PAN)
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
    const rounds = (x: number, y: number) => skyKeepOut(1440, 900, planets, { x: PAN.x + x * 3744, y: PAN.y + y * 1980 })
    for (const [x, y] of [[1, 0], [-2, 3]] as const) expect(rounds(x, y)).toEqual(skyKeepOut(1440, 900, planets, PAN))
    const across = skyKeepOut(1440, 900, planets, { x: -3000, y: 0 })
    expect(across[0]!.left).toBeCloseTo(skyKeepOut(1440, 900)[0]!.left - 3000 + 3744)
    const names = tagKeepOut(1440, 900, { x: 4, y: 0 }, planets, { x: -3000, y: 0 })
    expect((names[0]!.left + names[0]!.right) / 2).toBeCloseTo(0.21 * 1440 + 744 + 4)
  })

  it("keeps the tag off a name on the side it is drawn on now", () => {
    const proyectos = FACETS.find((f) => f.id === "projects")!
    const cx = proyectos.x * 1440 + 252
    const label = (turned: boolean) =>
      tagKeepOut(1440, 900, { x: 0, y: 0 }, planets, { x: 252, y: 0 }, (id) => turned && id === "projects").filter((b) => Math.abs(b.right - b.left) > 60)
    expect(label(false).some((b) => b.left < cx + 60 && b.right > cx + 60)).toBe(true)
    expect(label(true).some((b) => b.left < cx - 60 && b.right > cx - 60)).toBe(true)
  })
})
