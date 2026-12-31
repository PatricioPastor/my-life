import { describe, expect, it } from "vitest"
import { drawStick, pullStick } from "./stick"

const AT = { x: 200, y: 500 }
const pull = (dx: number, dy = 0, boosting = false) => pullStick(AT, { x: AT.x + dx, y: AT.y + dy }, boosting)

describe("the stick under a finger", () => {
  it("says nothing within its dead zone, and from there grows evenly to all of it", () => {
    expect(pull(0).amount).toBe(0)
    expect(pull(7).amount).toBe(0)
    expect(pull(9).amount).toBeGreaterThan(0)
    expect(pull(36).amount).toBeCloseTo(0.5, 5)
    expect(pull(64).amount).toBe(1)
    expect(pull(80)).toMatchObject({ amount: 1, boost: false })
  })

  it("points the way the finger went from where it landed, wherever that was", () => {
    for (const [dx, dy] of [[50, 0], [0, -50], [-30, 40], [-50, -1]] as const) {
      expect(pull(dx, dy).way).toBeCloseTo(Math.atan2(dy, dx), 6)
    }
  })

  it("past its rim it boosts, and does not flicker there", () => {
    expect(pull(87).boost).toBe(false)
    expect(pull(88).boost).toBe(true)
    expect(pull(80, 0, true).boost).toBe(true)
    expect(pull(70, 0, true).boost).toBe(false)
  })

  it("goes along with a finger that goes on, so there is always way back in it", () => {
    let origin = AT
    for (let x = AT.x; x < 900; x += 13) origin = pullStick(origin, { x, y: 500 }, true).origin
    expect(origin.y).toBe(500)
    const finger = { x: 895, y: 500 }
    const { origin: at, amount, boost } = pullStick(origin, finger, true)
    expect(finger.x - at.x).toBeCloseTo(88, 5)
    expect([amount, boost]).toEqual([1, true])
    // From there, a short way back is less, and on the other side of it the ship is sent back.
    expect(pullStick(at, { x: at.x + 30, y: 500 }, true)).toMatchObject({ boost: false, origin: at })
    expect(Math.abs(pullStick(at, { x: at.x - 30, y: 500 }, false).way)).toBeCloseTo(Math.PI, 5)
    // Within its reach it stays where the finger landed.
    expect(pull(60).origin).toEqual(AT)
  })

  it("is drawn where it is, its dot under the finger, and gone when there is none", () => {
    const el = document.createElement("div")
    el.innerHTML = "<i></i>"
    drawStick(el, { origin: { x: 200, y: 500 }, finger: { x: 230, y: 500 }, way: 0, amount: 0.4, boost: false })
    expect(el.style.transform).toBe("translate3d(200px, 500px, 0)")
    expect((el.firstElementChild as HTMLElement).style.transform).toBe("translate3d(30px, 0px, 0)")
    expect([el.dataset.on, el.dataset.boost]).toEqual(["", undefined])
    drawStick(el, { origin: { x: 200, y: 500 }, finger: { x: 288, y: 500 }, way: 0, amount: 1, boost: true })
    expect(el.dataset.boost).toBe("")
    drawStick(el, null)
    expect([el.dataset.on, el.dataset.boost]).toEqual([undefined, undefined])
  })

  it("beside an edge a shorter way is all of it, toward that edge only, and it still points where the finger goes", () => {
    const screen = { width: 390, height: 844 }
    const from = (x: number, y: number, dx: number, dy: number) => pullStick({ x, y }, { x: x + dx, y: y + dy }, false, screen)
    // A thumb 60 px from the right side boosts before the 12 px the phone keeps for itself.
    expect(from(330, 500, 48, 0)).toMatchObject({ amount: 1, boost: true, way: 0 })
    expect(from(60, 500, -48, 0)).toMatchObject({ amount: 1, boost: true })
    expect(from(200, 790, 0, 42)).toMatchObject({ amount: 1, boost: true })
    // The other way, and away from every edge, nothing changes.
    expect(from(330, 500, -48, 0)).toEqual(pullStick({ x: 330, y: 500 }, { x: 282, y: 500 }, false))
    expect(from(200, 500, 40, 0)).toEqual(pull(40))
    expect(from(330, 500, 30, -30).way).toBeCloseTo(-Math.PI / 4, 6)
    // Right at the side it is not all or nothing.
    expect(from(384, 500, 4, 0).amount).toBeLessThan(0.3)
  })
})
