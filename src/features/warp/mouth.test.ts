import { describe, expect, it } from "vitest"
import { CLOSES_S, createMouth, OPENS_S, WIDEST } from "./mouth"

const run = (mouth: ReturnType<typeof createMouth>, seconds: number, hz = 60) => {
  const sizes: number[] = []
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    mouth.step(1 / hz)
    sizes.push(mouth.size)
  }
  return sizes
}

describe("the mouth of a portal", () => {
  it("is a spark, then tears open, goes past its size and settles at it", () => {
    const mouth = createMouth()
    mouth.open()
    expect(mouth.spark).toBe(0)
    run(mouth, 0.05)
    expect(mouth.size).toBe(0)
    const sizes = run(mouth, 1.6)
    expect(Math.max(...sizes)).toBeGreaterThan(1.05)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(WIDEST)
    expect(mouth).toMatchObject({ state: "open", size: 1, torn: 0, spark: -1 })
  })

  it("can be gone through half a second after it is asked to open", () => {
    const mouth = createMouth()
    mouth.open()
    run(mouth, OPENS_S)
    expect(Math.abs(mouth.size - 1)).toBeLessThan(0.13)
  })

  it("is not round while it tears", () => {
    const mouth = createMouth()
    mouth.open()
    run(mouth, 0.15)
    expect(mouth.torn).toBeGreaterThan(0.2)
  })

  it("takes a breath, falls into a point, leaves a spark and is closed on time", () => {
    const mouth = createMouth()
    mouth.set(true)
    mouth.close()
    const sizes = run(mouth, CLOSES_S)
    expect(Math.max(...sizes)).toBeGreaterThan(1.01)
    // Faster the smaller it is, and never back.
    const from = sizes.indexOf(Math.max(...sizes))
    for (let i = from + 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1])
    expect(mouth).toMatchObject({ state: "closed", size: 0, spark: -1 })
  })

  it("changes its mind from where it is, without a jump", () => {
    const mouth = createMouth()
    mouth.open()
    run(mouth, 0.3)
    let was = mouth.size
    const steady = (sizes: number[]) => {
      for (const size of sizes) {
        expect(Math.abs(size - was)).toBeLessThan(0.16)
        was = size
      }
    }
    mouth.close()
    steady(run(mouth, 0.2))
    expect(mouth.state).toBe("closing")
    mouth.open()
    steady(run(mouth, 2))
    expect(mouth.state).toBe("open")
  })

  it("is the same at any frame rate", () => {
    const at = (hz: number) => {
      const mouth = createMouth()
      mouth.open()
      run(mouth, 0.4, hz)
      return mouth.size
    }
    expect(at(30)).toBeCloseTo(at(120), 6)
  })
})
