import { describe, expect, it } from "vitest"
import { counted, isRecord, lives, milestone, NO_SCORE, parseScore, windowOf, type Score } from "./score"

const T = 1_700_000_000_000
/** One rock after another, this long apart (ms). */
const run = (gaps: readonly number[], from: Score = NO_SCORE, at = T) => {
  let now = at
  return gaps.reduce((score, gap) => counted(score, (now += gap)), from)
}

describe("the streak", () => {
  it("grows while each rock opens in time after the last, and starts again from one after that", () => {
    expect(run([0])).toEqual({ total: 1, best: 1, streak: 1, last: T })
    expect(run([0, 11_900, 11_400])).toMatchObject({ total: 3, best: 3, streak: 3 })
    expect(run([0, 5000, 5000, 12_000])).toMatchObject({ total: 4, best: 3, streak: 1 })
  })

  it("gives twelve seconds at first, a little less for each rock, and never under seven", () => {
    expect([1, 2, 3, 6].map(windowOf)).toEqual([12_000, 11_500, 11_000, 9500])
    expect([11, 12, 400].map(windowOf)).toEqual([7000, 7000, 7000])
  })

  it("lives exactly as long as its window", () => {
    const score = run([0, 1000])
    expect(lives(score, score.last + windowOf(2) - 1)).toBe(true)
    expect(lives(score, score.last + windowOf(2))).toBe(false)
    expect(lives(NO_SCORE, T)).toBe(false)
  })

  it("the best one stays when the streak is lost", () => {
    const score = run([0, 1000, 1000, 1000, 60_000, 1000])
    expect(score).toMatchObject({ total: 6, best: 4, streak: 2 })
  })

  it("is a record once in each run: when it first goes past the best there was, from three on", () => {
    expect([1, 2, 3, 4].map((streak) => isRecord(streak, 0))).toEqual([false, false, true, false])
    expect([4, 5, 6, 7].map((streak) => isRecord(streak, 5))).toEqual([false, false, true, false])
  })
})

describe("what was kept", () => {
  const raw = (value: unknown) => JSON.stringify(value)

  it("comes back as it was, with a streak only while it is in time", () => {
    const score = { total: 40, best: 9, streak: 3, last: T }
    expect(parseScore(raw(score), T + 5000)).toEqual(score)
    expect(parseScore(raw(score), T + 11_000)).toEqual({ ...score, streak: 0 })
  })

  it.each([
    ["nothing", null], ["no JSON", "{total:"], ["a word", '"40"'], ["null", "null"], ["a list", "[1,2]"], ["a text for a number", raw({ total: "40" })],
    ["less than none", raw({ total: -3, best: 1, streak: 0, last: T })], ["half a rock", raw({ total: 1.5, best: 1, streak: 0, last: T })],
    ["more than can be counted", '{"total":1e400}'],
  ])("%s is no rock at all", (_what, text) => {
    expect(parseScore(text, T)).toEqual(NO_SCORE)
  })

  it("what cannot be true is put right, and the rocks are not lost", () => {
    expect(parseScore(raw({ total: 5, best: 80, streak: 90, last: T }), T)).toEqual({ total: 5, best: 5, streak: 5, last: T })
    expect(parseScore(raw({ total: 5, best: "x", streak: null, last: "now" }), T)).toEqual({ total: 5, best: 0, streak: 0, last: 0 })
    // A clock that was ahead does not make a streak that never ends.
    expect(parseScore(raw({ total: 5, best: 3, streak: 3, last: T + 3_600_000 }), T)).toMatchObject({ total: 5, best: 3, streak: 0 })
  })
})

describe("what is worth saying out loud", () => {
  const say = (total: number, streak: number, record = false) => milestone({ total, streak, best: 99, last: T }, record)

  it("a new best, every fifth of a streak, and round numbers of rocks: nothing else", () => {
    expect(say(12, 6, true)).toBe("Nueva mejor racha: 6.")
    expect(say(12, 5)).toBe("Racha de 5.")
    expect(say(12, 10)).toBe("Racha de 10.")
    expect([10, 50, 100, 300].map((total) => say(total, 1))).toEqual(["10 rocas.", "50 rocas.", "100 rocas.", "300 rocas."])
    expect([1, 2, 20, 60, 150].map((total) => say(total, 3))).toEqual(["", "", "", "", ""])
  })
})
