import { describe, expect, it } from "vitest"
import { createDwell, nearestTarget, STAY_MS, type ShipTarget } from "./dwell"

const star = (id: string, x: number, y: number, over: Partial<ShipTarget> = {}): ShipTarget => ({
  id, kind: "star", box: { left: x, right: x, top: y, bottom: y }, wake: 120, core: 34, ...over,
})
const A = star("a", 500, 300)
/** Flies along a line at a speed, looking every frame; returns what it entered. */
function fly(target: ShipTarget, fromX: number, toX: number, speed: number, y = 300) {
  const dwell = createDwell()
  const entered: string[] = []
  const woken = new Set<string>()
  let now = 1000
  for (let x = fromX; x <= toX; x += speed / 60, now += 1000 / 60) {
    const near = nearestTarget([target], { x, y })
    if (near) woken.add(near.target.id)
    const hit = dwell.update(near, speed, now)
    if (hit) entered.push(hit.id)
  }
  return { entered, woken: [...woken] }
}

describe("getting into a star", () => {
  it("wakes the nearest one within reach", () => {
    expect(nearestTarget([A, star("b", 560, 300)], { x: 540, y: 300 })?.target.id).toBe("b")
    expect(nearestTarget([A], { x: 700, y: 300 })).toBeNull()
  })

  it("goes in after about 0.3 s of staying, once", () => {
    const dwell = createDwell()
    const near = nearestTarget([A], { x: 510, y: 300 })
    expect(STAY_MS.star).toBeGreaterThanOrEqual(250)
    expect(STAY_MS.star).toBeLessThanOrEqual(350)
    expect(dwell.update(near, 5, 1000)).toBeNull()
    expect(dwell.wait()).toBe(1000 + STAY_MS.star)
    expect(dwell.update(near, 5, 1000 + STAY_MS.star - 1)).toBeNull()
    expect(dwell.update(near, 5, 1000 + STAY_MS.star)?.id).toBe("a")
    expect(dwell.update(near, 5, 5000)).toBeNull()
  })

  it.each([130, 200, 400, 480])("never by crossing over, at %i px/s: it only wakes", (speed) => {
    expect(fly(A, 200, 900, speed)).toEqual({ entered: [], woken: ["a"] })
  })

  it("starts counting again after leaving its middle", () => {
    const dwell = createDwell()
    const on = nearestTarget([A], { x: 500, y: 300 })
    const beside = nearestTarget([A], { x: 580, y: 300 })
    dwell.update(on, 0, 0)
    dwell.update(beside, 0, 200)
    expect(dwell.update(on, 0, 250)).toBeNull()
    expect(dwell.update(on, 0, 400)).toBeNull()
    expect(dwell.update(on, 0, 560)?.id).toBe("a")
  })

  it("one just left is not entered again until the ship has gone out of its reach", () => {
    const dwell = createDwell()
    const on = nearestTarget([A], { x: 500, y: 300 })
    dwell.leave("a")
    dwell.update(on, 0, 0)
    expect(dwell.update(on, 0, 5000)).toBeNull()
    dwell.update(null, 0, 5100)
    dwell.update(on, 0, 5200)
    expect(dwell.update(on, 0, 5600)?.id).toBe("a")
  })

  it("a portal takes the ship the moment it is flown into, at any speed", () => {
    const portal = star("portal", 500, 300, { kind: "portal", core: 26, wake: 70 })
    expect(fly(portal, 200, 900, 380).entered).toEqual(["portal"])
    expect(fly(portal, 200, 900, 380, 340).entered).toEqual([])
  })

  it("an entry asks for a longer stay than a star: its title has to be read first", () => {
    expect(STAY_MS.entry).toBeGreaterThan(STAY_MS.star)
    const row: ShipTarget = { id: "row", kind: "entry", box: { left: 50, right: 600, top: 100, bottom: 172 }, wake: 0, core: 0 }
    expect(nearestTarget([row], { x: 300, y: 140 })).toEqual({ target: row, on: true })
    expect(nearestTarget([row], { x: 300, y: 180 })).toBeNull()
  })
})
