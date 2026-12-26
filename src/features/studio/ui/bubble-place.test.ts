import { describe, expect, it } from "vitest"
import { bubbleLeft } from "./bubble-place"

/** The text at 1440 px: a 640 px column from 211, and its margin from 923. */
const column = { left: 211, right: 851 }
const place = (words: number, over: object = {}) => bubbleLeft({ words, width: 575, column, screen: 1440, roomy: true, ...over })

describe("where the tools of the selected words go", () => {
  it("starts with the words", () => expect(place(230)).toBe(230))
  it("stays in the column on a wide screen, off what is in the margin", () => {
    expect(place(433)).toBe(851 - 575)
    expect(place(840) + 575).toBe(column.right)
  })
  it("uses the whole width of a phone, but for its edges", () => {
    const phone = { column: { left: 20, right: 340 }, screen: 360, roomy: false }
    expect(place(100, { ...phone, width: 336 })).toBe(12)
    expect(place(200, { ...phone, width: 240 })).toBe(360 - 240 - 12)
    expect(place(4, { ...phone, width: 100 })).toBe(12)
  })
})
