import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { TRAIL_SLOTS, trailTones } from "../particles/particles"
import { shipTones, TONE_STEPS, toneId } from "../solid/tones"
import { AURA_IDS, AURAS, DEFAULT_AURA } from "./auras"
import { DEFAULT_PAINT, isPaintId, PAINT_IDS, PAINTS } from "./paints"

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(linear) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const apart = (a: string, b: string) => {
  const [p, q] = [hexToRgb(a), hexToRgb(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

describe("the paints", () => {
  it("are six, with short names, and the first one is the sky's", () => {
    expect(PAINT_IDS).toHaveLength(6)
    expect(DEFAULT_PAINT).toBe("nacar")
    const names = PAINT_IDS.map((id) => PAINTS[id].name)
    expect(new Set(names).size).toBe(6)
    // Six of them share a phone's width.
    for (const name of names) expect(name.length).toBeLessThanOrEqual(6)
    const { shadow, hull, trail } = PAINTS.nacar
    expect([shadow, hull, ...trail]).toEqual(["#2A3040", PALETTE.ink, PALETTE.ink, NEBULA.ice, NEBULA.blush, NEBULA.hot])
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

  it("the cabin's light is the same yellow in all of them", () => {
    for (const id of PAINT_IDS) expect(shipTones(id)[toneId(2, 2)]).toBe(PALETTE.signal)
  })

  it("every paint has every tone, in the same places", () => {
    for (const id of PAINT_IDS) {
      expect(shipTones(id)).toHaveLength(TONE_STEPS.reduce((a, b) => a + b, 0))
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
      }
    }
  })

  it("what the ship stirs in the sky keeps the sky's colours, whatever its paint", () => {
    const sky = (id: (typeof PAINT_IDS)[number]) => trailTones(id).filter((_, i) => TRAIL_SLOTS[i].startsWith("sky"))
    for (const id of PAINT_IDS) expect(sky(id)).toEqual(sky("nacar"))
    expect(sky("nacar")).toContain(NEBULA.ice)
  })
})

describe("the auras", () => {
  it("start with none, and each says how much room it takes", () => {
    expect(AURA_IDS).toHaveLength(4)
    expect(DEFAULT_AURA).toBe(AURA_IDS[0])
    expect(AURAS[DEFAULT_AURA].reach).toBe(0)
    for (const id of AURA_IDS.slice(1)) {
      expect(AURAS[id].reach).toBeGreaterThan(0.56)
      expect(AURAS[id].reach).toBeLessThan(0.9)
    }
  })
})

it("nothing outside the ship reads the old embers", () => {
  const root = join(process.cwd(), "src")
  const readers = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test.") && !file.startsWith("generated") && !file.startsWith("features/ship/"))
    .filter((file) => /\b(PORTAL|EMBER_GAS)\b/.test(readFileSync(join(root, file), "utf8")))
  expect(readers).toEqual(["shared/lib/palette.ts"])
  const css = readFileSync(join(root, "app/globals.css"), "utf8")
  expect(css).not.toMatch(/#(ffc15e|f7b05b|f7934c|cc5803|1f1300|0a0600|532801)/i)
})
