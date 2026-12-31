import { describe, expect, it } from "vitest"
import { FIRST_LESSON, next, pass, stepNumber, STEPS, type Lesson, type Step } from "./lesson"

const through = (steps: readonly Step[], from: Lesson = FIRST_LESSON) => steps.reduce((lesson, step) => next(pass(lesson, step)), from)

describe("the lesson", () => {
  it("asks for one thing at a time, in order, and ends", () => {
    expect(STEPS).toEqual(["fly", "boost", "drift", "shoot", "enter"])
    let lesson = FIRST_LESSON
    for (const [i, step] of STEPS.entries()) {
      expect([lesson.at, lesson.well, stepNumber(lesson)]).toEqual([step, false, i + 1])
      lesson = pass(lesson, step)
      expect([lesson.at, lesson.well]).toEqual([step, true])
      lesson = next(lesson)
    }
    expect(lesson.at).toBe("end")
    expect(next(lesson).at).toBe("end")
  })

  it("is only passed by what it asks for, once", () => {
    expect(pass(FIRST_LESSON, "boost")).toBe(FIRST_LESSON)
    expect(pass(FIRST_LESSON, "drift")).toBe(FIRST_LESSON)
    const flown = pass(FIRST_LESSON, "fly")
    expect(pass(flown, "fly")).toBe(flown)
  })

  it("a rock or a star that came before it was asked for counts, and is not asked for", () => {
    const early = pass(pass(FIRST_LESSON, "enter"), "shoot")
    expect([early.at, early.well]).toEqual(["fly", false])
    expect(through(["fly", "boost"], early).at).toBe("drift")
    expect(through(["fly", "boost", "drift"], early).at).toBe("end")
  })

  it("a step can be left without doing it", () => {
    expect(next(FIRST_LESSON)).toMatchObject({ at: "boost", well: false })
    expect(next(next(FIRST_LESSON)).at).toBe("drift")
  })
})
