import { describe, expect, it } from "vitest"
import { inertiaStep, isDoubleTap, isTap, relaxAxis, resistAxis, sampleVelocity } from "./pan-physics"

describe("resistAxis", () => {
  it("moves freely inside the limits", () => {
    expect(resistAxis(0, 30, -100, 100, 50)).toBe(30)
    expect(resistAxis(90, -40, -100, 100, 50)).toBe(50)
  })

  it("gives less and less past a limit, and never more than the slack", () => {
    const once = resistAxis(100, 40, -100, 100, 50)
    const twice = resistAxis(once, 40, -100, 100, 50)
    expect(once).toBeGreaterThan(100)
    expect(twice - once).toBeLessThan(once - 100)
    let v = 0
    for (let i = 0; i < 500; i++) v = resistAxis(v, 40, -100, 100, 50)
    expect(v).toBeLessThanOrEqual(150)
  })

  it("never resists coming back, on either side", () => {
    expect(resistAxis(130, -20, -100, 100, 50)).toBe(110)
    expect(resistAxis(-130, 20, -100, 100, 50)).toBe(-110)
  })
})

describe("relaxAxis", () => {
  it("eases back to the nearest limit and lands exactly on it; inside it does nothing", () => {
    let v = 140
    for (let i = 0; i < 120; i++) {
      const next = relaxAxis(v, -100, 100, 1 / 60)
      expect(next).toBeLessThanOrEqual(v)
      v = next
    }
    expect(v).toBe(100)
    expect(relaxAxis(60, -100, 100, 1 / 60)).toBe(60)
  })
})

describe("inertiaStep", () => {
  it("decays to exactly zero, the same at any frame rate, and faster with a stronger decay", () => {
    const run = (hz: number, decay?: number) => {
      let v = { x: 900, y: 0 }
      let gone = 0
      for (let i = 0; i < hz * 3; i++) {
        gone += v.x / hz
        v = inertiaStep(v, 1 / hz, decay)
      }
      return { v, gone }
    }
    expect(run(60).v).toEqual({ x: 0, y: 0 })
    expect(Math.abs(run(30).gone - run(120).gone)).toBeLessThan(20)
    expect(run(60, 7).gone).toBeLessThan(run(60).gone * 0.6)
  })
})

describe("sampleVelocity", () => {
  it("follows the hand smoothly, and is capped so a burst of events cannot throw the sky", () => {
    let v = { x: 0, y: 0 }
    for (let i = 0; i < 20; i++) v = sampleVelocity(v, 10, 0, 0.016, 2400)
    expect(v.x).toBeCloseTo(625, 0)
    expect(Math.hypot(...Object.values(sampleVelocity(v, 5000, 5000, 0.001, 2400)))).toBeLessThanOrEqual(2400 + 1e-6)
    expect(sampleVelocity(v, 5, 5, 0, 2400)).toBe(v)
  })
})

describe("isTap", () => {
  it("lets a finger tremble more than a mouse", () => {
    expect(isTap(4, 3, "mouse")).toBe(true)
    expect(isTap(6, 0, "mouse")).toBe(false)
    expect(isTap(6, 6, "touch")).toBe(true)
    expect(isTap(10, 0, "touch")).toBe(false)
  })
})

describe("isDoubleTap", () => {
  it("is two taps close in time and place", () => {
    const first = { t: 0, x: 100, y: 100 }
    expect(isDoubleTap(null, first)).toBe(false)
    expect(isDoubleTap(first, { t: 250, x: 110, y: 96 })).toBe(true)
    expect(isDoubleTap(first, { t: 500, x: 100, y: 100 })).toBe(false)
    expect(isDoubleTap(first, { t: 250, x: 160, y: 100 })).toBe(false)
  })
})
