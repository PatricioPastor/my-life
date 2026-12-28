import { describe, expect, it } from "vitest"
import { edgePan, edgePull, viewAhead } from "./edge"

const VIEWS = [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]
const DT = 1 / 60

describe.each(VIEWS)("the sky under a ship that is led, at $width x $height", (size) => {
  const middle = { x: size.width / 2, y: size.height / 2 }

  it("holds still while the ship is in the middle, only happens to be at an edge, or is leaving it", () => {
    expect(edgePan(middle, middle, size, DT)).toBeNull()
    expect(edgePan({ x: 30, y: middle.y }, null, size, DT)).toBeNull()
    expect(edgePan({ x: 30, y: middle.y }, middle, size, DT)).toBeNull()
  })

  it("shows what is past each edge for as long as it is held there: there is no end", () => {
    for (const [ship, sx, sy] of [
      [{ x: 30, y: middle.y }, 1, 0], [{ x: size.width - 30, y: middle.y }, -1, 0], [{ x: middle.x, y: 30 }, 0, 1], [{ x: middle.x, y: size.height - 30 }, 0, -1],
    ] as const) {
      const by = edgePan(ship, ship, size, DT)!
      expect([Math.sign(by.x), Math.sign(by.y)]).toEqual([sx, sy])
    }
  })

  it("moves by small steps: never a jump, faster the nearer the edge", () => {
    const step = (x: number) => edgePan({ x, y: middle.y }, { x, y: middle.y }, size, DT)!.x
    expect(step(30)).toBeGreaterThan(step(60))
    expect(step(0)).toBeLessThan(10)
  })
})

describe.each(VIEWS)("the view going along with a ship that is flown, at $width x $height", (size) => {
  /** Flies straight at a speed, as the ship does: carried by the view, so its place in the world is its own. */
  function fly(vx: number, vy: number, seconds: number, from = { x: size.width / 2, y: size.height / 2 }) {
    const ship = { ...from, vx, vy }
    const pan = { x: 0, y: 0 }
    const steps: number[] = []
    for (let t = 0; t < seconds; t += DT) {
      ship.x += vx * DT
      ship.y += vy * DT
      const by = viewAhead(ship, size, DT)
      if (by) {
        ship.x += by.x
        ship.y += by.y
        pan.x += by.x
        pan.y += by.y
      }
      steps.push(Math.hypot(by?.x ?? 0, by?.y ?? 0))
    }
    return { ship, pan, steps }
  }

  it.each([[400, 0], [-400, 0], [0, 400], [0, -400], [300, -300], [-450, 200]])("always keeps room ahead of it, however long it flies at %i, %i", (vx, vy) => {
    const { ship, pan } = fly(vx, vy, 30)
    for (const [at, v, side] of [[ship.x, vx, size.width], [ship.y, vy, size.height]] as const) {
      if (v !== 0) expect(v > 0 ? side - at : at).toBeGreaterThan(side * 0.31)
    }
    // It went where it flew: what is not on the screen is in the sky.
    expect(ship.x - pan.x - size.width / 2).toBeCloseTo(vx * 30, -2)
    expect(ship.y - pan.y - size.height / 2).toBeCloseTo(vy * 30, -2)
  })

  it("starts and goes on without a jerk", () => {
    const { steps } = fly(400, 0, 6)
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i]! - steps[i - 1]!)).toBeLessThan(1.6)
    expect(Math.max(...steps)).toBeLessThan(400 * DT * 1.05)
  })

  it("holds still while it flies about the middle, and under a ship that rests anywhere", () => {
    expect(viewAhead({ x: size.width / 2, y: size.height / 2, vx: 300, vy: -300 }, size, DT)).toBeNull()
    expect(viewAhead({ x: 20, y: 20, vx: 0, vy: 0 }, size, DT)).toBeNull()
    expect(viewAhead({ x: 20, y: 20, vx: 200, vy: 200 }, size, DT)).toBeNull()
  })

  it("brings back the room there was not where it was taken, little by little", () => {
    const { ship, steps } = fly(300, 0, 5, { x: size.width - 40, y: size.height / 2 })
    expect(size.width - ship.x).toBeGreaterThan(size.width * 0.31)
    expect(Math.max(...steps)).toBeLessThan(22)
  })
})

it("pulls a page: up at its top, down at its foot, not at all between", () => {
  expect(edgePull(20, 100, 900)).toBe(-1)
  expect(edgePull(110, 100, 900)).toBeLessThan(0)
  expect(edgePull(500, 100, 900)).toBe(0)
  expect(edgePull(890, 100, 900)).toBeGreaterThan(0)
})
