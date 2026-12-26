import { describe, expect, it } from "vitest"
import {
  QUALITY_LEVELS,
  UNCOVER_MS,
  frameDrawn,
  guessLevel,
  holdQuality,
  resizedQuality,
  startQuality,
  type Quality,
} from "./quality"

/** Feeds frames every `interval` ms for `ms`, from where the clock stands; `interval` may depend on the level. */
function run(q: Quality, from: number, ms: number, interval: number | ((level: number) => number)) {
  let now = from
  const levels: number[] = [q.level]
  while (now < from + ms) {
    now += typeof interval === "number" ? interval : interval(q.level)
    q = frameDrawn(q, now)
    if (q.level !== levels[levels.length - 1]) levels.push(q.level)
  }
  return { q, now, levels }
}

describe("the levels", () => {
  it("go from the full look down in resolution, and only then to 30 fps", () => {
    expect(QUALITY_LEVELS.map((l) => l.scale)).toEqual([1, 0.75, 0.6, 0.6])
    expect(QUALITY_LEVELS.map((l) => l.fps)).toEqual([null, null, null, 30])
  })
})

describe("stepping down", () => {
  it("never moves on a machine that keeps up, at 50, 60 or 144 Hz", () => {
    for (const interval of [20, 16.7, 6.9]) expect(run(startQuality(0), 0, 60_000, interval).levels).toEqual([0])
  })

  it("ignores a short burst of slow frames", () => {
    const smooth = run(startQuality(0), 0, 3000, 16.7)
    const burst = run(smooth.q, smooth.now, 400, 60)
    expect(run(burst.q, burst.now, 5000, 16.7).levels).toEqual([0])
  })

  it("steps down once after sustained slowness, and holds where the frames are smooth", () => {
    const { levels, q } = run(startQuality(0), 0, 5000, (level) => (level === 0 ? 33 : 16.7))
    expect(levels).toEqual([0, 1])
    expect(q.level).toBe(1)
  })

  it("goes straight to the lowest resolution when the frames are very slow, within a second and a half", () => {
    const { levels } = run(startQuality(0), 0, 1500, (level) => (level === 0 ? 80 : 20))
    expect(levels).toEqual([0, 2])
  })

  it("caps at 30 fps when the lowest resolution helped but is still slow", () => {
    const { levels } = run(startQuality(0), 0, 6000, (level) => [90, 60, 40, 34][level])
    expect(levels).toEqual([0, 2, 3])
  })

  it("returns to the full look when resolution is not the problem (a 30 fps browser cap)", () => {
    const { levels, q, now } = run(startQuality(0), 0, 10_000, 33.3)
    expect(levels).toEqual([0, 1, 2, 0])
    // And it does not try again soon.
    expect(run(q, now, 40_000, 33.3).levels).toEqual([0])
  })
})

describe("stepping up", () => {
  it("waits for a long calm before trying a higher level", () => {
    const start = startQuality(0, 1)
    expect(run(start, 0, 5000, 16.7).levels).toEqual([1])
    expect(run(start, 0, 9000, 16.7).levels).toEqual([1, 0])
  })

  it("never oscillates: a level that failed is retried later once, then left alone", () => {
    const { levels } = run(startQuality(0), 0, 10 * 60_000, (level) => (level === 0 ? 33 : 16.7))
    expect(levels).toEqual([0, 1, 0, 1, 0, 1])
  })

  it("does not rise while the frames are only middling", () => {
    let q = startQuality(0, 1)
    let now = 0
    for (let i = 0; i < 2000; i++) {
      now += i % 4 === 0 ? 33 : 16.7
      q = frameDrawn(q, now)
    }
    expect(q.level).toBe(1)
  })

  it("leaves the 30 fps cap first, keeping the resolution", () => {
    const { levels } = run(startQuality(0, 3), 0, 8000, (level) => (level === 3 ? 33.3 : 16.7))
    expect(levels[1]).toBe(2)
  })
})

describe("ignored frames", () => {
  it("does not count the first moments", () => {
    const { q, now } = run(startQuality(0), 0, 350, 100)
    expect(run(q, now, 5000, 16.7).levels).toEqual([0])
  })

  it("does not count a pause, however long, nor the moments after it", () => {
    const smooth = run(startQuality(0), 0, 3000, 16.7)
    const back = holdQuality(smooth.q, smooth.now + 60_000)
    const after = run(back, smooth.now + 60_000, 350, 100)
    expect(run(after.q, after.now, 5000, 16.7).levels).toEqual([0])
  })

  it("waits longer when the portal is still fading over the sky", () => {
    const shown = holdQuality(startQuality(0), 0, UNCOVER_MS)
    const fading = run(shown, 0, 900, 60)
    expect(run(fading.q, fading.now, 5000, 16.7).levels).toEqual([0])
  })

  it("does not count a stall of over a second, even when nobody announced it", () => {
    let { q, now } = run(startQuality(0), 0, 3000, 16.7)
    for (let i = 0; i < 10; i++) {
      now += 1500
      q = frameDrawn(q, now)
    }
    expect(q.level).toBe(0)
  })

  it("keeps the level across a pause", () => {
    expect(holdQuality(startQuality(0, 2), 1000).level).toBe(2)
  })

  it("keeps the level across a resize, but may try higher ones again", () => {
    const stuck = run(startQuality(0), 0, 5 * 60_000, (level) => (level === 0 ? 33 : 16.7))
    expect(stuck.q.level).toBe(1)
    const resized = resizedQuality(stuck.q, stuck.now)
    expect(resized.level).toBe(1)
    expect(run(resized, stuck.now, 20_000, 16.7).levels).toEqual([1, 0])
  })
})

describe("guessLevel", () => {
  it("turns what one frame cost into a starting level", () => {
    expect([0, 3, 11, 14, 17, 24, 40, 200].map(guessLevel)).toEqual([0, 0, 0, 1, 1, 2, 3, 3])
  })

  it("starts at the full look when nothing could be measured", () => {
    expect(guessLevel(Number.NaN)).toBe(0)
    expect(guessLevel(-2)).toBe(0)
  })
})
