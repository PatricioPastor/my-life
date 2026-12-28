import { describe, expect, it } from "vitest"
import { createChance } from "@/features/ship/particles/emitters"
import { createBurst, SHARDS, type BurstSeed } from "./burst"
import { createHang, FORM_IDS, pickForm, RARE, type FormId } from "./forms"
import { ROCK_GLYPHS, ROCK_TONES } from "./looks"

/** A round rock of characters, as the burst receives it. */
const seed = (form: FormId | "cut" | "chips", count = 180, radius = 30): BurstSeed => ({
  form, radius, cell: { w: 4, h: 5 }, along: 0.4, turn: 0.3, seed: 5,
  shards: Array.from({ length: count }, (_, i) => {
    const [r, a] = [radius * Math.sqrt((i + 0.5) / count), i * 2.39996]
    return { x: r * Math.cos(a), y: r * Math.sin(a), glyph: i % ROCK_GLYPHS.length, tone: i % 7, crack: (i % 10) / 10, side: i % 2 ? 1 : -1 }
  }),
})
interface Mark { x: number; y: number; glyph: number; tone: number }
const picture = (burst: ReturnType<typeof createBurst>) => {
  const marks: Mark[] = []
  burst.each((x, y, glyph, tone) => marks.push({ x, y, glyph, tone }))
  return marks
}
const spread = (marks: Mark[]) => marks.reduce((sum, m) => sum + Math.hypot(m.x, m.y), 0) / Math.max(marks.length, 1)

describe("the forms a rock opens into", () => {
  it("are at least four, and one that is rare", () => {
    expect(new Set(FORM_IDS).size).toBeGreaterThanOrEqual(5)
    const chance = createChance(9)
    const seen: FormId[] = []
    for (let i = 0; i < 600; i++) seen.push(pickForm(chance, seen[seen.length - 1] ?? null))
    for (const id of FORM_IDS) expect(seen).toContain(id)
    const rare = seen.filter((id) => id === RARE).length / seen.length
    expect(rare).toBeGreaterThan(0.03)
    expect(rare).toBeLessThan(0.14)
    // Never the same twice in a row.
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
  })

  it.each(FORM_IDS)("%s stays near the rock and is not a blot: its characters are spread", (id) => {
    const hang = createHang()
    const cells = new Set<string>()
    hang.prepare(id, 0.4, 0.7)
    for (let i = 0; i < 180; i++) {
      hang.seat((i + 0.5) / 180, (i * 0.618) % 1)
      expect(Math.hypot(hang.x, hang.y)).toBeLessThan(1.35)
      expect(Number.isFinite(hang.near) && Number.isFinite(hang.hue)).toBe(true)
      cells.add(`${Math.round(hang.x * 14)},${Math.round(hang.y * 14)}`)
    }
    expect(cells.size).toBeGreaterThan(90)
  })

  it("no two look the same", () => {
    const hang = createHang()
    const maps = FORM_IDS.map((id) => {
      hang.prepare(id, 0.4, 0.7)
      return new Set(Array.from({ length: 200 }, (_, i) => {
        hang.seat((i + 0.5) / 200, (i * 0.618) % 1)
        return `${Math.round(hang.x * 6)},${Math.round(hang.y * 6)}`
      }))
    })
    for (let a = 0; a < maps.length; a++) {
      for (let b = a + 1; b < maps.length; b++) {
        const common = [...maps[a]].filter((k) => maps[b].has(k)).length
        expect(common / Math.min(maps[a].size, maps[b].size), `${FORM_IDS[a]} ${FORM_IDS[b]}`).toBeLessThan(0.75)
      }
    }
  })
})

describe.each([...FORM_IDS, "cut"] as const)("a rock that opens: %s", (form) => {
  it("starts as it was, opens, hangs almost still, falls in, and leaves nothing", () => {
    const burst = createBurst()
    const from = seed(form)
    burst.begin(from)
    const start = picture(burst)
    for (const { x, y, glyph } of from.shards.slice(0, 40)) {
      if (form !== "cut") expect(start.some((m) => m.glyph === glyph && Math.hypot(m.x - x, m.y - y) < 1)).toBe(true)
    }
    const { hang, end } = burst.times
    const speeds: number[] = []
    let before = 0
    let widest = 0
    for (let t = 0; t < end + 0.1; t += 1 / 60) {
      burst.step(1 / 60)
      const now = spread(picture(burst))
      speeds.push(Math.abs(now - before) * 60)
      before = now
      widest = Math.max(widest, now)
    }
    const at = (from: number, to: number) => Math.max(...speeds.slice(Math.round(from * 60), Math.round(to * 60)))
    if (form !== "cut") expect(widest).toBeGreaterThan(30 * 0.6)
    // While it hangs it is much slower than when it opened.
    if (form !== "cut") expect(at(hang[0], hang[1])).toBeLessThan(at(0.1, hang[0]) * 0.6)
    expect(burst.alive).toBe(false)
    expect(picture(burst)).toHaveLength(0)
  })

  it("draws only characters and tones that exist, on its stage", () => {
    const burst = createBurst()
    burst.begin(seed(form))
    for (let i = 0; i < 240; i++) {
      burst.step(1 / 60)
      for (const m of picture(burst)) {
        expect(m.glyph).toBeGreaterThanOrEqual(0)
        expect(m.glyph).toBeLessThan(ROCK_GLYPHS.length)
        expect(m.tone).toBeLessThan(ROCK_TONES.length)
        expect(Math.max(Math.abs(m.x), Math.abs(m.y))).toBeLessThan(burst.reach)
      }
    }
  })

  it("is the same picture at any frame rate", () => {
    const [a, b] = [createBurst(), createBurst()]
    a.begin(seed(form))
    b.begin(seed(form))
    for (let i = 0; i < 60; i++) a.step(1 / 60)
    for (let i = 0; i < 30; i++) b.step(1 / 30)
    const [p, q] = [picture(a), picture(b)]
    expect(p.length).toBe(q.length)
    p.forEach((m, i) => expect(Math.hypot(m.x - q[i].x, m.y - q[i].y)).toBeLessThan(0.01))
  })
})

describe("a burst", () => {
  it("never holds more than its room, and fewer when the device is slow", () => {
    const burst = createBurst()
    burst.begin(seed("flor", SHARDS + 300, 45))
    burst.step(0.8)
    const full = picture(burst).length
    burst.setQuality(2)
    burst.begin(seed("flor", SHARDS + 300, 45))
    burst.step(0.8)
    expect(picture(burst).length).toBeLessThan(full * 0.7)
  })

  it("a chip off a rock is small and soon over", () => {
    const burst = createBurst()
    burst.begin(seed("chips", 0))
    burst.step(0.05)
    expect(picture(burst).length).toBeGreaterThan(3)
    expect(picture(burst).length).toBeLessThan(40)
    burst.step(0.6)
    expect(burst.alive).toBe(false)
  })
})
