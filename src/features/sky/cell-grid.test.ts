import { describe, expect, it } from "vitest"
import { bufferDensity, cellGrid, firstCell, panStep, snapPan } from "./cell-grid"

describe("cellGrid", () => {
  it("has one texel per cell plus the spare ones a pixel at the edge is blended with", () => {
    expect(cellGrid(1920, 1080, 6)).toEqual({ cols: 324, rows: 184 })
    expect(cellGrid(390, 844, 6)).toEqual({ cols: 69, rows: 145 })
  })

  it("follows the pixel param, and never divides by less than 1", () => {
    expect(cellGrid(600, 300, 3)).toEqual({ cols: 204, rows: 104 })
    expect(cellGrid(10, 10, 0)).toEqual({ cols: 14, rows: 14 })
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

describe("a panned grid", () => {
  it("moves by whole buffer pixels, so no dot changes shape on the way", () => {
    for (const density of [2 / 3, 5 / 6, 1, 1.25, 1.5]) {
      for (const pan of [-251.7, -3.2, 0, 0.4, 99.99]) {
        const snapped = snapPan(pan, panStep(density, density))
        expect(Number.isInteger(Math.round(snapped * density * 1e6) / 1e6)).toBe(true)
        expect(Math.abs(snapped - pan)).toBeLessThanOrEqual(0.5 / density + 1e-9)
      }
    }
    expect(snapPan(0, 1 / 1.5)).toBe(0)
  })

  it("steps where the buffer's pixels and the screen's meet, when that is near, so scaling up never reshapes a dot either", () => {
    // A buffer capped at 1.5 on a screen of 2; the lowest quality on a screen of 1.
    expect(panStep(1.5, 2)).toBeCloseTo(2)
    expect(panStep(2 / 3, 1)).toBeCloseTo(3)
    expect(panStep(960 / 1441, 1)).toBeCloseTo(3, 1)
    // Already meeting at every buffer pixel.
    expect(panStep(1, 1)).toBe(1)
    expect(panStep(1.5, 3)).toBeCloseTo(2 / 3)
    // They only meet every whole cell: too coarse a step to follow a hand.
    expect(panStep(5 / 6, 1)).toBeCloseTo(1.2)
  })

  it("always has the texels around every pixel of the screen, starts on an even one, and needs no texel more than at rest", () => {
    for (const side of [360, 390, 844, 900, 1024, 1441]) {
      for (const density of [2 / 3, 5 / 6, 1, 1.25, 1.5]) {
        const { cols } = cellGrid(side, side, 6)
        const pixels = Math.floor(side * density + 1e-6)
        const real = pixels / side
        for (let pan = -300; pan <= 300; pan += 7.3) {
          const moved = snapPan(pan, panStep(real, 1))
          const from = firstCell(moved, 6, real)
          const cellAt = (pixel: number) => Math.floor(((pixel + 0.5) / real - moved) / 6)
          expect(Math.abs(from % 2)).toBe(0)
          expect(cellAt(0) - 1 - from).toBeGreaterThanOrEqual(0)
          expect(cellAt(pixels - 1) + 1 - from).toBeLessThan(cols)
        }
      }
    }
    expect(firstCell(0, 6, 1)).toBe(-2)
  })
})
