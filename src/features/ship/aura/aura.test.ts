import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { AURA_IDS, AURAS, type AuraId } from "../looks/auras"
import { PAINT_IDS } from "../looks/paints"
import { flameOf, TRAIL_IDS } from "../looks/trails"
import { BLANK, createCells, readCells } from "../solid/glyph-cells"
import { GLYPHS } from "../solid/glyph-shapes"
import { createRaster, createRasterizer, SAMPLES_X, SAMPLES_Y } from "../solid/rasterize"
import { shipFrame } from "../solid/ship-painter"
import { SHIP_IDS, type ShipId } from "../ships/catalog"
import { shipModel } from "../ships/models"
import { auraFrame, auraGrounds, auraTones, createAura, type Weather } from "./aura"

const WORN = AURA_IDS.filter((id): id is Exclude<AuraId, "ninguna"> => id !== "ninguna")
const CALM: Weather = { thrust: 0, speed: 0, turn: 0, vx: 0, vy: 0 }
const SIZE = 96
const FLAME = flameOf("nacar")

/** An aura on a real ship, drawn at a heading. */
function worn(id: (typeof WORN)[number], ship: ShipId = "ballena", heading = 0.6, solid = true) {
  const hull = shipFrame(SIZE)
  const raster = createRaster(hull.cols, hull.rows)
  createRasterizer(shipModel(ship).mesh).draw(raster, { heading, pitch: 0, roll: 0 }, ((SIZE / 2) * SAMPLES_X) / hull.cellW, ((SIZE / 2) * SAMPLES_Y) / hull.cellH)
  const cells = createCells(hull.cols, hull.rows)
  readCells(raster, cells, 0.2)
  const nearAt = (x: number, y: number) => {
    const [col, row] = [Math.floor((x / hull.cellW) * SAMPLES_X + raster.width / 2), Math.floor((y / hull.cellH) * SAMPLES_Y + raster.height / 2)]
    return col < 0 || row < 0 || col >= raster.width || row >= raster.height ? 0 : raster.near[row * raster.width + col]
  }
  const aura = createAura(id, SIZE, hull, cells, solid ? nearAt : () => 0)
  aura.wrap(1)
  aura.fill(1)
  const frame = auraFrame(SIZE)
  const list = () =>
    [...aura.cells.glyphs].flatMap((g, i) => {
      if (g === BLANK) return []
      const [col, row] = [i % frame.cols, Math.floor(i / frame.cols)]
      const [x, y] = [(col + 0.5 - frame.cols / 2) * frame.cellW, (row + 0.5 - frame.rows / 2) * frame.cellH]
      return [{ i, x, y, glyph: GLYPHS[g], tone: aura.cells.tones[i], onHull: nearAt(x, y) > 0 }]
    })
  const run = (seconds: number, weather: Weather) => {
    for (let t = 0; t < seconds; t += 1 / 60) aura.step(1 / 60, weather)
    aura.fill(1)
  }
  return { aura, frame, list, run }
}
const looks = (aura: { cells: { glyphs: Uint8Array; tones: Uint8Array } }) => [...aura.cells.glyphs].map((g, i) => (g === BLANK ? -1 : g * 256 + aura.cells.tones[i]))

it("its grid and the ship's are the same one", () => {
  const [hull, frame] = [shipFrame(SIZE), auraFrame(SIZE)]
  expect([frame.cellW, frame.cellH]).toEqual([hull.cellW, hull.cellH])
  expect((frame.cols - hull.cols) % 2).toBe(0)
  expect(frame.width).toBeGreaterThan(hull.width)
})

