import { describe, expect, it } from "vitest"
import { skyReach } from "@/features/sky/world"
import { edgePan, edgePull } from "./edge"

const VIEWS = [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]

describe.each(VIEWS)("the sky following the ship at $width x $height", (size) => {
  const reach = skyReach(size.width, size.height)
  const hold = (ship: { x: number; y: number }, seconds: number, from = { x: 0, y: 0 }) => {
    let pan = from
    for (let t = 0; t < seconds; t += 1 / 60) pan = edgePan(ship, { move: null, target: ship }, pan, reach, size, 1 / 60)
    return pan
  }

  it("holds still while the ship is in the middle", () => {
    const pan = { x: 12, y: -7 }
    const middle = { x: size.width / 2, y: size.height / 2 }
    expect(edgePan(middle, { move: { x: 1, y: 0 }, target: null }, pan, reach, size, 1 / 60)).toBe(pan)
  })

  it("does not slide away under a ship that only happens to be at an edge, or is leaving it", () => {
    const pan = { x: 0, y: 0 }
    const ship = { x: 40, y: size.height - 40 }
    for (const ask of [
      { move: null, target: null },
      { move: { x: 1, y: 0 }, target: null },
      { move: { x: 0, y: -1 }, target: null },
      { move: null, target: { x: size.width / 2, y: size.height / 2 } },
    ]) expect(edgePan(ship, ask, pan, reach, size, 1 / 60)).toBe(pan)
    expect(edgePan(ship, { move: { x: -1, y: 0 }, target: null }, pan, reach, size, 1 / 60)).toMatchObject({ y: 0 })
    expect(edgePan(ship, { move: { x: -1, y: 0 }, target: null }, pan, reach, size, 1 / 60).x).toBeGreaterThan(0)
  })

  it("goes slower the less the ship is sent that way", () => {
    const step = (x: number) => edgePan({ x: 30, y: size.height / 2 }, { move: { x, y: 0.5 }, target: null }, { x: 0, y: 0 }, reach, size, 1 / 60).x
    expect(step(-0.1)).toBeGreaterThan(0)
    expect(step(-0.1)).toBeLessThan(step(-0.4))
    expect(step(-0.8)).toBe(step(-1))
  })

  it("shows what is past each edge, and stops at the end of the sky", () => {
    expect(hold({ x: 30, y: size.height / 2 }, 6)).toEqual({ x: reach.x, y: 0 })
    expect(hold({ x: size.width - 30, y: size.height / 2 }, 6)).toEqual({ x: -reach.x, y: 0 })
    expect(hold({ x: size.width / 2, y: 30 }, 6)).toEqual({ x: 0, y: reach.y })
    expect(hold({ x: size.width / 2, y: size.height - 30 }, 6)).toEqual({ x: 0, y: -reach.y })
  })

  it("moves by small steps: never a jump, faster the nearer the edge", () => {
    const step = (x: number) => edgePan({ x, y: size.height / 2 }, { move: { x: -1, y: 0 }, target: null }, { x: 0, y: 0 }, reach, size, 1 / 60).x
    expect(step(30)).toBeGreaterThan(step(60))
    expect(step(0)).toBeLessThan(10)
  })
})

it("pulls a page the same way: up at its top, down at its foot, not at all between", () => {
  expect(edgePull(20, 100, 900)).toBe(-1)
  expect(edgePull(110, 100, 900)).toBeLessThan(0)
  expect(edgePull(500, 100, 900)).toBe(0)
  expect(edgePull(890, 100, 900)).toBeGreaterThan(0)
})
