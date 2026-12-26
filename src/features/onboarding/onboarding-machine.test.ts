import { describe, expect, it } from "vitest"
import { dueIn, initialOnboarding, onboardingReducer, skipOffered, type OnboardingState } from "./onboarding-machine"

const D = { life: 5000, different: 4200 }

const requested = (): OnboardingState => onboardingReducer(initialOnboarding, { type: "request" })
const playing = (now = 0): OnboardingState => onboardingReducer(requested(), { type: "play", now, durations: D })

describe("onboarding machine", () => {
  it("rests done until the intro is asked for: nobody sees it on the way in", () => {
    expect(initialOnboarding.phase).toBe("done")
    expect(dueIn(initialOnboarding, 0)).toBeNull()
  })

  it("waits idle once asked (for the font), then opens on the first phrase: no greeting and no question", () => {
    expect(requested().phase).toBe("idle")
    expect(playing().phase).toBe("life")
    expect(Object.keys(initialOnboarding.durations).sort()).toEqual(["different", "life"])
  })

  it("plays each phrase for its own duration, then holds the CTA however long it takes", () => {
    let s = playing(100)
    s = onboardingReducer(s, { type: "tick", now: 100 + D.life - 1 })
    expect(s.phase).toBe("life")
    s = onboardingReducer(s, { type: "tick", now: 100 + D.life })
    expect(s.phase).toBe("different")
    s = onboardingReducer(s, { type: "tick", now: 100 + D.life + D.different })
    expect(s.phase).toBe("cta")
    expect(dueIn(s, 0)).toBeNull()
    expect(onboardingReducer(s, { type: "tick", now: 1e9 }).phase).toBe("cta")
  })

  it("opens the story on the CTA and ends on continue: there is no hardware step", () => {
    let s: OnboardingState = { ...playing(), phase: "cta" }
    s = onboardingReducer(s, { type: "cta" })
    expect(s.phase).toBe("story")
    expect(onboardingReducer(s, { type: "continue" }).phase).toBe("done")
  })

  it("ignores events that do not belong to the current phase", () => {
    const s = playing()
    expect(onboardingReducer(s, { type: "cta" })).toBe(s)
    expect(onboardingReducer(s, { type: "continue" })).toBe(s)
    expect(onboardingReducer(s, { type: "request" })).toBe(s)
    expect(onboardingReducer(initialOnboarding, { type: "play", now: 0, durations: D })).toBe(initialOnboarding)
    expect(onboardingReducer(initialOnboarding, { type: "skip" })).toBe(initialOnboarding)
  })

  it("offers Saltar from the first moment (even while the font loads) until done, and skips straight to done", () => {
    for (const phase of ["idle", "life", "different", "cta", "story"] as const) {
      const s: OnboardingState = { ...playing(), phase }
      expect(skipOffered(s), phase).toBe(true)
      expect(onboardingReducer(s, { type: "skip" }).phase, phase).toBe("done")
    }
    expect(skipOffered(initialOnboarding)).toBe(false)
  })

  it("can be asked for again once done, and plays the whole sequence again", () => {
    const done = onboardingReducer({ ...playing(), phase: "story" }, { type: "continue" })
    const again = onboardingReducer(onboardingReducer(done, { type: "request" }), { type: "play", now: 50, durations: D })
    expect(again.phase).toBe("life")
    expect(again.enteredAt).toBe(50)
  })

  it("reports when the next timed step is due", () => {
    const s = playing(1000)
    expect(dueIn(s, 1000)).toBe(D.life)
    expect(dueIn(s, 1000 + D.life + 10)).toBe(0)
  })
})
