import { describe, expect, it } from "vitest"
import { SHIP_IDS, SHIPS, type ShipId } from "../ships/catalog"
import {
  between, createStepper, isStill, kick, NO_INTENT, restAt, STEP_S, stepFlight, type FlightEvent, type Intent, type World,
} from "./flight"

const WORLD: World = { bounds: { left: 0, top: 0, right: 4000, bottom: 4000 }, stars: [] }
const RIGHT: Intent = { ...NO_INTENT, move: { x: 1, y: 0 } }
const DOWN: Intent = { ...NO_INTENT, move: { x: 0, y: 1 } }

/** Flies for `seconds`, one step at a time. */
function fly(id: ShipId, seconds: number, intent: Intent | ((t: number) => Intent), world = WORLD, s = restAt(2000, 2000, 0)) {
  const events: FlightEvent[] = []
  const path: (typeof s)[] = []
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) {
    stepFlight(s, typeof intent === "function" ? intent(i * STEP_S) : intent, world, SHIPS[id].handling, events)
    path.push({ ...s })
  }
  return { s, events, path }
}
const speed = (s: { vx: number; vy: number }) => Math.hypot(s.vx, s.vy)

describe("the flight", () => {
  it("is the same at 30, 60 and 144 frames per second", () => {
    const at = (hz: number) => {
      const s = restAt(2000, 2000, 0)
      const stepper = createStepper()
      let t = 0
      for (let i = 0; i < 2 * hz; i++) {
        stepper.advance(1 / hz, () => {
          t += STEP_S
          stepFlight(s, t < 1 ? RIGHT : DOWN, WORLD, SHIPS.grillo.handling, [])
        })
      }
      return s
    }
    const [slow, usual, fast] = [at(30), at(60), at(144)]
    for (const s of [slow, fast]) {
      expect(s.x).toBeCloseTo(usual.x, 6)
      expect(s.y).toBeCloseTo(usual.y, 6)
      expect(s.angle).toBeCloseTo(usual.angle, 6)
    }
  })

  it("draws between two steps, and a stall never makes it jump", () => {
    const stepper = createStepper()
    let steps = 0
    expect(stepper.advance(STEP_S * 2.5, () => steps++)).toBeCloseTo(0.5)
    expect(steps).toBe(2)
    stepper.advance(20, () => steps++)
    expect(steps).toBeLessThanOrEqual(2 + 0.1 / STEP_S + 1)
    const [a, b] = [restAt(0, 0, 0), restAt(10, 20, 1)]
    expect(between(a, b, 0.25, restAt(0, 0))).toMatchObject({ x: 2.5, y: 5, angle: 0.25 })
  })

  it.each(SHIP_IDS)("%s gathers speed, keeps to its limit and glides to a real stop", (id) => {
    const { handling } = SHIPS[id]
    const early = speed(fly(id, 0.15, RIGHT).s)
    const { s } = fly(id, 4, RIGHT)
    expect(early).toBeGreaterThan(5)
    expect(early).toBeLessThan(speed(s) * 0.35)
    expect(speed(s)).toBeGreaterThan(handling.maxSpeed * 0.7)
    expect(speed(s)).toBeLessThanOrEqual(handling.maxSpeed * 1.121)
    fly(id, 9, NO_INTENT, WORLD, s)
    expect(speed(s)).toBe(0)
    expect(isStill(s, NO_INTENT)).toBe(true)
  })

  it("turns with inertia and leans into the turn, both ways", () => {
    const { s } = fly("ballena", 1.5, RIGHT)
    const { path } = fly("ballena", 1, DOWN, WORLD, s)
    expect(path[2].turn).toBeLessThan(SHIPS.ballena.handling.turnRate * 0.3)
    expect(Math.max(...path.map((p) => p.turn))).toBeLessThanOrEqual(SHIPS.ballena.handling.turnRate + 1e-6)
    expect(Math.max(...path.map((p) => p.roll))).toBeGreaterThan(0.25)
    expect(s.angle).toBeCloseTo(Math.PI / 2, 1)
    const left = fly("ballena", 1, RIGHT, WORLD, s)
    expect(Math.min(...left.path.map((p) => p.roll))).toBeLessThan(-0.25)
    expect(Math.abs(fly("ballena", 3, RIGHT, WORLD, s).s.roll)).toBeLessThan(0.01)
  })

  it("lifts its nose when pushed and drops it when braking", () => {
    const { s, path } = fly("aro", 0.4, RIGHT)
    expect(Math.max(...path.map((p) => p.pitch))).toBeGreaterThan(0.05)
    fly("aro", 2, RIGHT, WORLD, s)
    const braked = fly("aro", 0.5, { ...NO_INTENT, brake: true }, WORLD, s)
    expect(Math.min(...braked.path.map((p) => p.pitch))).toBeLessThan(-0.05)
  })

  it("brakes with weight: not at once, never backwards, and later the heavier it is", () => {
    const stop = (id: ShipId) => {
      const { s } = fly(id, 3, RIGHT)
      const from = speed(s)
      const { path, events } = fly(id, 2, { ...NO_INTENT, brake: true }, WORLD, s)
      expect(speed(path[3])).toBeGreaterThan(from * 0.9)
      expect(path.every((p) => p.vx >= 0)).toBe(true)
      expect(events.filter((e) => e.type === "brake")).toHaveLength(1)
      return path.findIndex((p) => speed(p) === 0) * STEP_S
    }
    const [scout, freighter] = [stop("grillo"), stop("mula")]
    expect(scout).toBeGreaterThan(0.15)
    expect(freighter).toBeGreaterThan(scout * 1.4)
  })

  it.each(SHIP_IDS)("%s arrives at a still pointer and does not shake there", (id) => {
    const target = { x: 2500, y: 1800 }
    const { s, path } = fly(id, 6, { ...NO_INTENT, target })
    expect(Math.hypot(s.x - target.x, s.y - target.y)).toBeLessThan(38)
    const late = path.slice(-120)
    expect(new Set(late.map((p) => `${p.x},${p.y}`)).size).toBe(1)
    expect(Math.max(...late.map((p) => p.angle)) - Math.min(...late.map((p) => p.angle))).toBeLessThan(0.01)
    // A trembling hand does not move it either.
    const { path: held } = fly(id, 1, (t) => ({ ...NO_INTENT, target: { x: target.x + Math.sin(t * 60) * 5, y: target.y } }), WORLD, s)
    expect(held.every((p) => p.holding)).toBe(true)
    expect(held.at(-1)!.x).toBeCloseTo(s.x, 6)
  })

  it("rebounds softly at the edge and says so once per hit", () => {
    const world = { ...WORLD, bounds: { left: 0, top: 0, right: 2300, bottom: 4000 } }
    const { path, events, s } = fly("grillo", 1.6, NO_INTENT, world, { ...restAt(2200, 2000, 0), vx: 380 })
    const bumps = events.filter((e) => e.type === "bump")
    expect(bumps).toHaveLength(1)
    expect(bumps[0]).toMatchObject({ nx: -1, ny: 0 })
    expect(Math.max(...path.map((p) => p.x))).toBeLessThan(2300 + 60)
    expect(Math.min(...path.map((p) => p.vx))).toBeLessThan(0)
    expect(Math.min(...path.map((p) => p.vx))).toBeGreaterThan(-SHIPS.grillo.handling.maxSpeed * 0.75)
    fly("grillo", 8, NO_INTENT, world, s)
    expect(s.x).toBeLessThanOrEqual(2301)
    expect(isStill(s, NO_INTENT)).toBe(true)
  })

  it("a star bends the way of a ship that passes near, and never holds it back", () => {
    const star = { id: "a", x: 2060, y: 2060, radius: 140 }
    const pass = (stars: World["stars"]) => fly("aro", 0.8, NO_INTENT, { ...WORLD, stars }, { ...restAt(2000, 2000, 0), vx: 120 }).s
    expect(pass([star]).y).toBeGreaterThan(2003)
    expect(pass([star]).y).toBeLessThan(2060)
    expect(pass([{ ...star, y: 2200 }]).y).toBe(2000)
    const away = fly("aro", 1, { ...NO_INTENT, move: { x: 0, y: -1 } }, { ...WORLD, stars: [star] }).s
    expect(away.y).toBeLessThan(1950)
    // A ship at rest stays at rest: standing near a star costs nothing.
    expect(isStill(fly("aro", 1, NO_INTENT, { ...WORLD, stars: [star] }).s, NO_INTENT)).toBe(true)
  })

  it("a kick moves a light ship more than a heavy one", () => {
    const kicked = (id: ShipId) => {
      const s = restAt(0, 0, 0)
      kick(s, -120, 0, SHIPS[id].handling)
      return s
    }
    expect(kicked("grillo").vx).toBeLessThan(kicked("mula").vx)
    expect(kicked("mula").vx).toBeLessThan(0)
    expect(kicked("mula").pitchRate).toBeGreaterThan(0)
  })
})
