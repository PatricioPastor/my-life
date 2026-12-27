import { describe, expect, it } from "vitest"
import { PORTAL_PALETTE } from "./portal-palette"
import { dimTint, mixHex, nextRingIndex, revealMask, ringDepth } from "./tunnel-math"

describe("mixHex", () => {
  it("returns the background at 0 and the foreground at 1", () => {
    expect(mixHex("#FBFEF9", "#191923", 0)).toBe("#191923")
    expect(mixHex("#FBFEF9", "#191923", 1)).toBe("#FBFEF9")
  })

  it("lays the foreground over the background by its share", () => {
    expect(mixHex("#FFFFFF", "#000000", 0.35)).toBe("#595959")
  })
})

describe("dimTint", () => {
  it("is the ring color at 35% over the given background", () => {
    // Per channel, rounded: 0.35*F3 + 0.65*19 = 65, 0.35*B6 + 0.65*19 = 50, 0.35*1F + 0.65*23 = 22.
    expect(dimTint("#F3B61F", "#191923")).toBe("#655022")
    expect(dimTint("#191923", "#191923")).toBe("#191923")
  })

  it("defaults to the portal background", () => {
    expect(dimTint("#FFC15E")).toBe(mixHex("#FFC15E", PORTAL_PALETTE.deep, 0.35))
  })
})

describe("ringDepth", () => {
  it("grows toward the vanishing point and advances with the phase", () => {
    expect(ringDepth(0.1, 0)).toBeGreaterThan(ringDepth(0.5, 0))
    expect(ringDepth(0.5, 2)).toBeCloseTo(ringDepth(0.5, 0) + 2, 10)
  })
})

describe("revealMask", () => {
  it("shows the tunnel inside the revealed radius and hides it outside, with a soft edge", () => {
    expect(revealMask(0.1, 0.5)).toBe(1)
    expect(revealMask(0.9, 0.5)).toBe(0)
    const edge = revealMask(0.5, 0.5)
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(1)
  })

  it("hides everything at a zero reveal and fades monotonically outward", () => {
    expect(revealMask(0.001, 0)).toBe(0)
    let prev = 1
    for (let r = 0; r < 1; r += 0.01) {
      const m = revealMask(r, 0.5)
      expect(m).toBeLessThanOrEqual(prev)
      prev = m
    }
  })
})

describe("nextRingIndex", () => {
  it("is the ring just past the innermost radius at the current phase", () => {
    expect(nextRingIndex(0, 0.5)).toBe(1)
    expect(nextRingIndex(0.5, 0.5)).toBe(2)
  })

  it("only ever steps up by one as the phase advances", () => {
    let prev = nextRingIndex(0)
    for (let phase = 0.01; phase < 20; phase += 0.01) {
      const idx = nextRingIndex(phase)
      expect(idx - prev).toBeGreaterThanOrEqual(0)
      expect(idx - prev).toBeLessThanOrEqual(1)
      prev = idx
    }
  })
})
