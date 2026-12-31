import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { TRAIL_SLOTS, trailGrounds, trailTones } from "../particles/particles"
import { blend, toOklch } from "../solid/perceptual"
import { EDGE_TONES, shipGrounds, shipTones, TONE_STEPS, toneId } from "../solid/tones"
import { AURA_IDS, AURAS, DEFAULT_AURA } from "./auras"
import { DEFAULT_PAINT, isPaintId, PAINT_IDS, PAINTS } from "./paints"
import { DEFAULT_TRAIL, flameOf, isTrailId, TRAIL_IDS, TRAILS } from "./trails"

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(linear) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** How different two colours look: 0.02 can hardly be told, 0.2 is another colour. */
const differs = (a: string, b: string) => {
  const [p, q] = [a, b].map((hex) => {
    const [l, c, h] = toOklch(hex)
    return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)] as const
  })
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
/** What a ship flies over: the void, and the four lights of a galaxy. */
const SKY = { void: PALETTE.void, blush: NEBULA.blush, magenta: NEBULA.magenta, violet: NEBULA.orchid, ice: NEBULA.ice }
/** A cell of the ship from where it is seen: its character and its ground together. */
const cellAt = (id: (typeof PAINT_IDS)[number], material: number, level: number) =>
  blend(shipGrounds(id)[toneId(material, level)], shipTones(id)[toneId(material, level)], 0.45)
