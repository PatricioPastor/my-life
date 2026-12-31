import { describe, expect, it } from "vitest"
import { edgePan, edgePull, viewAhead, viewInside } from "./edge"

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
  function fly(vx: number, vy: number, seconds: number, from = { x: size.width / 2, y: size.height / 2 }, boost: (t: number) => number = () => 0) {
    const ship = { ...from, vx, vy }
    const pan = { x: 0, y: 0 }
    const steps: number[] = []
    for (let t = 0; t < seconds; t += DT) {
      ship.x += vx * DT
      ship.y += vy * DT
      const by = viewAhead(ship, size, DT, boost(t))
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

  it("looks further ahead of a boosted ship, and comes back from it, without a jerk", () => {
    const { ship, steps } = fly(690, 0, 6, undefined, (t) => (t < 1 ? 0 : Math.min(1, (t - 1) * 4)))
    expect(size.width - ship.x).toBeGreaterThan(size.width * 0.4)
    expect(size.width - ship.x).toBeLessThan(size.width * 0.5)
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i]! - steps[i - 1]!)).toBeLessThan(4)
    const back = fly(400, 0, 6, undefined, (t) => (t < 3 ? 1 : Math.exp(-(t - 3) * 3.2)))
    expect(size.width - back.ship.x).toBeLessThan(size.width * 0.36)
    for (let i = 1; i < back.steps.length; i++) expect(Math.abs(back.steps[i]! - back.steps[i - 1]!)).toBeLessThan(3)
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

describe.each(VIEWS)("the middle of the screen, for a ship a finger flies, at $width x $height", (size) => {
  const share = ({ x, y }: { x: number; y: number }) => [x / size.width, y / size.height]

  it.each([[0.05, 0.5, 0, -300], [0.96, 0.4, 0, 300], [0.5, 0.95, 280, 0], [0.04, 0.05, 200, 200], [0.95, 0.95, -200, 100]])(
    "brings it in from %f, %f as it flies, little by little, and keeps it there",
    (x, y, vx, vy) => {
      const ship = { x: x * size.width, y: y * size.height, vx, vy }
      let most = 0
      for (let t = 0; t < 4; t += DT) {
        ship.x += vx * DT
        ship.y += vy * DT
        for (const by of [viewAhead(ship, size, DT), viewInside(ship, size, DT)]) {
          ship.x += by?.x ?? 0
          ship.y += by?.y ?? 0
          most = Math.max(most, Math.hypot(by?.x ?? 0, by?.y ?? 0))
        }
      }
      for (const at of share(ship)) {
        expect(at).toBeGreaterThan(0.2)
        expect(at).toBeLessThan(0.8)
      }
      expect(most).toBeLessThan(24)
    },
  )

  it("moves nothing under one that is there, or that is still", () => {
    expect(viewInside({ x: size.width * 0.3, y: size.height * 0.7, vx: 300, vy: 300 }, size, DT)).toBeNull()
    expect(viewInside({ x: 20, y: 20, vx: 0, vy: 0 }, size, DT)).toBeNull()
  })
})

it("pulls a page: up at its top, down at its foot, not at all between", () => {
  expect(edgePull(20, 100, 900)).toBe(-1)
  expect(edgePull(110, 100, 900)).toBeLessThan(0)
  expect(edgePull(500, 100, 900)).toBe(0)
  expect(edgePull(890, 100, 900)).toBeGreaterThan(0)
})
