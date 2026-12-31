import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NO_SCORE } from "./score"
import { countRock, forgetScoreForTests, score, SCORE_KEY, serverScore, subscribeScore } from "./score-store"

const T = 1_700_000_000_000
beforeEach(() => {
  vi.useFakeTimers({ now: T })
  localStorage.clear()
  forgetScoreForTests()
})
afterEach(() => {
  forgetScoreForTests()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const kept = () => JSON.parse(localStorage.getItem(SCORE_KEY)!)
/** What another tab leaves there, and what this one hears of it. */
const elsewhere = (value: unknown, tells = true) => {
  localStorage.setItem(SCORE_KEY, JSON.stringify(value))
  if (tells) window.dispatchEvent(new StorageEvent("storage", { key: SCORE_KEY }))
}

describe("the rocks this device has opened", () => {
  it("are none at first and on the server, and the same object until something changes", () => {
    expect(score()).toEqual(NO_SCORE)
    expect(score()).toBe(score())
    expect(serverScore()).toBe(serverScore())
    expect(serverScore()).toEqual(NO_SCORE)
    expect(localStorage.length).toBe(0)
  })

  it("are kept one by one, and told", () => {
    const heard = vi.fn()
    const stop = subscribeScore(heard)
    expect(countRock()).toEqual({ score: { total: 1, best: 1, streak: 1, last: T }, record: false })
    vi.advanceTimersByTime(4000)
    countRock()
    expect(score()).toEqual({ total: 2, best: 2, streak: 2, last: T + 4000 })
    expect(kept()).toEqual(score())
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    countRock()
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it("a reload keeps the streak only while it is in time", () => {
    countRock()
    countRock()
    vi.advanceTimersByTime(6000)
    forgetScoreForTests()
    expect(score()).toMatchObject({ total: 2, streak: 2 })
    vi.advanceTimersByTime(6000)
    forgetScoreForTests()
    expect(score()).toMatchObject({ total: 2, best: 2, streak: 0 })
  })

  it("says a new best streak once", () => {
    elsewhere({ total: 9, best: 3, streak: 0, last: 0 })
    const records = Array.from({ length: 6 }, () => {
      vi.advanceTimersByTime(1000)
      return countRock().record
    })
    expect(records).toEqual([false, false, false, true, false, false])
    // In the middle of that run the page loads again: it was said already.
    forgetScoreForTests()
    vi.advanceTimersByTime(1000)
    expect(countRock()).toMatchObject({ record: false, score: { best: 7 } })
  })

  it("two tabs lose none: each one counts on what the other left, told or not", () => {
    countRock()
    elsewhere({ total: 7, best: 4, streak: 2, last: T }, false)
    expect(countRock().score).toMatchObject({ total: 8, best: 4, streak: 3 })
    expect(kept().total).toBe(8)
  })

  it("hears the other tab, and what was erased is gone", () => {
    const heard = vi.fn()
    subscribeScore(heard)
    elsewhere({ total: 30, best: 6, streak: 0, last: 0 })
    expect(score().total).toBe(30)
    expect(heard).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new StorageEvent("storage", { key: "ship-style" }))
    expect(heard).toHaveBeenCalledTimes(1)
    localStorage.clear()
    window.dispatchEvent(new StorageEvent("storage", { key: null }))
    expect(score()).toEqual(NO_SCORE)
  })

  it.each(["{", '{"total":-1}', "null"])("%s in there is nothing, and is written over by the next rock", (raw) => {
    localStorage.setItem(SCORE_KEY, raw)
    expect(score()).toEqual(NO_SCORE)
    countRock()
    expect(kept().total).toBe(1)
  })

  it("counts for the visit with the storage blocked", () => {
    for (const name of ["getItem", "setItem"] as const) vi.spyOn(Storage.prototype, name).mockImplementation(() => { throw new Error("blocked") })
    expect(score()).toEqual(NO_SCORE)
    countRock()
    expect(countRock().score).toMatchObject({ total: 2, streak: 2 })
  })

  it("full, it goes on counting, and writes all of them once there is room", () => {
    elsewhere({ total: 5, best: 2, streak: 0, last: 0 })
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full") })
    countRock()
    expect(countRock().score).toMatchObject({ total: 7, streak: 2 })
    expect(kept().total).toBe(5)
    full.mockRestore()
    expect(countRock().score).toMatchObject({ total: 8, best: 3, streak: 3 })
    expect(kept()).toEqual(score())
    expect(countRock().score.total).toBe(9)
  })
})