const apart = (a: string, b: string) => {
  const [p, q] = [hexToRgb(a), hexToRgb(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

describe("the paints", () => {
  it("are twelve, with short names, and the first one is white", () => {
    expect(PAINT_IDS).toHaveLength(12)
    expect(DEFAULT_PAINT).toBe("nacar")
    const names = PAINT_IDS.map((id) => PAINTS[id].name)
    expect(new Set(names).size).toBe(12)
    // Six of them share a phone's width.
    for (const name of names) expect(name.length).toBeLessThanOrEqual(6)
    expect(PAINTS.nacar.hull).toBe(PALETTE.ink)
    // The visitor's choice is remembered by these: the first six were there before.
    expect(PAINT_IDS).toEqual(["nacar", "brasa", "marea", "jade", "cereza", "noche", "onix", "rally", "chicle", "monte", "cromo", "dulce"])
    expect(names).toEqual(["Nácar", "Brasa", "Marea", "Jade", "Cereza", "Noche", "Ónix", "Rally", "Chicle", "Monte", "Cromo", "Dulce"])
    expect(isPaintId("nacar")).toBe(true)
    expect(isPaintId("oro")).toBe(false)
    expect(isPaintId(null)).toBe(false)
  })

  it.each(PAINT_IDS)("%s keeps its volume: every step of the hull is lighter than the last, and all of it is seen on the void", (id) => {
    const tones = shipTones(id)
    const hull = Array.from({ length: TONE_STEPS[0] }, (_, i) => tones[toneId(0, i)])
    const light = hull.map((tone) => contrast(tone, PALETTE.void))
    for (let i = 1; i < light.length; i++) expect(light[i] / light[i - 1], `step ${i}`).toBeGreaterThan(1.06)
    expect(light[0]).toBeGreaterThan(1.4)
    expect(light[light.length - 1]).toBeGreaterThan(11)
    // From its darkest to its lightest there is room for a round shape.
    expect(light[light.length - 1] / light[0]).toBeGreaterThan(5)
  })

  it.each(PAINT_IDS)("%s hides what is behind it, and every character is lighter than its ground", (id) => {
    const [tones, grounds] = [shipTones(id), shipGrounds(id)]
    expect(grounds).toHaveLength(tones.length)
    for (let i = 0; i < tones.length; i++) {
      // Six figures and no more: nothing of the sky comes through.
      expect(grounds[i], `${i}`).toMatch(/^#[0-9a-f]{6}$/i)
      expect(contrast(tones[i], grounds[i]), `${i}`).toBeGreaterThan(1.5)
      expect(luminance(tones[i]), `${i}`).toBeGreaterThan(luminance(grounds[i]))
    }
    for (const material of [0, 1]) {
      for (let i = 1; i < TONE_STEPS[material]; i++) {
        expect(luminance(grounds[toneId(material, i)]), `${material} ${i}`).toBeGreaterThan(luminance(grounds[toneId(material, i - 1)]))
      }
    }
  })

  it.each(PAINT_IDS)("%s is cut out from the void and from every light of a galaxy", (id) => {
    const tones = shipTones(id)
    for (let i = 0; i < EDGE_TONES; i++) expect(shipGrounds(id)[EDGE_TONES + i]).toBe(PALETTE.void)
    // The lit part of its rim, on the band of night it lies on.
    for (const level of [TONE_STEPS[0] - 2, TONE_STEPS[0] - 1]) expect(contrast(tones[EDGE_TONES + level], PALETTE.void)).toBeGreaterThan(8)
    // That band is what a bright gas ends at, and the rim itself what a dark one does.
    for (const gas of [SKY.blush, SKY.ice]) expect(contrast(PALETTE.void, gas)).toBeGreaterThan(10)
    for (const gas of [SKY.magenta, SKY.violet]) expect(contrast(tones[EDGE_TONES + TONE_STEPS[0] - 1], gas)).toBeGreaterThan(3.8)
    for (const [name, gas] of Object.entries(SKY)) {
      expect(Math.max(differs(cellAt(id, 0, 3), gas), differs(cellAt(id, 1, 3), gas)), name).toBeGreaterThan(0.19)
    }
  })

  it("has no grey: what is not nearly white is full of colour", () => {
    for (const id of PAINT_IDS) {
      const { shadow, body, accent, glass } = PAINTS[id]
      for (const hex of [shadow, body, accent, glass, ...shipGrounds(id).slice(0, toneId(2, 0))]) expect(toOklch(hex)[1], `${id} ${hex}`).toBeGreaterThan(0.03)
    }
  })

  it("the green is the portals', and there is no mint beside the pink", () => {
    for (const id of PAINT_IDS) {
      const { shadow, body, hull, accent, glass, trail } = PAINTS[id]
      for (const hex of [shadow, body, hull, accent, glass, ...trail]) {
        const [, colour, hue] = toOklch(hex)
        if (colour > 0.03) expect(hue < 108 || hue > 190, `${id} ${hex}`).toBe(true)
      }
    }
  })

  it.each(PAINT_IDS)("the flame of %s burns from white to its colour, on a ground of its own", (id) => {
    const { trail } = PAINTS[id]
    expect(contrast(trail[0], PALETTE.void)).toBeGreaterThan(17)
    for (let i = 1; i < trail.length; i++) expect(luminance(trail[i])).toBeLessThan(luminance(trail[i - 1]))
    expect(toOklch(trail[2])[1]).toBeGreaterThan(0.1)
    TRAIL_SLOTS.forEach((slot, i) => {
      const ground = trailGrounds(id)[i]
      if (slot === "hot" || slot === "warm" || slot === "cool" || slot === "cold") expect(ground, slot).toMatch(/^#[0-9a-f]{6}$/i)
      if (slot.startsWith("sky") || slot.startsWith("puff")) expect(ground, slot).toBeUndefined()
    })
  })

  it("every paint has every tone, in the same places", () => {
    for (const id of PAINT_IDS) {
      // Inside it, and then the same ones for its outline.
      expect(EDGE_TONES).toBe(TONE_STEPS.reduce((a, b) => a + b, 0))
      expect(shipTones(id)).toHaveLength(EDGE_TONES * 2)
      expect(shipTones(id).slice(EDGE_TONES)).toEqual(shipTones(id).slice(0, EDGE_TONES))
      for (const tone of shipTones(id)) expect(tone).toMatch(/^#[0-9a-f]{6}$/i)
      expect(trailTones(id)).toHaveLength(TRAIL_SLOTS.length)
    }
  })

  it("no two look alike: the hull at half light, the wings or the trail tell them apart", () => {
    const look = (id: (typeof PAINT_IDS)[number]) => {
      const tones = shipTones(id)
      return [tones[toneId(0, 3)], tones[toneId(1, 4)], PAINTS[id].trail[2]]
    }
    for (const a of PAINT_IDS) {
      for (const b of PAINT_IDS) {
        if (a === b) continue
        const [p, q] = [look(a), look(b)]
        expect(p.reduce((sum, tone, i) => sum + apart(tone, q[i]), 0), `${a} ${b}`).toBeGreaterThan(0.6)
        const parts = (["body", "accent", "glass"] as const).map((part) => differs(PAINTS[a][part], PAINTS[b][part]))
        expect(parts.reduce((x, y) => x + y, 0), `${a} ${b}`).toBeGreaterThan(0.33)
      }
    }
  })

  it("what the ship stirs in the sky keeps the sky's colours, whatever its paint", () => {
    const sky = (id: (typeof PAINT_IDS)[number]) => trailTones(id).filter((_, i) => TRAIL_SLOTS[i].startsWith("sky"))
    for (const id of PAINT_IDS) expect(sky(id)).toEqual(sky("nacar"))
    expect(sky("nacar")).toContain(NEBULA.ice)
  })
})

describe("the trails", () => {
  const OWN = TRAIL_IDS.filter((id) => TRAILS[id].flame !== null)

  it("start with the one of the paint, and each has a short name", () => {
    expect(TRAIL_IDS).toEqual(["juego", "fuego", "hielo", "iris", "burbujas", "estrellas", "pixeles", "trenza"])
    expect(DEFAULT_TRAIL).toBe("juego")
    expect(new Set(TRAIL_IDS.map((id) => TRAILS[id].name)).size).toBe(8)
    // Four of them share a phone's width.
    for (const id of TRAIL_IDS) expect(TRAILS[id].name.length).toBeLessThanOrEqual(9)
    expect([isTrailId("iris"), isTrailId("humo"), isTrailId(null)]).toEqual([true, false, false])
    for (const paint of PAINT_IDS) expect(flameOf(paint)).toBe(PAINTS[paint].trail)
    expect(OWN).toHaveLength(7)
  })

  it.each(OWN)("%s burns from white to its colour, whatever the paint, and is seen on the void", (id) => {
    const flame = flameOf("jade", id)
    expect(flame).toEqual(flameOf("nacar", id))
    expect(contrast(flame[0], PALETTE.void)).toBeGreaterThan(17)
    for (let i = 1; i < flame.length; i++) expect(luminance(flame[i])).toBeLessThan(luminance(flame[i - 1]))
    expect(toOklch(flame[2])[1]).toBeGreaterThan(0.08)
    for (const tint of TRAILS[id].tints) expect(contrast(tint, PALETTE.void), tint).toBeGreaterThan(3)
  })

  it("none is green, in the flame or in what its form is made of", () => {
    for (const id of OWN) {
      for (const hex of [...flameOf("nacar", id), ...TRAILS[id].tints]) {
        const [, colour, hue] = toOklch(hex)
        if (colour > 0.03) expect(hue < 108 || hue > 190, `${id} ${hex}`).toBe(true)
      }
    }
  })

  it("no two share their colours", () => {
    for (const a of OWN) {
      for (const b of OWN) {
        if (a === b) continue
        const [p, q] = [flameOf("nacar", a), flameOf("nacar", b)]
        expect(p.reduce((sum, tone, i) => sum + differs(tone, q[i]), 0), `${a} ${b}`).toBeGreaterThan(0.25)
      }
    }
  })

  it("every one has every tone, and its own lie on a block of their colour", () => {
    for (const id of TRAIL_IDS) {
      expect(trailTones("nacar", id)).toHaveLength(TRAIL_SLOTS.length)
      TRAIL_SLOTS.forEach((slot, i) => {
        if (!slot.startsWith("tint")) return
        expect(trailGrounds("nacar", id)[i], `${id} ${slot}`).toMatch(/^#[0-9a-f]{6}$/i)
        expect(luminance(trailTones("nacar", id)[i])).toBeGreaterThan(luminance(trailGrounds("nacar", id)[i]!))
      })
    }
  })

  it("the ship's engines burn in it, on whatever paint, and nothing else of the ship changes", () => {
    const engines = [3, 5]
    for (const id of OWN) {
      const [own, other] = [shipTones("nacar"), shipTones("nacar", id)]
      const [grounds] = [shipGrounds("nacar", id)]
      TONE_STEPS.forEach((steps, material) => {
        for (let i = 0; i < steps; i++) {
          const at = toneId(material, i)
          if (!engines.includes(material)) expect(other[at]).toBe(own[at])
          expect(contrast(other[at], grounds[at]), `${id} ${material} ${i}`).toBeGreaterThan(1.5)
        }
      })
      expect(other[toneId(3, 1)]).toBe(flameOf("nacar", id)[2])
    }
  })
})

describe("the auras", () => {
  it("start with none, and each says how much room it takes", () => {
    expect(AURA_IDS).toEqual(["ninguna", "halo", "orbita", "prisma", "corona", "rayos", "lunas", "eco"])
    expect(new Set(AURA_IDS.map((id) => AURAS[id].name)).size).toBe(8)
    expect(DEFAULT_AURA).toBe(AURA_IDS[0])
    expect(AURAS[DEFAULT_AURA].reach).toBe(0)
    for (const id of AURA_IDS.slice(1)) {
      expect(AURAS[id].reach).toBeGreaterThan(0.56)
      expect(AURAS[id].reach).toBeLessThan(0.9)
    }
  })
})

it("nothing is painted with the old embers", () => {
  const root = join(process.cwd(), "src")
  const readers = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test.") && !file.startsWith("generated"))
    .filter((file) => /\bPORTAL\b/.test(readFileSync(join(root, file), "utf8")))
  expect(readers).toEqual(["shared/lib/palette.ts"])
  const css = readFileSync(join(root, "app/globals.css"), "utf8")
  expect(css).not.toMatch(/#(ffc15e|f7b05b|f7934c|cc5803|1f1300|0a0600|532801)/i)
})
