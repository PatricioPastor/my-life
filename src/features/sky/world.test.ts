import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets/content"
import { HIDDEN_REGION_IDS, hiddenRegions, MAX_PARALLAX_PX, regionsInView, revealOffset, skyReach, viewOf } from "./world"

const VIEWPORTS = [[360, 640], [390, 844], [640, 360], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const

describe("skyReach", () => {
  it("makes the sky 1.35 screens wide and tall, and 1.6 on a side too short for that to be a move", () => {
    expect(skyReach(1440, 900)).toEqual({ x: 252, y: 158 })
    expect(skyReach(390, 844)).toEqual({ x: 117, y: 148 })
    expect(skyReach(640, 360)).toEqual({ x: 112, y: 108 })
  })

  it("always leaves room past the parallax for something worth finding", () => {
    for (const [w, h] of VIEWPORTS) {
      const reach = skyReach(w, h)
      expect(Math.min(reach.x, reach.y) - MAX_PARALLAX_PX).toBeGreaterThanOrEqual(70)
    }
  })
})

describe("viewOf", () => {
  it("says how far the view has gone, in screens with y up: the picture goes left when the view goes right", () => {
    expect(viewOf({ x: -144, y: 90 }, { width: 1440, height: 900 })).toEqual({ x: 0.1, y: 0.1 })
    expect(viewOf({ x: 0, y: 0 }, { width: 1440, height: 900 })).toEqual({ x: 0, y: 0 })
  })
})

describe("the hidden regions", () => {
  it("are named, each with a place and a size", () => {
    for (const [w, h] of VIEWPORTS) {
      const regions = hiddenRegions({ width: w, height: h })
      expect(regions.map((r) => r.id)).toEqual([...HIDDEN_REGION_IDS])
      for (const r of regions) {
        expect(r.width * w, `${r.id} ${w}`).toBeGreaterThanOrEqual(70)
        expect(r.height * h, `${r.id} ${h}`).toBeGreaterThanOrEqual(70)
      }
    }
  })

  it("sit outside the resting view even when the parallax leans the sky, inside the world, and apart from each other", () => {
    for (const [w, h] of VIEWPORTS) {
      const reach = skyReach(w, h)
      const regions = hiddenRegions({ width: w, height: h })
      for (const r of regions) {
        const [left, right, low, high] = [r.x * w, (r.x + r.width) * w, r.y * h, (r.y + r.height) * h]
        const out = right <= -MAX_PARALLAX_PX + 1e-6 || left >= w + MAX_PARALLAX_PX - 1e-6 || high <= -MAX_PARALLAX_PX + 1e-6 || low >= h + MAX_PARALLAX_PX - 1e-6
        expect(out, `${r.id} at ${w}x${h}`).toBe(true)
        expect(left).toBeGreaterThanOrEqual(-reach.x - 1e-6)
        expect(right).toBeLessThanOrEqual(w + reach.x + 1e-6)
        expect(low).toBeGreaterThanOrEqual(-reach.y - 1e-6)
        expect(high).toBeLessThanOrEqual(h + reach.y + 1e-6)
        for (const o of regions) {
          if (o === r) continue
          expect(r.x < o.x + o.width - 1e-9 && o.x < r.x + r.width - 1e-9 && r.y < o.y + o.height - 1e-9 && o.y < r.y + r.height - 1e-9).toBe(false)
        }
      }
    }
  })
})

describe("regionsInView", () => {
  const size = { width: 1440, height: 900 }
  const ids = (offset: { x: number; y: number }) => regionsInView(offset, size).map((r) => r.id)

  it("sees none at rest", () => {
    for (const [width, height] of VIEWPORTS) expect(regionsInView({ x: 0, y: 0 }, { width, height })).toEqual([])
  })

  it("sees each one whole from its own end of the sky", () => {
    const { x, y } = skyReach(1440, 900)
    expect(ids({ x, y: 0 })).toEqual(["far-left"])
    expect(ids({ x: -x, y: 0 })).toEqual(["far-right"])
    expect(ids({ x: 0, y })).toEqual(["top"])
    expect(regionsInView({ x, y: -y }, size)).toContainEqual({ id: "bottom-left", share: 1 })
    expect(regionsInView({ x: -x, y: -y }, size)).toContainEqual({ id: "bottom-right", share: 1 })
  })

  it("says how much of one shows, growing with the way there", () => {
    const share = (x: number) => regionsInView({ x, y: 0 }, size).find((r) => r.id === "far-left")?.share ?? 0
    expect(share(MAX_PARALLAX_PX)).toBe(0)
    expect(share(100)).toBeGreaterThan(0)
    expect(share(200)).toBeGreaterThan(share(100))
    expect(share(252)).toBeCloseTo(1)
  })
})

describe("revealOffset", () => {
  it("moves nothing for a star of the resting view, on any screen", () => {
    for (const [width, height] of VIEWPORTS) {
      for (const f of FACETS) expect(revealOffset(f, { x: 0, y: 0 }, { width, height })).toEqual({ x: 0, y: 0 })
    }
  })

  it("brings a star that is out of the view well inside, clear of the controls, moving no more than it needs", () => {
    for (const [width, height] of VIEWPORTS) {
      const reach = skyReach(width, height)
      for (const sx of [-1, 0, 1]) {
        for (const sy of [-1, 0, 1]) {
          const from = { x: sx * reach.x, y: sy * reach.y }
          for (const f of FACETS) {
            const to = revealOffset(f, from, { width, height })
            const at = { x: f.x * width + to.x, y: (1 - f.y) * height + to.y }
            expect(at.x).toBeGreaterThanOrEqual(24)
            expect(at.x).toBeLessThanOrEqual(width - 24)
            expect(at.y).toBeGreaterThanOrEqual(24)
            expect(at.y).toBeLessThanOrEqual(height - 24)
            // Always on the way back to rest, never past it and never out of the world.
            expect(Math.abs(to.x)).toBeLessThanOrEqual(Math.abs(from.x))
            expect(Math.abs(to.y)).toBeLessThanOrEqual(Math.abs(from.y))
          }
        }
      }
    }
  })
})
