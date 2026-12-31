import { describe, expect, it, vi } from "vitest"
import { createSkyPan } from "./pan-controller"
import { onScreen } from "./world"

const SIZE = { width: 1440, height: 900 }
const WORLD = { x: 3744, y: 1980 }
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

  it("has no end: a drag is followed exactly however far it goes, and nothing pulls it back", () => {
    const pan = make()
    pan.grab()
    for (let i = 0; i < 200; i++) pan.drag(60, -60, 0.016)
    expect(pan.offset()).toEqual({ x: 12_000, y: -12_000 })
    pan.release(false)
    settle(pan)
    expect(pan.offset()).toEqual({ x: 12_000, y: -12_000 })
  })

  it("moves by the same exact steps after a very long way", () => {
    const pan = make()
    pan.follow({ x: 40_000_000, y: -90_000_000 })
    pan.grab()
    for (let i = 0; i < 10; i++) pan.drag(0.25, -1, 0.016)
    expect(pan.offset()).toEqual({ x: 40_000_002.5, y: -90_000_010 })
  })

  it("glides to where the wheel and the keys add up", () => {
    const pan = make()
    pan.scroll(-30, 0)
    pan.step(DT)
    pan.scroll(-30, 10)
    const took = settle(pan)
    expect(pan.offset()).toEqual({ x: -60, y: 10 })
    expect(took).toBeLessThan(0.36)
    pan.scroll(-5000, 5000)
    settle(pan)
    expect(pan.offset()).toEqual({ x: -5060, y: 5010 })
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

  it("goes home the shortest way, on past the seam from the far side, and is seen on the way", () => {
    const pan = make()
    pan.follow({ x: -2000, y: 700 })
    pan.home()
    let [last, fastest] = [-2000, 0]
    const took = settle(pan, () => {
      fastest = Math.max(fastest, last - pan.offset().x)
      expect(pan.offset().x).toBeLessThanOrEqual(last)
      last = pan.offset().x
    })
    expect(pan.offset()).toEqual({ x: -WORLD.x, y: 0 })
    expect(took).toBeGreaterThan(0.6)
    expect(took).toBeLessThan(1.4)
    expect(fastest).toBeLessThan(110)
    // There it is home: nothing is left to do.
    pan.home()
    expect(pan.step(DT)).toBe(false)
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

  it("brings a point of the sky into the view the shortest way, and leaves one that is there alone", () => {
    const pan = make()
    pan.follow({ x: -400, y: 0 })
    pan.reveal({ x: 0.75, y: 0.45 })
    expect(pan.step(DT)).toBe(false)
    expect(pan.offset().x).toBe(-400)
    pan.reveal({ x: 0.1, y: 0.5 })
    settle(pan)
    expect(onScreen({ x: 0.1, y: 0.5 }, pan.offset(), SIZE).x * 1440).toBeGreaterThanOrEqual(60)
    pan.follow({ x: -2400, y: 0 })
    pan.reveal({ x: 0.1, y: 0.5 })
    settle(pan)
    // On to its next copy, which was nearer than the one left behind.
    expect(pan.offset().x).toBeLessThan(-2400)
    expect(onScreen({ x: 0.1, y: 0.5 }, pan.offset(), SIZE).x * 1440).toBeLessThanOrEqual(1440 - 72)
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

  it("keeps the same part of the sky on another screen size, on whatever round it is", () => {
    const pan = make()
    pan.scroll(-144, 90)
    settle(pan)
    pan.resize({ width: 720, height: 450 })
    expect(pan.offset()).toEqual({ x: -72, y: 45 })
    pan.resize(SIZE)
    pan.follow({ x: 3 * WORLD.x - 144, y: -WORLD.y + 90 })
    pan.resize({ width: 390, height: 844 })
    const at = onScreen({ x: 0.5, y: 0.5 }, pan.offset(), { width: 390, height: 844 })
    expect(at.x).toBeCloseTo(0.4)
    expect(at.y).toBeCloseTo(0.4)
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
    it("moves only under the hand: no coasting and no glide", () => {
      const pan = make({ reduced: true })
      flick(pan, 20)
      expect(pan.offset()).toEqual({ x: 120, y: 0 })
      expect(pan.step(DT)).toBe(false)
      pan.scroll(-40, 15)
      expect(pan.offset()).toEqual({ x: 80, y: 15 })
      pan.grab()
      pan.drag(9000, 0, 0.016)
      expect(pan.offset().x).toBe(9080)
      pan.release(true)
      pan.home()
      expect(pan.offset()).toEqual({ x: 2 * WORLD.x, y: 0 })
      expect(pan.step(DT)).toBe(false)
    })
  })
})

describe("a sky that follows the ship", () => {
  it("goes where it is told, while the hand, the wheel and the keys are off", () => {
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
    expect(pan.offset()).toEqual({ x: 9000, y: -9000 })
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

describe("a sky pushed from the edge of the screen", () => {
  it("gathers its speed little by little, keeps it, and coasts to a stop when it is let go", () => {
    const pan = make()
    const heard = vi.fn()
    pan.subscribe(heard)
    pan.push({ x: -500, y: 0 })
    expect(heard).toHaveBeenCalledTimes(1)
    expect(pan.pushed()).toBe(true)
    const steps: number[] = []
    for (let i = 0; i < 180; i++) {
      const before = pan.offset().x
      expect(pan.step(DT)).toBe(true)
      steps.push(before - pan.offset().x)
    }
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]! - 1e-9)
    expect(steps[0]!).toBeLessThan(1)
    expect(steps.at(-1)! / DT).toBeCloseTo(500, -1)
    pan.push(null)
    const left = pan.offset().x
    const took = settle(pan)
    expect(pan.offset().x).toBeLessThan(left - 20)
    expect(took).toBeGreaterThan(0.2)
    expect(took).toBeLessThan(1)
  })

  it("turns with the hand without stopping", () => {
    const pan = make()
    pan.push({ x: -500, y: 0 })
    for (let i = 0; i < 60; i++) pan.step(DT)
    pan.push({ x: -350, y: 350 })
    const before = pan.offset()
    for (let i = 0; i < 60; i++) pan.step(DT)
    expect(pan.offset().x).toBeLessThan(before.x - 200)
    expect(pan.offset().y).toBeGreaterThan(100)
  })

  it("halts at once when it is told, under a press, and when the sky is switched off; and never starts then", () => {
    for (const end of [(p: ReturnType<typeof make>) => p.halt(), (p: ReturnType<typeof make>) => p.grab(), (p: ReturnType<typeof make>) => p.setEnabled(false)]) {
      const pan = make()
      pan.push({ x: 0, y: 500 })
      for (let i = 0; i < 30; i++) pan.step(DT)
      end(pan)
      const at = pan.offset()
      expect(pan.pushed()).toBe(false)
      expect(pan.step(DT)).toBe(false)
      expect(pan.offset()).toEqual(at)
    }
    const pan = make()
    pan.setEnabled(false)
    pan.push({ x: 0, y: 500 })
    expect(pan.pushed()).toBe(false)
  })

  it("with less motion goes slower, at one speed from start to end", () => {
    const pan = make({ reduced: true })
    pan.push({ x: -500, y: 0 })
    pan.step(DT)
    const first = -pan.offset().x
    pan.step(DT)
    expect(-pan.offset().x).toBeCloseTo(first * 2)
    expect(first / DT).toBeLessThan(300)
    pan.push(null)
    expect(pan.step(DT)).toBe(false)
  })
})

describe("a flick", () => {
  const glide = (far?: boolean) => {
    const pan = createSkyPan()
    pan.resize({ width: 390, height: 844 })
    pan.setEnabled(true)
    pan.grab()
    for (let i = 0; i < 8; i++) pan.drag(16, 0, 1 / 60)
    const { x } = pan.offset()
    pan.release(true, far)
    let steps = 0
    while (pan.step(1 / 60)) steps++
    return { by: pan.offset().x - x, seconds: steps / 60 }
  }

  it("may be let go to glide farther, and always ends", () => {
    const [short, long] = [glide(), glide(true)]
    expect(long.by).toBeGreaterThan(short.by * 1.4)
    expect(long.seconds).toBeLessThan(2)
    expect(glide(false)).toEqual(short)
  })

  it("the next one, let go as ever, is as short as ever", () => {
    const pan = createSkyPan()
    pan.setEnabled(true)
    const flick = (far: boolean) => {
      pan.grab()
      for (let i = 0; i < 8; i++) pan.drag(16, 0, 1 / 60)
      const { x } = pan.offset()
      pan.release(true, far)
      while (pan.step(1 / 60));
      return pan.offset().x - x
    }
    flick(true)
    expect(flick(false)).toBeCloseTo(glide().by, 6)
  })
})
