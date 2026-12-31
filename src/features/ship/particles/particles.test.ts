import { describe, expect, it } from "vitest"
import { restAt, STEP_S } from "../flight/flight"
import { TRAIL_IDS, type TrailId } from "../looks/trails"
import { createChance, createTrail } from "./emitters"
import { createPool, KINDS, lineGlyph, PARTICLE_GLYPHS, TRAIL_SLOTS, type Pool } from "./particles"

const list = (pool: Pool) => {
  const out: { x: number; y: number; glyph: string; tone: string }[] = []
  pool.each((x, y, glyph, tone) => out.push({ x, y, glyph: PARTICLE_GLYPHS[glyph], tone: TRAIL_SLOTS[tone] }))
  return out
}
const NOZZLES = [{ x: -50, y: -10, dx: -1, dy: 0 }, { x: -50, y: 10, dx: -1, dy: 0 }]

describe("the particles", () => {
  it("never pass the pool's size: the oldest gives its place", () => {
    const pool = createPool(20)
    for (let i = 0; i < 500; i++) pool.emit("exhaust", i, 0, 0, 0, 1)
    expect(pool.alive).toBe(20)
    expect(list(pool).map((p) => p.x).sort((a, b) => a - b)[0]).toBe(480)
  })

  it("all die, and are gone in under a second and a half", () => {
    const pool = createPool(300)
    const trail = createTrail(pool, createChance(1))
    for (let i = 0; i < 3; i++) trail.bump(0, 0, 1, 0, 1)
    trail.muzzle(restAt(0, 0, 0), 0, 0, 1, 0)
    trail.brake({ ...restAt(0, 0, 0), vx: 300 }, 1, 100)
    expect(pool.alive).toBeGreaterThan(80)
    for (let t = 0; t < 1; t += STEP_S) pool.step(STEP_S, null)
    expect(pool.alive).toBe(0)
    expect(list(pool)).toEqual([])
  })

  it("every kind has characters and tones for its whole life", () => {
    for (const kind of KINDS) {
      const pool = createPool(1)
      pool.emit(kind, 0, 0, 40, 0, 0.5)
      while (pool.alive > 0) {
        for (const p of list(pool)) {
          expect(p.glyph).toBeTruthy()
          expect(p.tone).toBeTruthy()
        }
        pool.step(STEP_S, null)
      }
    }
  })

  it("a flame drags its next colour behind it, and what only sits there drags nothing", () => {
    const pool = createPool(4)
    pool.emit("exhaust", 0, 0, 300, 0, 0.5)
    pool.step(0.05, null)
    const [behind, head, ...rest] = list(pool)
    expect(rest).toEqual([])
    expect(head.x - behind.x).toBeGreaterThan(4)
    expect(head.x - behind.x).toBeLessThan(12)
    expect(TRAIL_SLOTS.indexOf(behind.tone as never)).toBeGreaterThanOrEqual(TRAIL_SLOTS.indexOf(head.tone as never))
    pool.clear()
    pool.emit("exhaust", 0, 0, 0, 0, 0.5)
    pool.emit("spark", 0, 0, 300, 0, 0.5)
    pool.step(0.05, null)
    expect(list(pool)).toHaveLength(2)
  })

  it("a line runs along its movement", () => {
    expect([lineGlyph(1, 0), lineGlyph(1, 1), lineGlyph(0, 1), lineGlyph(1, -1), lineGlyph(-1, 0), lineGlyph(-1, 1)]).toEqual(
      ["-", "\\", "|", "/", "-", "/"],
    )
  })

  it("nothing is left without a cause: a still ship leaves no trail", () => {
    const pool = createPool(200)
    const trail = createTrail(pool)
    for (let i = 0; i < 600; i++) trail.step(STEP_S, restAt(0, 0, 0), NOZZLES, 100)
    expect(pool.alive).toBe(0)
  })

  it("exhaust leaves from the engines, and more thrust is more of it", () => {
    const burn = (thrust: number) => {
      const pool = createPool(500)
      const trail = createTrail(pool)
      for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), thrust }, NOZZLES, 100)
      return pool
    }
    const [idle, full] = [burn(0.25), burn(1)]
    expect(full.alive).toBeGreaterThan(idle.alive * 3)
    for (const p of list(full)) {
      expect(p.x).toBeCloseTo(250, -1.2)
      expect(Math.abs(p.y - 200)).toBeLessThan(18)
    }
    full.step(0.1, null)
    expect(Math.max(...list(full).map((p) => p.x))).toBeLessThan(250)
  })

  it("boosted the exhaust is longer, thicker and hotter, and gone in under a second all the same", () => {
    const burn = (boost: number) => {
      const pool = createPool(600)
      const trail = createTrail(pool)
      for (let i = 0; i < 60; i++) {
        trail.step(STEP_S, { ...restAt(300, 200, 0), thrust: 1, boost }, NOZZLES, 100)
        pool.step(STEP_S, null)
      }
      const left = list(pool)
      const share = (tones: string[]) => left.filter((p) => tones.includes(p.tone)).length / left.length
      const far = Math.min(...left.map((p) => p.x))
      for (let t = 0; t < 0.99; t += STEP_S) pool.step(STEP_S, null)
      return { count: left.length, far, hot: share(["hot", "warm"]), after: pool.alive }
    }
    const [plain, fast] = [burn(0), burn(1)]
    expect(fast.count).toBeGreaterThan(plain.count * 1.2)
    expect(250 - fast.far).toBeGreaterThan((250 - plain.far) * 1.25)
    expect(fast.hot).toBeGreaterThan(plain.hot)
    expect([plain.after, fast.after]).toEqual([0, 0])
  })

  it("a drift throws sparks from the side it slides to, more the more it slips, and none from the other", () => {
    const slip = (slide: number) => {
      const pool = createPool(500)
      const trail = createTrail(pool)
      // The nose to the right, sliding down the screen: its right side.
      for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), slide, drift: 1 }, NOZZLES, 100)
      return list(pool)
    }
    const [little, much, other] = [slip(0.3), slip(0.8), slip(-0.8)]
    expect(little.length).toBeGreaterThan(3)
    expect(much.length).toBeGreaterThan(little.length * 2)
    expect(much.every((p) => p.y > 205)).toBe(true)
    expect(other.every((p) => p.y < 195)).toBe(true)
    expect(slip(0.02)).toEqual([])
  })

  it("in reverse it puffs ahead, from both sides of the nose, and the engines are out", () => {
    const pool = createPool(500)
    const trail = createTrail(pool)
    for (let i = 0; i < 60; i++) trail.step(STEP_S, { ...restAt(300, 200, 0), thrust: -0.6 }, NOZZLES, 100)
    const born = list(pool)
    expect(born.length).toBeGreaterThan(8)
    expect(born.every((p) => p.x > 330)).toBe(true)
    expect(born.some((p) => p.y > 210) && born.some((p) => p.y < 190)).toBe(true)
  })

  it("a mote shaken off its place comes back to it, also when the sky moves meanwhile", () => {
    const pool = createPool(4)
    pool.emit("mote", 100, 100, 300, -200, 1.1)
    let far = 0
    for (let t = 0; t < 1; t += STEP_S) {
      if (Math.abs(t - 0.3) < STEP_S / 2) pool.slide(40, 10)
      pool.step(STEP_S, null)
      const [p] = list(pool)
      if (t < 0.29) far = Math.max(far, Math.hypot(p.x - 100, p.y - 100))
    }
    expect(far).toBeGreaterThan(18)
    const [p] = list(pool)
    expect(Math.hypot(p.x - 140, p.y - 110)).toBeLessThan(5)
  })

  it("a ring is drawn along its own round, not along its way out", () => {
    const pool = createPool(4)
    pool.emit("ring", 0, 0, 100, 0, 0.5)
    pool.emit("ring", 0, 0, 0, 100, 0.5)
    expect(list(pool).map((p) => p.glyph)).toEqual(["|", "-"])
  })

  it("dust appears along the way and parts as the ship passes", () => {
    const pool = createPool(200)
    const trail = createTrail(pool, createChance(3))
    const s = { ...restAt(0, 0, 0), vx: 300 }
    const spread: number[] = []
    for (let i = 0; i < 200; i++) {
      s.x += s.vx * STEP_S
      trail.step(STEP_S, s, [], 100)
      if (i === 20) spread.push(Math.max(...list(pool).map((p) => Math.abs(p.y))))
      pool.step(STEP_S, { x: s.x, y: s.y, speed: 1 })
    }
    const behind = list(pool).filter((p) => p.x < s.x)
    expect(behind.length).toBeGreaterThan(3)
    expect(Math.max(...behind.map((p) => Math.abs(p.y)))).toBeGreaterThan(spread[0])
  })

  it("the same flight leaves the same trail", () => {
    const once = () => {
      const pool = createPool(100)
      createTrail(pool).bump(0, 0, 0, 1, 1)
      return list(pool)
    }
    expect(once()).toEqual(once())
  })

  describe("the forms of a trail", () => {
    /** A ship that flies to the right for a while with one of them. */
    const fly = (form: TrailId, nozzles = NOZZLES, seconds = 0.6, after = 0) => {
      const pool = createPool(360)
      const trail = createTrail(pool, createChance(5), form)
      const s = { ...restAt(0, 200, 0), vx: 400, thrust: 1 }
      for (let t = 0; t < seconds; t += STEP_S) {
        s.x += s.vx * STEP_S
        trail.step(STEP_S, s, nozzles, 100)
        pool.step(STEP_S, null)
      }
      for (let t = 0; t < after; t += STEP_S) pool.step(STEP_S, null)
      return { pool, s, all: list(pool).filter((p) => !p.tone.startsWith("sky")) }
    }

    it.each(TRAIL_IDS)("%s goes out behind the ship, and is gone in under a second", (form) => {
      const { s, all, pool } = fly(form)
      expect(all.length).toBeGreaterThan(20)
      expect(pool.alive).toBeLessThan(200)
      for (const p of all) {
        expect(p.glyph).toBeTruthy()
        expect(p.tone).toBeTruthy()
        expect(p.x).toBeLessThan(s.x - 20)
        expect(Math.abs(p.y - 200)).toBeLessThan(75)
      }
      expect(fly(form, NOZZLES, 0.6, 0.99).pool.alive).toBe(0)
    })

    it("each is made of its own characters and tones", () => {
      const marks = TRAIL_IDS.map((form) => {
        const { all } = fly(form)
        const count = new Map<string, number>()
        for (const { glyph, tone } of all) count.set(`${glyph} ${tone}`, (count.get(`${glyph} ${tone}`) ?? 0) + 1 / all.length)
        return count
      })
      marks.forEach((a, i) =>
        marks.slice(i + 1).forEach((b, k) => {
          const shared = [...a].reduce((sum, [mark, share]) => sum + Math.min(share, b.get(mark) ?? 0), 0)
          expect(shared, `${TRAIL_IDS[i]} ${TRAIL_IDS[i + 1 + k]}`).toBeLessThan(0.6)
        }),
      )
    })

    it("the bands of iris lie side by side in the order of the sky, whole from one engine and half from each of two", () => {
      const order = (nozzles: typeof NOZZLES) => {
        const at = new Map<string, number[]>()
        for (const { tone, y } of fly("iris", nozzles).all) at.set(tone, [...(at.get(tone) ?? []), y])
        return [...at].map(([tone, ys]) => [tone, ys.reduce((a, b) => a + b, 0) / ys.length] as const).sort((a, b) => a[1] - b[1]).map(([tone]) => tone)
      }
      const bands = ["tint 5", "tint 4", "tint 3", "tint 2", "tint 1"]
      expect(order(NOZZLES)).toEqual(bands)
      expect(order([{ x: -50, y: 0, dx: -1, dy: 0 }])).toEqual(bands)
    })

    it("the squares stay on one grid, that goes with the sky", () => {
      const { pool, all } = fly("pixeles")
      const steps = (values: number[], step: number) => new Set(values.map((v) => (((v % step) + step) % step).toFixed(1))).size
      // As wide as a cell of a ship of this size.
      const [w, h] = [(7 * 100) / 108, (9 * 100) / 108]
      expect(steps(all.map((p) => p.x), w)).toBeLessThanOrEqual(2)
      expect(steps(all.map((p) => p.y), h)).toBeLessThanOrEqual(2)
      pool.slide(3.5, -2)
      const moved = list(pool).filter((p) => !p.tone.startsWith("sky"))
      moved.forEach((p, i) => {
        expect(p.x - all[i].x).toBeCloseTo(3.5, 3)
        expect(p.y - all[i].y).toBeCloseTo(-2, 3)
      })
    })

    it("a line is as dense however fast it is drawn, and a slow device draws less of all of them", () => {
      for (const form of TRAIL_IDS) {
        const count = (density: number) => {
          const pool = createPool(600)
          const trail = createTrail(pool, createChance(5), form)
          trail.setDensity(density)
          for (let i = 0; i < 40; i++) trail.step(STEP_S, { ...restAt(0, 200, 0), thrust: 1 }, NOZZLES, 100)
          return pool.alive
        }
        expect(count(0.45), form).toBeLessThan(count(1))
      }
      const { all } = fly("trenza", [{ x: -50, y: 0, dx: -1, dy: 0 }])
      const xs = [...new Set(all.map((p) => Math.round(p.x)))].sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThan(12)
    })
  })
})
