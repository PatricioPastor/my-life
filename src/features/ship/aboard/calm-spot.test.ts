import { describe, expect, it } from "vitest"
import { createChance } from "../particles/emitters"
import { berthFor, calmSpot, clearance, course, isClear, type Box, type Space } from "./calm-spot"

const VIEWS: Space[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
]
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height })
/** Stars with names, rows and texts, thrown anywhere. */
const clutter = ({ width, height }: Space, seed: number, count: number): Box[] => {
  const chance = createChance(seed)
  return Array.from({ length: count }, () => box(chance() * width * 0.9, chance() * height * 0.95, 44 + chance() * width * 0.2, 14 + chance() * 60))
}
/** Every few px along a route. */
const along = (from: { x: number; y: number }, stops: readonly { x: number; y: number }[]) => {
  const points = [from]
  for (const stop of stops) {
    const last = points[points.length - 1]
    const steps = Math.ceil(Math.hypot(stop.x - last.x, stop.y - last.y) / 6)
    for (let i = 1; i <= steps; i++) points.push({ x: last.x + ((stop.x - last.x) * i) / steps, y: last.y + ((stop.y - last.y) * i) / steps })
  }
  return points
}

describe.each(VIEWS)("the calmest spot at $width x $height", (view) => {
  const full = berthFor(view.width < 700 ? 72 : 96)
  it("is clear of everything and inside the view, whatever is on screen", () => {
    let found = 0
    for (let seed = 1; seed <= 60; seed++) {
      const boxes = clutter(view, seed, 6 + (seed % 14))
      const at = calmSpot(view, boxes, full, { x: view.width / 2, y: view.height / 2 })
      if (!at) continue
      found++
      expect(clearance(at, boxes)).toBeGreaterThanOrEqual(full.radius + full.air)
      expect(at.x - full.radius).toBeGreaterThanOrEqual(0)
      expect(at.y - full.radius).toBeGreaterThanOrEqual(0)
      expect(at.x + full.radius).toBeLessThanOrEqual(view.width)
      expect(at.y + full.radius).toBeLessThanOrEqual(view.height)
      expect(isClear(at, boxes, full, view)).toBe(true)
    }
    expect(found).toBeGreaterThan(30)
  })

  it("is null when there is no room, never a bad one", () => {
    expect(calmSpot(view, [box(0, 0, view.width, view.height)], full, { x: 10, y: 10 })).toBeNull()
  })

  it("is reached without crossing anything whenever there is a free way", () => {
    let crossings = 0
    let free = 0
    for (let seed = 1; seed <= 60; seed++) {
      const boxes = clutter(view, seed, 4 + (seed % 8))
      const chance = createChance(seed * 31)
      const from = calmSpot(view, boxes, full, { x: chance() * view.width, y: chance() * view.height })
      const to = calmSpot(view, boxes, full, { x: chance() * view.width, y: chance() * view.height })
      if (!from || !to) continue
      const { stops, free: isFree } = course(view, boxes, full, from, to)
      expect(stops.at(-1)).toEqual(to)
      if (!isFree) continue
      free++
      if (along(from, stops).some((p) => clearance(p, boxes) < full.radius)) crossings++
    }
    expect(free).toBeGreaterThan(15)
    expect(crossings).toBe(0)
  })
})

describe("the calmest spot", () => {
  const view = { width: 1440, height: 900 }
  const berth = berthFor(96)

  it("goes round a wall with a gap at its end instead of through it", () => {
    const wall = [box(700, 0, 40, 700)]
    const { stops, free } = course(view, wall, berth, { x: 200, y: 200 }, { x: 1200, y: 200 })
    expect(free).toBe(true)
    expect(stops.length).toBeGreaterThan(1)
    expect(Math.min(...along({ x: 200, y: 200 }, stops).map((p) => clearance(p, wall)))).toBeGreaterThanOrEqual(berth.radius)
  })

  it("goes straight when nothing is in the way", () => {
    expect(course(view, [], berth, { x: 200, y: 200 }, { x: 1200, y: 640 }).stops).toEqual([{ x: 1200, y: 640 }])
  })

  it("says when the only way crosses something, and still leads there", () => {
    const { stops, free } = course(view, [box(700, 0, 40, 900)], berth, { x: 200, y: 200 }, { x: 1200, y: 200 })
    expect(free).toBe(false)
    expect(stops.at(-1)).toEqual({ x: 1200, y: 200 })
  })

  it("getting out from under what has just come over it is not crossing it", () => {
    const notice = [box(400, 700, 300, 90)]
    const { free } = course(view, notice, berth, { x: 560, y: 740 }, { x: 1200, y: 740 })
    expect(free).toBe(true)
    expect(course(view, [...notice, box(900, 0, 30, 900)], berth, { x: 560, y: 740 }, { x: 1200, y: 740 }).free).toBe(false)
  })

  it("stays near where it is when that is as good as anywhere", () => {
    const text = [box(400, 0, 640, 900)]
    const left = calmSpot(view, text, berth, { x: 180, y: 500 })!
    const right = calmSpot(view, text, berth, { x: 1260, y: 500 })!
    expect(left.x).toBeLessThan(400)
    expect(right.x).toBeGreaterThan(1040)
  })
})
