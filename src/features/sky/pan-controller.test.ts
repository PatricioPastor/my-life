import { describe, expect, it, vi } from "vitest"
import { createSkyPan, EDGE_SLACK_PX } from "./pan-controller"

const SIZE = { width: 1440, height: 900 }
const REACH = { x: 252, y: 158 }
const DT = 1 / 60

function make(over: { reduced?: boolean; size?: { width: number; height: number } } = {}) {
  const pan = createSkyPan()
  pan.resize(over.size ?? SIZE)
  pan.setReduced(over.reduced ?? false)
  pan.setEnabled(true)
  return pan
}
/** Runs the loop until it has nothing left to do; returns the seconds it took. */
function settle(pan: ReturnType<typeof createSkyPan>, each?: () => void) {
  let n = 0
  while (pan.step(DT)) {
    each?.()
    if (++n > 1000) throw new Error("never settles")
  }
  return n * DT
}
const flick = (pan: ReturnType<typeof createSkyPan>, x: number, y = 0) => {
  pan.grab()
  for (let i = 0; i < 6; i++) pan.drag(x, y, 0.016)
  pan.release(true)
}

describe("the sky's pan", () => {
  it("rests at zero and does nothing by itself", () => {
    const pan = make()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    expect(pan.step(DT)).toBe(false)
  })

  it("follows the hand exactly, on both axes", () => {
    const pan = make()
    pan.grab()
    pan.drag(40, -25, 0.016)
    pan.drag(10, 5, 0.016)
    expect(pan.offset()).toEqual({ x: 50, y: -20 })
  })

  it("stays where it is left: it never returns to rest on its own", () => {
    const pan = make()
    pan.grab()
    pan.drag(120, 60, 0.016)
    pan.release(false)
    settle(pan)
    for (let i = 0; i < 600; i++) pan.step(DT)
    expect(pan.offset()).toEqual({ x: 120, y: 60 })
  })

  it("coasts a little after a flick, and stops in under a second", () => {
    const pan = make()
    flick(pan, 12)
    const left = pan.offset().x
    const took = settle(pan)
    expect(pan.offset().x).toBeGreaterThan(left + 20)
    expect(pan.offset().x).toBeLessThan(left + 160)
    expect(took).toBeLessThan(1)
  })

  it("has a soft edge: a drag goes a little past it and the sky eases back to exactly the edge", () => {
    const pan = make()
    pan.grab()
    for (let i = 0; i < 100; i++) pan.drag(60, -60, 0.016)
    expect(pan.offset().x).toBeGreaterThan(REACH.x + 10)
    expect(pan.offset().x).toBeLessThanOrEqual(REACH.x + EDGE_SLACK_PX)
    expect(pan.offset().y).toBeGreaterThanOrEqual(-REACH.y - EDGE_SLACK_PX)
    pan.release(true)
    const took = settle(pan)
    expect(pan.offset()).toEqual({ x: REACH.x, y: -REACH.y })
    expect(took).toBeLessThan(1.2)
  })

  it("never leaves the soft edge, whatever is thrown at it", () => {
    const pan = make()
    for (const [x, y] of [[400, 0], [-900, 300], [50, -700]]) {
      flick(pan, x, y)
      settle(pan, () => {
        expect(Math.abs(pan.offset().x)).toBeLessThanOrEqual(REACH.x + EDGE_SLACK_PX)
        expect(Math.abs(pan.offset().y)).toBeLessThanOrEqual(REACH.y + EDGE_SLACK_PX)
      })
      expect(Math.abs(pan.offset().x)).toBeLessThanOrEqual(REACH.x)
    }
  })

  it("glides to where the wheel and the keys add up, never past the edge", () => {
    const pan = make()
    pan.scroll(-30, 0)
    pan.step(DT)
    pan.scroll(-30, 10)
    const took = settle(pan)
    expect(pan.offset()).toEqual({ x: -60, y: 10 })
    expect(took).toBeLessThan(0.36)
    pan.scroll(-5000, 5000)
    settle(pan, () => expect(Math.abs(pan.offset().x)).toBeLessThanOrEqual(REACH.x))
    expect(pan.offset()).toEqual({ x: -REACH.x, y: REACH.y })
  })

  it("goes home in one quiet glide, with no overshoot", () => {
    const pan = make()
    pan.scroll(-200, 100)
    settle(pan)
    pan.home()
    let last = -200
    settle(pan, () => {
      expect(pan.offset().x).toBeGreaterThanOrEqual(last)
      expect(pan.offset().x).toBeLessThanOrEqual(0)
      last = pan.offset().x
    })
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it("stops under a press: a hand on a gliding sky holds it", () => {
    const pan = make()
    flick(pan, 14)
    pan.step(DT)
    pan.grab()
    const held = pan.offset()
    expect(pan.step(DT)).toBe(false)
    expect(pan.offset()).toEqual(held)
  })

  it("brings a point of the sky into the view, and leaves one that is there alone", () => {
    const pan = make()
    pan.scroll(-2000, 0)
    settle(pan)
    pan.reveal({ x: 0.75, y: 0.45 })
    expect(pan.step(DT)).toBe(false)
    expect(pan.offset().x).toBe(-REACH.x)
    pan.reveal({ x: 0.1, y: 0.5 })
    settle(pan)
    expect(0.1 * 1440 + pan.offset().x).toBeGreaterThanOrEqual(60)
  })

  it("does nothing while it is off, and halts where it was: a trip into a star finds the same view on the way back", () => {
    const pan = make()
    flick(pan, -14)
    pan.step(DT)
    pan.setEnabled(false)
    const at = pan.offset()
    pan.drag(50, 50, 0.016)
    pan.scroll(80, 80)
    pan.home()
    pan.reveal({ x: 0, y: 0 })
    for (let i = 0; i < 100; i++) pan.step(DT)
    expect(pan.offset()).toEqual(at)
    pan.setEnabled(true)
    expect(pan.offset()).toEqual(at)
  })

  it("keeps the same part of the sky on another screen size, inside the new edges", () => {
    const pan = make()
    pan.scroll(-144, 90)
    settle(pan)
    pan.resize({ width: 720, height: 450 })
    expect(pan.offset()).toEqual({ x: -72, y: 45 })
    pan.resize(SIZE)
    pan.scroll(-2000, 0)
    settle(pan)
    pan.resize({ width: 390, height: 844 })
    expect(Math.abs(pan.offset().x)).toBeLessThanOrEqual(117)
  })

  it("tells who draws it when it moves, and only then", () => {
    const pan = make()
    const heard = vi.fn()
    const stop = pan.subscribe(heard)
    pan.step(DT)
    pan.home()
    expect(heard).not.toHaveBeenCalled()
    pan.scroll(-10, 0)
    settle(pan)
    expect(heard).toHaveBeenCalled()
    heard.mockClear()
    for (let i = 0; i < 60; i++) pan.step(DT)
    expect(heard).not.toHaveBeenCalled()
    stop()
    pan.scroll(-10, 0)
    expect(heard).not.toHaveBeenCalled()
  })

  describe("with reduced motion", () => {
    it("moves only under the hand: no coasting, no glide, no soft edge", () => {
      const pan = make({ reduced: true })
      flick(pan, 20)
      expect(pan.offset()).toEqual({ x: 120, y: 0 })
      expect(pan.step(DT)).toBe(false)
      pan.scroll(-40, 15)
      expect(pan.offset()).toEqual({ x: 80, y: 15 })
      pan.grab()
      pan.drag(9000, 0, 0.016)
      expect(pan.offset().x).toBe(REACH.x)
      pan.release(true)
      pan.home()
      expect(pan.offset()).toEqual({ x: 0, y: 0 })
      expect(pan.step(DT)).toBe(false)
    })
  })
})

describe("a sky that follows the ship", () => {
  it("goes where it is told within its bounds, while the hand, the wheel and the keys are off", () => {
    const pan = make()
    pan.setEnabled(false)
    const moved = vi.fn()
    pan.subscribe(moved)
    pan.follow({ x: 60, y: -20 })
    expect(pan.offset()).toEqual({ x: 60, y: -20 })
    expect(moved).toHaveBeenCalledTimes(1)
    pan.scroll(80, 0)
    pan.home()
    settle(pan)
    expect(pan.offset()).toEqual({ x: 60, y: -20 })
    pan.follow({ x: 9000, y: -9000 })
    expect(pan.offset()).toEqual({ x: REACH.x, y: -REACH.y })
  })

  it("stays there, and is the visitor's again, once the ship is let go", () => {
    const pan = make()
    pan.setEnabled(false)
    pan.follow({ x: 100, y: 0 })
    pan.setEnabled(true)
    settle(pan)
    expect(pan.offset()).toEqual({ x: 100, y: 0 })
    pan.home()
    settle(pan)
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })
})
