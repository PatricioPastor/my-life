import { describe, expect, it } from "vitest"
import { edgeMark } from "./edge-mark"

const SPACE = { width: 1000, height: 800 }
const FROM = { x: 500, y: 400 }
const mark = (x: number, y: number, radius = 30, from = FROM) => edgeMark({ x, y, radius }, from, SPACE)

describe("the mark of a rock that is out of the screen", () => {
  it("is not there while the rock can be seen", () => {
    expect(mark(900, 100)).toBeNull()
    expect(mark(1000, 400)).toBeNull()
  })

  it.each([
    ["right", 3000, 400, 972, 400, 0], ["left", -900, 400, 28, 400, Math.PI],
    ["below", 500, 2000, 500, 772, Math.PI / 2], ["above", 500, -700, 500, 28, -Math.PI / 2],
  ])("is at the edge on its side, turned to it: %s", (_side, x, y, atX, atY, angle) => {
    const at = mark(x, y)!
    expect(at.x).toBeCloseTo(atX)
    expect(at.y).toBeCloseTo(atY)
    expect(at.angle).toBeCloseTo(angle)
  })

  it("is on the way from the ship to it, and always on the screen", () => {
    for (const [x, y] of [[4000, 3000], [-2000, 900], [1200, -3000], [-50, 850]] as const) {
      for (const from of [FROM, { x: 40, y: 40 }, { x: 960, y: 760 }]) {
        const at = mark(x, y, 10, from)!
        expect(Math.min(at.x, at.y, 1000 - at.x, 800 - at.y)).toBeGreaterThanOrEqual(27.9)
        expect(at.angle).toBeCloseTo(Math.atan2(y - from.y, x - from.x))
      }
    }
  })
})
