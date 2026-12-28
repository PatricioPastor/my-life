import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets/content"
import {
  foldedOffset, HIDDEN_REGION_IDS, hiddenRegions, homeOffset, MAX_PARALLAX_PX, nearestCopy, offsetOf, offsetOfPlace, onScreen, regionsInView,
  revealOffset, viewOf, worldSize,
} from "./world"

const VIEWPORTS = [[360, 640], [390, 844], [640, 360], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const
const SIZE = { width: 1440, height: 900 }
const WORLD = { x: 3744, y: 1980 }
/** Every side and corner of the world, near and after many rounds of it. */
const ROUNDS = [0, 1, -1, 7, -40_000].flatMap((x) => [0, 1, -1, -3].map((y) => ({ x, y })))

describe("worldSize", () => {
  it("is 2.6 screens wide and 2.2 tall, 2.6 on a side under 640 px, and always whole pixels", () => {
    expect(worldSize(SIZE)).toEqual(WORLD)
    expect(worldSize({ width: 390, height: 844 })).toEqual({ x: 1014, y: 1857 })
    expect(worldSize({ width: 640, height: 360 })).toEqual({ x: 1664, y: 936 })
    for (const [width, height] of VIEWPORTS) {
      const { x, y } = worldSize({ width, height })
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true)
    }
  })
})

describe("nearestCopy", () => {
  it("is never more than half a round away, and always whole rounds from where it was", () => {
    for (const to of [0, 10, -4000, 91_234.5]) {
      const copy = nearestCopy(100, to, 3744)
      expect(Math.abs(copy - to)).toBeLessThanOrEqual(3744 / 2)
      expect((copy - 100) % 3744).toBeCloseTo(0)
    }
    expect(Object.is(nearestCopy(0, -5, 3744), 0)).toBe(true)
  })
})

describe("the way back", () => {
  it("is the shortest one: on past the seam when that is nearer", () => {
    expect(homeOffset({ x: 0, y: 0 }, SIZE)).toEqual({ x: 0, y: 0 })
    expect(homeOffset({ x: -1500, y: 700 }, SIZE)).toEqual({ x: 0, y: 0 })
    expect(homeOffset({ x: -2000, y: 1100 }, SIZE)).toEqual({ x: -WORLD.x, y: WORLD.y })
    expect(foldedOffset({ x: -2000, y: 1100 }, SIZE)).toEqual({ x: 1744, y: -880 })
  })

  it("is nothing at every copy of the resting view", () => {
    for (const { x, y } of ROUNDS) {
      const offset = { x: x * WORLD.x, y: y * WORLD.y }
      expect(foldedOffset(offset, SIZE)).toEqual({ x: 0, y: 0 })
      expect(viewOf(offset, SIZE)).toEqual({ x: 0, y: 0 })
    }
  })
})

describe("viewOf", () => {
  it("says how far the view has gone, in screens with y up: the picture goes left when the view goes right", () => {
    expect(viewOf({ x: -144, y: 90 }, SIZE)).toEqual({ x: 0.1, y: 0.1 })
    expect(viewOf({ x: -144 + 3 * WORLD.x, y: 90 - WORLD.y }, SIZE)).toEqual({ x: 0.1, y: 0.1 })
  })
})

describe("what hangs in the sky", () => {
  it("looks the same wherever the world comes round, at every side and corner and after thousands of rounds", () => {
    for (const [width, height] of VIEWPORTS) {
      const size = { width, height }
      const world = worldSize(size)
      for (const near of [{ x: 0, y: 0 }, { x: world.x / 2 - 3, y: 5 }, { x: -world.x / 2 + 3, y: world.y / 2 - 2 }, { x: 90, y: -world.y / 2 + 1 }]) {
        for (const f of FACETS) {
          const here = onScreen(f, near, size)
          for (const { x, y } of ROUNDS) {
            const there = onScreen(f, { x: near.x + x * world.x, y: near.y + y * world.y }, size)
            expect(there.x).toBeCloseTo(here.x, 6)
            expect(there.y).toBeCloseTo(here.y, 6)
          }
        }
      }
    }
  })

  it("changes copies only far out of the screen: over a whole round no star ever jumps where it can be seen", () => {
    for (const [width, height] of VIEWPORTS) {
      const size = { width, height }
      const world = worldSize(size)
      for (const way of [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0.6 }, { x: -1, y: 1 }]) {
        for (const f of FACETS) {
          let was: { x: number; y: number } | null = null
          for (let i = 0; i <= 2 * Math.max(world.x, world.y); i += 9) {
            const at = onScreen(f, { x: way.x * i, y: way.y * i }, size)
            const seen = (p: { x: number; y: number }) => p.x > -0.25 && p.x < 1.25 && p.y > -0.25 && p.y < 1.25
            if (was && (seen(at) || seen(was))) {
              const step = Math.hypot((at.x - was.x) * width, (at.y - was.y) * height)
              if (step > 13) throw new Error(`${f.id} jumped ${step.toFixed(0)} px at ${i} in ${width}x${height}`)
            }
            was = at
          }
        }
      }
    }
  })

  it("is drawn whole rounds from where the pan takes it, so its pixels never change", () => {
    const at = { x: 1080, y: 495 }
    for (const offset of [{ x: 2500, y: -1700 }, { x: -9_000_003, y: 41 }]) {
      const moved = offsetOf(at, offset, SIZE)
      expect(Math.abs((moved.x - offset.x) % WORLD.x)).toBe(0)
      expect(Math.abs((moved.y - offset.y) % WORLD.y)).toBe(0)
      expect(Math.abs(at.x + moved.x - 720)).toBeLessThanOrEqual(WORLD.x / 2)
    }
    expect(offsetOfPlace({ x: 0.75, y: 0.45 }, { x: 10, y: 20 }, SIZE)).toEqual({ x: 10, y: 20 })
  })
})

