import { describe, expect, it } from "vitest"
import * as phrases from "./phrases"
import { CYCLE_MS, DIFFERENT_PHRASE, LIFE_PHRASE, phaseDurations, phraseTimeline } from "./phrases"

describe("phrase timings", () => {
  it("runs every phrase for exactly 3.2 seconds", () => {
    expect(CYCLE_MS).toBe(3200)
    const d = phaseDurations()
    expect(d.life).toBe(3200)
    expect(d.different).toBe(3200)
  })

  it("forms the last phrase within 1.3 s, then holds until the cycle ends with no exit", () => {
    const t = phraseTimeline("different", DIFFERENT_PHRASE)
    expect(t.enterMs).toBeLessThanOrEqual(1300)
    expect(t.exitMs).toBe(0)
    expect(t.enterMs + t.holdMs).toBe(3200)
  })

  it("matches each duration to its timeline total", () => {
    const d = phaseDurations()
    expect(d.life).toBe(phraseTimeline("life", LIFE_PHRASE).totalMs)
    expect(d.different).toBe(phraseTimeline("different", DIFFERENT_PHRASE).totalMs)
  })

  it("holds the first phrase well over a second, with an exit", () => {
    const t = phraseTimeline("life", LIFE_PHRASE)
    expect(t.holdMs).toBeGreaterThan(1000)
    expect(t.exitMs).toBeGreaterThan(0)
    expect(t.enterMs + t.holdMs + t.exitMs).toBe(3200)
  })

  it("has no greeting and no question any more", () => {
    expect(Object.keys(phrases)).not.toContain("CHOICE_PHRASE")
    expect(Object.keys(phaseDurations())).toEqual(["life", "different"])
  })
})
