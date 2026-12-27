import { describe, expect, it } from "vitest"
import { SHIP_IDS, SHIPS, type ShipId } from "../ships/catalog"
import {
  between, createStepper, IDLE_HELM, isStill, kick, NO_INTENT, restAt, STEP_S, stepFlight, type FlightEvent, type Intent, type World,
} from "./flight"

const WORLD: World = { bounds: { left: 0, top: 0, right: 4000, bottom: 4000 }, stars: [] }
const press = (thrust: number, turn = 0): Intent => ({ ...NO_INTENT, helm: { thrust, turn } })
const [AHEAD, BACK, TURN, NOTHING] = [press(1), press(-1), press(0, 1), { ...NO_INTENT, helm: IDLE_HELM }]
/** Off to a side of the ship, for it to turn to. */
const to = (x: number, y: number): Intent => ({ ...NO_INTENT, target: { x, y } })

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
          stepFlight(s, t < 0.6 ? AHEAD : t < 1.1 ? press(1, 1) : t < 1.4 ? BACK : NOTHING, WORLD, SHIPS.grillo.handling, [])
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
    const early = speed(fly(id, 0.15, AHEAD).s)
    const { s } = fly(id, 4, AHEAD)
    expect(early).toBeGreaterThan(5)
    expect(early).toBeLessThan(speed(s) * 0.35)
    expect(speed(s)).toBeGreaterThan(handling.maxSpeed * 0.7)
    expect(speed(s)).toBeLessThanOrEqual(handling.maxSpeed * 1.121)
    fly(id, 9, NO_INTENT, WORLD, s)
    expect(speed(s)).toBe(0)
    expect(isStill(s, NO_INTENT)).toBe(true)
  })

  it("turns with inertia and leans into the turn, both ways", () => {
    const { s } = fly("ballena", 1.5, AHEAD)
    const { path } = fly("ballena", 1, to(s.x, s.y + 9000), WORLD, s)
    expect(path[2].turn).toBeLessThan(SHIPS.ballena.handling.turnRate * 0.3)
    expect(Math.max(...path.map((p) => p.turn))).toBeLessThanOrEqual(SHIPS.ballena.handling.turnRate + 1e-6)
    expect(Math.max(...path.map((p) => p.roll))).toBeGreaterThan(0.25)
    expect(s.angle).toBeCloseTo(Math.PI / 2, 1)
    const left = fly("ballena", 1, to(s.x + 9000, s.y), WORLD, s)
    expect(Math.min(...left.path.map((p) => p.roll))).toBeLessThan(-0.25)
    expect(Math.abs(fly("ballena", 3, NO_INTENT, WORLD, s).s.roll)).toBeLessThan(0.01)
  })

  it("lifts its nose when pushed and drops it when braking", () => {
    const { s, path } = fly("aro", 0.4, AHEAD)
    expect(Math.max(...path.map((p) => p.pitch))).toBeGreaterThan(0.05)
    fly("aro", 2, AHEAD, WORLD, s)
    const braked = fly("aro", 0.5, { ...NO_INTENT, brake: true }, WORLD, s)
    expect(Math.min(...braked.path.map((p) => p.pitch))).toBeLessThan(-0.05)
  })

  it("brakes with weight: not at once, never backwards, and later the heavier it is", () => {
    const stop = (id: ShipId) => {
      const { s } = fly(id, 3, AHEAD)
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
    const away = fly("aro", 1, AHEAD, { ...WORLD, stars: [star] }, restAt(2000, 2000, -Math.PI / 2)).s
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

describe("the ship's own controls", () => {
  const DEG = Math.PI / 180

  it.each(SHIP_IDS)("%s goes where its nose points, and turning takes the way with it", (id) => {
    for (const angle of [0, 1.2, -2.4]) {
      const { s } = fly(id, 1, AHEAD, WORLD, restAt(2000, 2000, angle))
      expect(Math.atan2(s.y - 2000, s.x - 2000)).toBeCloseTo(angle, 5)
    }
    const { s } = fly(id, 1.2, AHEAD)
    fly(id, 0.5, press(1, 1), WORLD, s)
    const slip = () => Math.atan2(s.vy, s.vx) - s.angle
    // A little of the old way is still there in the turn, and it settles.
    expect(Math.abs(slip())).toBeGreaterThan(4 * DEG)
    expect(Math.abs(slip())).toBeLessThan(45 * DEG)
    fly(id, 0.9, AHEAD, WORLD, s)
    expect(Math.abs(slip())).toBeLessThan(4 * DEG)
  })

  it.each(SHIP_IDS)("%s goes back slower and softer than ahead, without turning round", (id) => {
    const [ahead, back] = [fly(id, 2, AHEAD).s, fly(id, 2, BACK).s]
    expect(back.vx).toBeLessThan(-60)
    expect(back.angle).toBe(0)
    expect(-back.vx).toBeLessThan(ahead.vx * 0.6)
    expect(-fly(id, 0.3, BACK).s.vx).toBeLessThan(fly(id, 0.3, AHEAD).s.vx * 0.75)
    // Going ahead it is a brake first.
    const { path } = fly(id, 1, BACK, WORLD, { ...ahead })
    const glides = fly(id, 1, NO_INTENT, WORLD, { ...ahead }).path
    expect(path[59].vx).toBeLessThan(glides[59].vx * 0.75)
  })

  it.each(SHIP_IDS)("%s turns a little with a tap and steadily while held, leaning into it", (id) => {
    const tap = fly(id, 1.5, (t) => (t < 0.08 ? TURN : NOTHING)).s
    expect(tap.angle).toBeGreaterThan(3 * DEG)
    expect(tap.angle).toBeLessThan(16 * DEG)
    expect(isStill(tap, NOTHING)).toBe(true)
    const { path } = fly(id, 1.4, TURN)
    const rates = path.slice(60).map((p) => p.turn)
    expect(path[2].turn).toBeLessThan(rates[0] * 0.3)
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(0.02)
    expect(Math.min(...rates)).toBeGreaterThan(1.8)
    expect(Math.max(...rates)).toBeLessThan(4.2)
    const flown = fly(id, 1, press(1, -1)).path
    expect(Math.min(...flown.map((p) => p.roll))).toBeLessThan(-0.2)
    // Let go, it stops turning soon.
    const { s } = fly(id, 1, TURN)
    const from = s.angle
    fly(id, 0.6, NOTHING, WORLD, s)
    expect(s.angle - from).toBeLessThan(22 * DEG)
    expect(Math.abs(s.turn)).toBeLessThan(0.02)
  })

  it.each(SHIP_IDS)("%s glides when nothing is pressed, and is still fairly soon", (id) => {
    const { s } = fly(id, 2, AHEAD)
    const [x, from] = [s.x, speed(s)]
    fly(id, 0.1, NOTHING, WORLD, s)
    expect(speed(s)).toBeGreaterThan(from * 0.55)
    fly(id, 2.4, NOTHING, WORLD, s)
    expect(speed(s)).toBe(0)
    expect(s.x - x).toBeGreaterThan(60)
    expect(s.x - x).toBeLessThan(190)
  })

  it.each(SHIP_IDS)("%s settles sooner beside a star, and stays right on it", (id) => {
    const star = { x: 2090, y: 2030, span: 0, reach: 120, hold: 74 }
    const { s, path } = fly(id, 2, NOTHING, { ...WORLD, rests: [star] }, { ...restAt(2000, 2000, 0), vx: 260 })
    expect(Math.hypot(s.x - star.x, s.y - star.y)).toBeLessThan(2)
    expect(isStill(s, NOTHING)).toBe(true)
    expect(path.findIndex((p) => Math.hypot(p.x - star.x, p.y - star.y) < 34) * STEP_S).toBeLessThan(0.9)
    // Pressing anything takes it out, and only somebody who flies it is brought in.
    const out = fly(id, 0.8, press(1), { ...WORLD, rests: [star] }, s).s
    expect(out.x).toBeGreaterThan(star.x + 60)
    expect(fly(id, 1, NO_INTENT, { ...WORLD, rests: [star] }, restAt(2060, 2010, 0)).s.x).toBe(2060)
  })

  it("over an entry it only settles sooner, wherever along it, and is not drawn back into it", () => {
    const row = { x: 2000, y: 2040, span: 300, reach: 36, hold: 0 }
    const slide = (rests: World["rests"], x = 1800) =>
      fly("mula", 2, NOTHING, { ...WORLD, rests }, { ...restAt(x, 2020, Math.PI / 2), vy: 120 }).s
    const [on, off] = [slide([row]), slide([])]
    expect(on.x).toBeCloseTo(1800, 5)
    expect(on.y).toBeGreaterThan(2025)
    expect(on.y).toBeLessThan(2040)
    expect(off.y).toBeGreaterThan(on.y + 8)
    expect(isStill(on, NOTHING)).toBe(true)
    expect(slide([row], 1650).y).toBeCloseTo(off.y, 5)
  })
})