describe("the hidden regions", () => {
  it("are named, each with a place and a size worth a trip", () => {
    for (const [w, h] of VIEWPORTS) {
      const regions = hiddenRegions({ width: w, height: h })
      expect(regions.map((r) => r.id)).toEqual([...HIDDEN_REGION_IDS])
      for (const r of regions) {
        expect(r.width * w, `${r.id} ${w}`).toBeGreaterThanOrEqual(240)
        expect(r.height * h, `${r.id} ${h}`).toBeGreaterThanOrEqual(240)
      }
    }
  })

  it("sit outside the resting view even when the parallax leans the sky, inside the world, and apart from each other", () => {
    for (const [w, h] of VIEWPORTS) {
      const world = worldSize({ width: w, height: h })
      const regions = hiddenRegions({ width: w, height: h })
      for (const r of regions) {
        const [left, right, low, high] = [r.x * w, (r.x + r.width) * w, r.y * h, (r.y + r.height) * h]
        const out = right <= -MAX_PARALLAX_PX + 1e-6 || left >= w + MAX_PARALLAX_PX - 1e-6 || high <= -MAX_PARALLAX_PX + 1e-6 || low >= h + MAX_PARALLAX_PX - 1e-6
        expect(out, `${r.id} at ${w}x${h}`).toBe(true)
        expect(left).toBeGreaterThanOrEqual((w - world.x) / 2 - 1e-6)
        expect(right).toBeLessThanOrEqual((w + world.x) / 2 + 1e-6)
        expect(low).toBeGreaterThanOrEqual((h - world.y) / 2 - 1e-6)
        expect(high).toBeLessThanOrEqual((h + world.y) / 2 + 1e-6)
        for (const o of regions) {
          if (o === r) continue
          expect(r.x < o.x + o.width - 1e-9 && o.x < r.x + r.width - 1e-9 && r.y < o.y + o.height - 1e-9 && o.y < r.y + r.height - 1e-9).toBe(false)
        }
      }
    }
  })
})

describe("regionsInView", () => {
  const ids = (offset: { x: number; y: number }) => regionsInView(offset, SIZE).map((r) => r.id)

  it("sees none at rest, on any round", () => {
    for (const [width, height] of VIEWPORTS) {
      const world = worldSize({ width, height })
      for (const { x, y } of ROUNDS) expect(regionsInView({ x: x * world.x, y: y * world.y }, { width, height })).toEqual([])
    }
  })

  it("sees each one going its way, and the two that meet where the world comes round", () => {
    expect(ids({ x: 700, y: 0 })).toEqual(["far-left"])
    expect(ids({ x: -700, y: 0 })).toEqual(["far-right"])
    expect(ids({ x: 0, y: 500 })).toEqual(["top"])
    expect(ids({ x: 0, y: -500 })).toEqual(["bottom"])
    expect(ids({ x: WORLD.x / 2, y: 0 })).toEqual(["far-left", "far-right"])
    expect(ids({ x: -WORLD.x / 2, y: WORLD.y / 2 }).sort()).toEqual(["bottom-left", "bottom-right", "top-left", "top-right"])
    expect(regionsInView({ x: 1152, y: 0 }, SIZE)).toEqual([{ id: "far-left", share: 1 }])
  })

  it("says the same after going round", () => {
    for (const offset of [{ x: 300, y: 100 }, { x: -1700, y: 900 }]) {
      const there = regionsInView({ x: offset.x + 5 * WORLD.x, y: offset.y - 2 * WORLD.y }, SIZE)
      expect(there).toEqual(regionsInView(offset, SIZE))
    }
  })

  it("says how much of one shows, growing with the way there", () => {
    const share = (x: number) => regionsInView({ x, y: 0 }, SIZE).find((r) => r.id === "far-left")?.share ?? 0
    expect(share(MAX_PARALLAX_PX)).toBe(0)
    expect(share(100)).toBeGreaterThan(0)
    expect(share(600)).toBeGreaterThan(share(100))
  })
})

describe("revealOffset", () => {
  it("moves nothing for a star of the resting view, on any screen and any round", () => {
    for (const [width, height] of VIEWPORTS) {
      const world = worldSize({ width, height })
      for (const { x, y } of ROUNDS) {
        const rest = { x: x * world.x, y: y * world.y }
        for (const f of FACETS) expect(revealOffset(f, rest, { width, height })).toEqual(rest)
      }
    }
  })

  it("brings a star that is out of the view well inside, from anywhere, never going more than half the world", () => {
    for (const [width, height] of VIEWPORTS) {
      const size = { width, height }
      const world = worldSize(size)
      for (const sx of [-1.4, -0.5, -0.3, 0, 0.3, 0.5, 6.2]) {
        for (const sy of [-0.5, -0.2, 0, 0.4, 2.5]) {
          const from = { x: sx * world.x, y: sy * world.y }
          for (const f of FACETS) {
            const to = revealOffset(f, from, size)
            const at = onScreen(f, to, size)
            expect(at.x * width).toBeGreaterThanOrEqual(24)
            expect(at.x * width).toBeLessThanOrEqual(width - 24)
            expect((1 - at.y) * height).toBeGreaterThanOrEqual(24)
            expect((1 - at.y) * height).toBeLessThanOrEqual(height - 24)
            expect(Math.abs(to.x - from.x)).toBeLessThanOrEqual(world.x / 2)
            expect(Math.abs(to.y - from.y)).toBeLessThanOrEqual(world.y / 2)
          }
        }
      }
    }
  })
})