describe.each(WORN)("the aura %s", (id) => {
  it("is there, at rest stays within the room it asks for, and only uses characters and tones it has", () => {
    for (const ship of SHIP_IDS) {
      for (const heading of [0, 0.8, 1.6, 2.9, 4.4]) {
        const all = worn(id, ship, heading).list()
        expect(all.length).toBeGreaterThan(30)
        const reach = AURAS[id].reach * SIZE
        for (const { x, y, tone } of all) {
          expect(Math.hypot(x, y), `${ship} ${heading}`).toBeLessThanOrEqual(reach + 4)
          expect(auraTones(id, FLAME)[tone]).toMatch(/^#[0-9a-f]{6}$/i)
        }
      }
    }
  })

  it("changes a few characters at a time at rest, never all at once", () => {
    const { aura, run } = worn(id)
    let changed = 0
    let shown = 0
    for (let i = 0; i < 30; i++) {
      const before = looks(aura)
      run(0.1, CALM)
      const after = looks(aura)
      changed += after.filter((v, k) => v !== before[k]).length
      shown += after.filter((v) => v !== -1).length
    }
    expect(changed).toBeGreaterThan(0)
    expect(changed / shown).toBeLessThan(0.2)
  })

  it("answers to thrust and to a shot, and calms down after", () => {
    const { aura, list, run } = worn(id)
    run(1, CALM)
    expect(aura.stirred).toBe(false)
    const light = auraTones(id, FLAME).map((tone) => hexToRgb(tone).reduce((a, b) => a + b, 0))
    const weight = () => list().reduce((sum, { tone }) => sum + light[tone], 0)
    const calm = weight()
    const still = looks(aura)
    aura.shot()
    aura.fill(1)
    expect(aura.stirred).toBe(true)
    expect(looks(aura)).not.toEqual(still)
    run(2, CALM)
    expect(aura.stirred).toBe(false)
    run(1, { thrust: 1, speed: 1, turn: 0, vx: 400, vy: 0 })
    expect(aura.stirred).toBe(true)
    expect(weight()).toBeGreaterThan(calm * 1.05)
    run(3, CALM)
    expect(aura.stirred).toBe(false)
  })

  it("has a tone for every one it uses in every paint and trail, and what is under each", () => {
    const count = auraTones(id, FLAME).length
    for (const paint of PAINT_IDS) for (const trail of TRAIL_IDS) expect(auraTones(id, flameOf(paint, trail))).toHaveLength(count)
    expect(auraGrounds(id, FLAME)?.length ?? count).toBe(count)
  })
})

describe("where they go", () => {
  it.each(["halo", "prisma", "corona"] as const)("%s goes round the ship and never over it", (id) => {
    for (const ship of SHIP_IDS) {
      const all = worn(id, ship).list()
      expect(all.filter((c) => c.onHull).length / all.length).toBeLessThan(0.06)
      // On every side of it.
      for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(all.some((c) => c.x * sx + c.y * sy > SIZE * 0.3)).toBe(true)
    }
  })

  it.each(["halo", "prisma", "corona"] as const)("%s streams behind when the ship runs", (id) => {
    const { list, run } = worn(id)
    run(1, { thrust: 1, speed: 1, turn: 0, vx: 400, vy: 0 })
    const all = list()
    const far = (side: number) => Math.max(...all.map((c) => c.x * side))
    expect(far(-1)).toBeGreaterThan(far(1) * 1.05)
  })

  it("the orbit passes in front of the hull on one side and behind it on the other", () => {
    for (const ship of SHIP_IDS) {
      for (const heading of [0.2, 1.4, 3.1, 4.9]) {
        const seen = worn("orbita", ship, heading).list().filter((c) => c.onHull)
        const all = worn("orbita", ship, heading, false).list().filter((c) => c.onHull)
        expect(seen.length, `${ship} in front`).toBeGreaterThan(5)
        expect(all.length - seen.length, `${ship} behind`).toBeGreaterThan(5)
      }
    }
  })

  it("in front of the hull the orbit is a band of the flame's colour, and never a cut in it", () => {
    const night = auraGrounds("orbita", FLAME)![0]
    const { list } = worn("orbita")
    const over = list().filter((c) => c.onHull)
    expect(over.length).toBeGreaterThan(5)
    for (const { tone } of over) expect(auraGrounds("orbita", FLAME)![tone]).not.toBe(night)
    expect(list().filter((c) => !c.onHull && auraGrounds("orbita", FLAME)![c.tone] === night).length).toBeGreaterThan(20)
    for (const paint of PAINT_IDS) expect(auraGrounds("orbita", flameOf(paint))).toHaveLength(auraTones("orbita", flameOf(paint)).length)
    expect(auraGrounds("halo", FLAME)).toBeUndefined()
  })

  it("the prism's hue slides with speed and with turning, and stays put at rest", () => {
    const hues = (weather: Weather) => {
      const { aura, run } = worn("prisma")
      const before = aura.hue
      run(1, weather)
      return aura.hue - before
    }
    expect(Math.abs(hues(CALM))).toBeLessThan(0.05)
    expect(hues({ ...CALM, speed: 1, vx: 400 })).toBeGreaterThan(0.2)
    expect(Math.abs(hues({ ...CALM, turn: 1 }))).toBeGreaterThan(0.2)
    expect(hues({ ...CALM, turn: 1 }) * hues({ ...CALM, turn: -1 })).toBeLessThan(0)
  })

  it("the moons pass in front of the ship and behind it", () => {
    const { aura, list } = worn("lunas")
    let [front, hidden, most] = [0, 0, 0]
    for (let i = 0; i < 60; i++) {
      for (let k = 0; k < 6; k++) aura.step(1 / 6, { ...CALM, thrust: 1 })
      aura.fill(1)
      const all = list()
      const over = all.filter((c) => c.onHull).length
      if (over > 8) front++
      most = Math.max(most, all.length)
      if (all.length < most * 0.75) hidden++
    }
    expect(front).toBeGreaterThan(3)
    expect(hidden).toBeGreaterThan(3)
  })

  it("the rays are never twice in the same place, and leave from the hull", () => {
    const { list, run } = worn("rayos")
    const places = new Set<string>()
    for (let i = 0; i < 6; i++) {
      run(3.9, CALM)
      const all = list()
      expect(all.length).toBeGreaterThan(12)
      expect(all.every((c) => !c.onHull)).toBe(true)
      places.add(all.map((c) => c.i).join())
    }
    expect(places.size).toBe(6)
  })

  it("the echoes stand on both sides of the ship at rest, and both follow it when it runs", () => {
    const { list, run } = worn("eco", "ballena", 1.57)
    const sides = (all: { x: number }[]) => [all.filter((c) => c.x < 0).length, all.filter((c) => c.x > 0).length]
    const [left, right] = sides(list())
    expect(Math.min(left, right)).toBeGreaterThan(15)
    run(1, { thrust: 1, speed: 1, turn: 0, vx: 400, vy: 0 })
    const [behind, ahead] = sides(list())
    expect(behind).toBeGreaterThan(ahead * 4)
  })

  it("no two are alike in form", () => {
    const shapes = WORN.map((id) => new Set(worn(id).list().map((c) => c.i)))
    shapes.forEach((a, i) =>
      shapes.slice(i + 1).forEach((b, k) => {
        const both = [...a].filter((cell) => b.has(cell)).length
        expect(both / Math.min(a.size, b.size), `${WORN[i]} ${WORN[i + 1 + k]}`).toBeLessThan(0.75)
      }),
    )
  })
})
