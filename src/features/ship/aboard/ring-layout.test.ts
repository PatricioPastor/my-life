import { describe, expect, it } from "vitest"
import { berthsFor } from "./calm-spot"
import { arrange, ringPlace, ringSize } from "./ring-layout"

const VIEWS = [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]
const ids = (n: number) => ["pilot", "a", "b", "c", "d", "e"].slice(0, n)

describe("the ring around the ship", () => {
  it("pairs the actions on shared lines, with what is left over under the first one", () => {
    expect(arrange(["go", "a", "b", "c", "d"])).toEqual({ main: "go", rows: [["a", "b"], ["c", "d"]], foot: null })
    expect(arrange(["go", "a", "b", "c", "d", "e"])).toEqual({ main: "go", rows: [["a", "b"], ["c", "d"]], foot: "e" })
    expect(arrange(["go", "a", "b", "c"])).toEqual({ main: "go", rows: [["a", "b"]], foot: "c" })
  })

  it("leaves the ship the same air on both sides, more than a word's", () => {
    for (const view of VIEWS) {
      const size = ringSize(view.width, arrange(ids(5)))
      const [ship] = berthsFor(view)
      // Seen from behind, its widest, a ship is a little over its length across.
      expect((size.ship.width - ship.size * 1.08) / 2, `${view.width}`).toBeGreaterThanOrEqual(view.width < 390 ? 5 : 11)
      expect(size.width / 2 - size.ship.width / 2, `${view.width}`).toBeGreaterThanOrEqual(view.width < 360 ? 100 : 123)
    }
  })

  it("keeps the order it was given for the keyboard", () => {
    const { main, rows, foot } = arrange(["go", "a", "b", "c", "d", "e"])
    expect([main, ...rows.flat(), foot]).toEqual(["go", "a", "b", "c", "d", "e"])
  })

  it.each(VIEWS)("is never cut at $width x $height, wherever the ship is", (view) => {
    for (const count of [4, 5, 6]) {
      const size = ringSize(view.width, arrange(ids(count)))
      for (let x = 0; x <= view.width; x += view.width / 8) {
        for (let y = 0; y <= view.height; y += view.height / 8) {
          const ship = ringPlace({ x, y }, size, view)
          const [left, top] = [ship.x - size.width / 2, ship.y - size.centre]
          expect(left).toBeGreaterThanOrEqual(0)
          expect(top).toBeGreaterThanOrEqual(0)
          expect(left + size.width).toBeLessThanOrEqual(view.width)
          expect(top + size.height).toBeLessThanOrEqual(view.height)
        }
      }
    }
  })

  it.each([
    { view: { width: 390, height: 844 }, insets: { top: 59, right: 0, bottom: 34, left: 0 } },
    { view: { width: 844, height: 390 }, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
    { view: { width: 360, height: 640 }, insets: { top: 24, right: 0, bottom: 48, left: 0 } },
  ])("keeps clear of the notch and the home indicator at $view.width", ({ view, insets }) => {
    for (const count of [4, 5, 6]) {
      const size = ringSize(view.width, arrange(ids(count)), insets)
      for (let x = 0; x <= view.width; x += view.width / 8) {
        for (let y = 0; y <= view.height; y += view.height / 8) {
          const ship = ringPlace({ x, y }, size, view)
          const [left, top] = [ship.x - size.width / 2, ship.y - size.centre]
          expect(left).toBeGreaterThanOrEqual(insets.left)
          expect(top).toBeGreaterThanOrEqual(insets.top)
          expect(left + size.width).toBeLessThanOrEqual(view.width - insets.right)
          expect(top + size.height).toBeLessThanOrEqual(view.height - insets.bottom)
        }
      }
    }
  })

  it("does not move the ship when there is room around it", () => {
    const view = { width: 1440, height: 900 }
    expect(ringPlace({ x: 700, y: 450 }, ringSize(1440, arrange(ids(5))), view)).toEqual({ x: 700, y: 450 })
  })
})
