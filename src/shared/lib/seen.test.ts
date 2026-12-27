import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { forgetSeenForTests, markSeen, seen } from "./seen"

beforeEach(() => {
  localStorage.clear()
  forgetSeenForTests()
})
afterEach(() => vi.restoreAllMocks())

it("remembers across visits what was shown", () => {
  expect(seen("hint")).toBe(false)
  markSeen("hint")
  forgetSeenForTests()
  expect(seen("hint")).toBe(true)
  expect(seen("other")).toBe(false)
})

it("with storage blocked, still never shows it twice in a visit", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked")
  })
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked")
  })
  expect(seen("hint")).toBe(false)
  markSeen("hint")
  expect(seen("hint")).toBe(true)
})
