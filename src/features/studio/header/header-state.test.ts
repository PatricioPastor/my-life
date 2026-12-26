import { describe, expect, it } from "vitest"
import { HEADER_AT_REST, headerReducer, type HeaderEvent } from "./header-state"

const after = (...events: HeaderEvent[]) => events.reduce(headerReducer, HEADER_AT_REST).away
const scroll = (y: number): HeaderEvent => ({ type: "scroll", y })
const typed: HeaderEvent = { type: "typed" }

describe("the header", () => {
  it("is there when the page opens", () => expect(HEADER_AT_REST.away).toBe(false))
  it("moves away while writing", () => expect(after(typed)).toBe(true))
  it("moves away on the way down and returns on the way up", () => {
    expect(after(scroll(200))).toBe(true)
    expect(after(scroll(200), scroll(190))).toBe(false)
  })
  it("ignores a tremor, and the bounce at the top of the page", () => {
    expect(after(scroll(200), scroll(198))).toBe(true)
    expect(after(scroll(-20), scroll(0))).toBe(false)
    expect(after(scroll(12))).toBe(false)
  })
  it("returns when the pointer nears the top, and not from below", () => {
    expect(after(typed, { type: "pointer", y: 60 })).toBe(false)
    expect(after(typed, { type: "pointer", y: 300 })).toBe(true)
  })
  it("returns when it is asked for", () => expect(after(typed, { type: "asked" })).toBe(false))
  it("stays while there is something to say, and until the next typing once it is solved", () => {
    expect(after(typed, { type: "alert", on: true })).toBe(false)
    expect(after({ type: "alert", on: true }, typed, scroll(500))).toBe(false)
    expect(after({ type: "alert", on: true }, { type: "alert", on: false })).toBe(false)
    expect(after({ type: "alert", on: true }, { type: "alert", on: false }, typed)).toBe(true)
  })
})
