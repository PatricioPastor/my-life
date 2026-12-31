import { describe, expect, it } from "vitest"
import { NO_INTENT, restAt, STEP_S, stepFlight, type Helm, type World } from "../flight/flight"
import { SHIP_IDS, SHIPS } from "../ships/catalog"
import { createDeeds } from "./deeds"
import type { Step } from "./lesson"

const WORLD: World = { bounds: { left: 0, top: 0, right: 9000, bottom: 9000 }, stars: [] }

/** Flies a real ship with one hand after another, and says what it was seen to do and when (s), 60 times a second. */
function fly(id: (typeof SHIP_IDS)[number], hands: readonly (readonly [seconds: number, helm: Helm])[], asked: Step) {
  const s = restAt(4500, 4500, 0)
  const deeds = createDeeds()
  let t = 0
  for (const [seconds, helm] of hands) {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      stepFlight(s, { ...NO_INTENT, helm }, WORLD, SHIPS[id].handling, [])
      stepFlight(s, { ...NO_INTENT, helm }, WORLD, SHIPS[id].handling, [])
      t += STEP_S * 2
      if (deeds.saw(asked, { vx: s.vx, vy: s.vy, speed: Math.hypot(s.vx, s.vy), angle: s.angle, boost: s.boost }, helm, STEP_S * 2)) return t
    }
  }
  return Infinity
}
const AHEAD: Helm = { thrust: 1, turn: 0 }
const RIGHT: Helm = { thrust: 0, turn: 1 }
const NOTHING: Helm = { thrust: 0, turn: 0 }
/** A finger that far to a side. */
const finger = (way: number, boost = false): Helm => ({ thrust: 1, turn: 0, way, ...(boost && { boost }) })

describe.each(SHIP_IDS)("what %s is seen to do with the keys", (id) => {
  it("it has flown once it went ahead and turned, not with one of them", () => {
    expect(fly(id, [[3, AHEAD]], "fly")).toBe(Infinity)
    expect(fly(id, [[3, RIGHT]], "fly")).toBe(Infinity)
    expect(fly(id, [[1, AHEAD], [1, RIGHT]], "fly")).toBeLessThan(2)
    expect(fly(id, [[0.6, { thrust: 1, turn: -1 }], [0.6, AHEAD]], "fly")).toBeLessThan(1.2)
  })

  it("it has boosted once that lasted a moment", () => {
    expect(fly(id, [[3, AHEAD]], "boost")).toBe(Infinity)
    expect(fly(id, [[0.2, { ...AHEAD, boost: true }], [1, AHEAD]], "boost")).toBe(Infinity)
    expect(fly(id, [[1.2, { ...AHEAD, boost: true }]], "boost")).toBeLessThan(1.2)
  })

  it("it has drifted once it slid through a turn, not by a tap nor standing", () => {
    expect(fly(id, [[1, AHEAD], [2, { thrust: 1, turn: 1 }]], "drift")).toBe(Infinity)
    expect(fly(id, [[2, { ...RIGHT, drift: true }]], "drift")).toBe(Infinity)
    expect(fly(id, [[1, AHEAD], [2, { ...AHEAD, drift: true }]], "drift")).toBe(Infinity)
    expect(fly(id, [[1, AHEAD], [1, { thrust: 1, turn: 1, drift: true }]], "drift")).toBeLessThan(1.8)
  })
})

describe.each(SHIP_IDS)("what %s is seen to do with a finger", (id) => {
  it("it has flown once it was taken somewhere", () => {
    expect(fly(id, [[0.2, finger(0)], [1, NOTHING]], "fly")).toBe(Infinity)
    expect(fly(id, [[2, finger(-1)]], "fly")).toBeLessThan(2)
  })

  it("it has boosted with the finger stretched, and drifted when that turns hard", () => {
    expect(fly(id, [[2, finger(0)]], "boost")).toBe(Infinity)
    expect(fly(id, [[1.2, finger(0, true)]], "boost")).toBeLessThan(1.2)
    expect(fly(id, [[2, finger(0, true)]], "drift")).toBe(Infinity)
    expect(fly(id, [[1, finger(0)], [1.5, finger(2)]], "drift")).toBe(Infinity)
    expect(fly(id, [[1, finger(0, true)], [1.2, finger(2, true)]], "drift")).toBeLessThan(2.2)
  })
})
