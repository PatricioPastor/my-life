import { describe, expect, it } from "vitest"
import { CARD_GAP, marginFor, stackCards } from "./margin-layout"

describe("stackCards", () => {
  it("sets each card level with its phrase when there is room", () => {
    expect(stackCards([10, 400, 900], [100, 50, 80])).toEqual([10, 400, 900])
  })

  it("pushes a card down past the one above when the two would overlap, and the next ones after it", () => {
    expect(stackCards([10, 20, 30, 1000], [100, 50, 80, 10])).toEqual([10, 110 + CARD_GAP, 160 + 2 * CARD_GAP, 1000])
  })

  it("never lifts a card above its phrase, nor out of the page", () => {
    expect(stackCards([-5, 300], [10, 10])).toEqual([0, 300])
    expect(stackCards([], [])).toEqual([])
  })
})

describe("marginFor", () => {
  it("has a margin only where a 640 px column leaves room for one, narrower on a small laptop", () => {
    expect(marginFor(390)).toBeNull()
    expect(marginFor(927)).toBeNull()
    expect(marginFor(928)).toEqual({ gap: 48, card: 240 })
    expect(marginFor(976)).toEqual({ gap: 48, card: 288 })
    expect(marginFor(1012)).toEqual({ gap: 72, card: 300 })
    expect(marginFor(2000)).toEqual({ gap: 72, card: 300 })
  })
})
