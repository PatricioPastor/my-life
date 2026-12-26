import { describe, expect, it } from "vitest"
import { CELL_SHARES, createFramePacer, type FramePacer } from "./frame-pacer"

/** Feeds `seconds` of animation frames `ms(i)` apart and returns the clock's end. */
function run(pacer: FramePacer, from: number, seconds: number, ms: (i: number) => number, seen?: (p: FramePacer, now: number) => void) {
  let now = from
  for (let i = 0; now < from + seconds * 1000; i++) {
    now += ms(i)
    pacer.tick(now)
    seen?.(pacer, now)
  }
  return now
}

const steady = (ms: number) => () => ms

describe("createFramePacer cap", () => {
  it("draws every frame at 60 fps and changes nothing while frames are on time", () => {
    const pacer = createFramePacer({ now: 0 })
    let drawn = 0
    for (let i = 1; i <= 1200; i++) if (pacer.tick(i * 16.7)) drawn++
    expect(drawn).toBe(1200)
    expect(pacer.level()).toEqual({ capped: false, cells: 0 })
    expect(pacer.cellShare()).toBe(CELL_SHARES[0])
  })

  it("keeps a fixed cap it is given, and never raises it", () => {
    const pacer = createFramePacer({ now: 0, maxFps: 20 })
    let drawn = 0
    for (let i = 1; i <= 1200; i++) if (pacer.tick(i * 16.667)) drawn++
    expect(drawn).toBeGreaterThan(390)
    expect(drawn).toBeLessThanOrEqual(401)
    expect(pacer.cellShare()).toBe(CELL_SHARES[0])
  })
})

describe("createFramePacer adaptation", () => {
  it("drops to 30 fps after sustained slow frames, before touching the cells", () => {
    const pacer = createFramePacer({ now: 0 })
    let now = run(pacer, 0, 0.9, steady(28))
    expect(pacer.level()).toEqual({ capped: false, cells: 0 })
    now = run(pacer, now, 2.5, steady(28), (p) => expect(p.level().cells).toBe(0))
    expect(pacer.level().capped).toBe(true)
    // Relieved: 60 Hz frames come on time again, and half of them draw.
    let drawn = 0
    for (let i = 1; i <= 60; i++) if (pacer.tick(now + i * 16.667)) drawn++
    expect(drawn).toBeGreaterThanOrEqual(29)
    expect(drawn).toBeLessThanOrEqual(31)
  })

  it("then loses cells one step at a time while the capped frames are still late, and stops at the last step", () => {
    const pacer = createFramePacer({ now: 0 })
    const steps: number[] = []
    run(pacer, 0, 30, steady(60), (p) => {
      if (steps.at(-1) !== p.cellShare()) steps.push(p.cellShare())
    })
    expect(steps).toEqual([...CELL_SHARES])
  })

  it("ignores the first frames, a single long task and a hidden tab's gap", () => {
    const first = createFramePacer({ now: 0 })
    let now = run(first, 0, 0.45, steady(45))
    run(first, now, 5, steady(16.7))
    expect(first.level().capped).toBe(false)

    const hitch = createFramePacer({ now: 0 })
    run(hitch, 0, 10, (i) => (i % 60 === 59 ? 240 : 16.7))
    expect(hitch.level().capped).toBe(false)

    const hidden = createFramePacer({ now: 0 })
    now = run(hidden, 0, 2, steady(16.7))
    for (let k = 0; k < 20; k++) {
      now += 30_000
      hidden.resume(now)
      now = run(hidden, now, 0.3, steady(16.7))
      // A tab whose events were missed: one enormous interval, no resume().
      now = run(hidden, now + 5000, 0.3, steady(16.7))
    }
    expect(hidden.level().capped).toBe(false)
  })

  it("leaves a 30 Hz display at full cells", () => {
    const pacer = createFramePacer({ now: 0 })
    run(pacer, 0, 30, steady(33.4))
    expect(pacer.level().cells).toBe(0)
  })

  it("tries the full rate once more after a long healthy stretch, and settles if that fails: no oscillation", () => {
    const pacer = createFramePacer({ now: 0 })
    // A device that is late only when it draws every frame.
    const changes: boolean[] = []
    let now = 0
    for (let i = 0; now < 120_000; i++) {
      now += pacer.level().capped ? 16.7 : 28
      pacer.tick(now)
      if (changes.at(-1) !== pacer.level().capped) changes.push(pacer.level().capped)
    }
    expect(changes).toEqual([false, true, false, true])
  })

  it("returns to the full rate for good when the slow stretch was temporary, and never gives cells back", () => {
    const pacer = createFramePacer({ now: 0 })
    let now = run(pacer, 0, 6, steady(60))
    const cells = pacer.cellShare()
    expect(cells).toBeLessThan(CELL_SHARES[0])
    now = run(pacer, now, 12, steady(16.7))
    expect(pacer.level().capped).toBe(false)
    expect(pacer.cellShare()).toBe(cells)
    run(pacer, now, 20, steady(16.7))
    expect(pacer.level().capped).toBe(false)
  })

  it("starts from the level a previous portal settled on", () => {
    const pacer = createFramePacer({ now: 0, start: { capped: true, cells: 1 } })
    expect(pacer.cellShare()).toBe(CELL_SHARES[1])
    expect(pacer.tick(16.7)).toBe(false)
  })
})
