import { describe, expect, it } from "vitest"
import { bufferDensity, cellGrid } from "./cell-grid"

describe("cellGrid", () => {
  it("has one texel per cell plus a spare one, so rounding never samples outside", () => {
    expect(cellGrid(1920, 1080, 6)).toEqual({ cols: 321, rows: 181 })
    expect(cellGrid(390, 844, 6)).toEqual({ cols: 66, rows: 142 })
  })

  it("follows the pixel param, and never divides by less than 1", () => {
    expect(cellGrid(600, 300, 3)).toEqual({ cols: 201, rows: 101 })
    expect(cellGrid(10, 10, 0)).toEqual({ cols: 11, rows: 11 })
  })
})

describe("bufferDensity", () => {
  it("is exactly the device density at full scale", () => {
    for (const dpr of [1, 1.25, 1.5]) expect(bufferDensity(dpr, 6, 1)).toBe(dpr)
  })

  it("lands on whole buffer pixels per cell when reduced, so every dot keeps the same shape", () => {
    for (const dpr of [1, 1.25, 1.5]) {
      for (const scale of [0.75, 0.6]) {
        const density = bufferDensity(dpr, 6, scale)
        expect(Number.isInteger(Math.round(density * 6 * 1e6) / 1e6), `${dpr} ${scale}`).toBe(true)
        expect(density).toBeLessThan(dpr)
      }
    }
    expect(bufferDensity(1, 6, 0.75) * 6).toBeCloseTo(5)
    expect(bufferDensity(1, 6, 0.6) * 6).toBeCloseTo(4)
  })

  it("never goes so low that the one-pixel rays of a star fall between two buffer pixels", () => {
    expect(bufferDensity(1, 2, 0.6)).toBeGreaterThanOrEqual(2 / 3)
    expect(bufferDensity(1, 6, 0.3)).toBeGreaterThanOrEqual(2 / 3)
  })
})
