import { describe, expect, it } from "vitest"
import type { TunnelBuildFrame } from "./create-tunnel-renderer"
import { gridFor } from "./glyphs"
import { PORTAL_PALETTE } from "./portal-palette"
import { CHARS, FIELDS, createTunnelFrames, type TunnelFramesOptions } from "./tunnel-frames"

const frameOf = (over: Partial<TunnelBuildFrame>): TunnelBuildFrame => ({
  particles: [], core: 0, coreSize: 0.05, reveal: 0, tunnel: 0, waves: [], rush: 0, ...over,
})

const W = 400
const H = 300

function frames(over: Partial<TunnelFramesOptions> = {}) {
  const f = createTunnelFrames({ palette: PORTAL_PALETTE, seed: 7, still: false, ...over })
  f.resize(W, H, gridFor(W, H))
  return f
}

const rows = (f: { cells: Uint16Array; count: number }) =>
  Array.from({ length: f.count }, (_, n) => Array.from(f.cells.subarray(n * FIELDS, n * FIELDS + FIELDS)))

describe("createTunnelFrames instances", () => {
  it("writes column, row, glyph and color key of each particle, and nothing else, before the tunnel is revealed", () => {
    const particles = [
      { x: -0.4, y: 0, b: 0.5, c: 0 },
      { x: 0.4, y: 0.2, b: 0.9, c: 5 },
      { x: 0.1, y: 0.1, b: 0.05, c: 1 },
      { x: 9, y: 0, b: 1, c: 1 },
    ]
    const sim = frames({ build: () => frameOf({ particles }) })
    const f = sim.step(0, "idle", 0.5, 0.5)
    const { cw, ch } = gridFor(W, H)
    // Too dim to see and off the screen: both left out. Color 5 wraps to ring 1.
    expect(rows(f)).toEqual([
      [Math.floor((W / 2 - 0.4 * H) / cw), Math.floor(H / 2 / ch), Math.round(0.5 * 9), sim.colors.key(0, 0, 0, 0)],
      [Math.floor((W / 2 + 0.4 * H) / cw), Math.floor((H / 2 + 0.2 * H) / ch), Math.round(0.9 * 9), sim.colors.key(1, 1, 0, 0)],
    ])
  })

  it("puts one glyph in a cell: the densest of the particles that share it", () => {
    const particles = [0.3, 0.9, 0.5].map((b) => ({ x: 0.2, y: 0.2, b, c: 0 }))
    const f = frames({ build: () => frameOf({ particles }) }).step(0, "idle", 0.5, 0.5)
    expect(rows(f).map((r) => r[2])).toEqual([Math.round(0.9 * 9)])
  })

  it("fills a living tunnel with cells of the grid, each once, drawable glyphs and known colors", () => {
    const sim = frames()
    let f = sim.step(0, "idle", 0.5, 0.5)
    for (let i = 0; i < 30; i++) f = sim.step(1 / 60, "idle", 0.5, 0.5)
    const { cw, ch } = gridFor(W, H)
    const all = rows(f)
    expect(all.length).toBeGreaterThan(100)
    expect(new Set(all.map(([i, j]) => `${i},${j}`)).size).toBe(all.length)
    for (const [i, j, glyph, key] of all) {
      expect(i).toBeLessThan(Math.ceil(W / cw))
      expect(j).toBeLessThan(Math.ceil(H / ch))
      expect(glyph).toBeGreaterThan(0)
      expect(glyph).toBeLessThan(CHARS.length)
      expect(sim.colors.colorOf(key)).toMatch(/^#[0-9A-F]{6}$/i)
    }
  })

  it("reuses one buffer and one frame between steps, and is the same for the same seed and clock", () => {
    const a = frames()
    const b = frames()
    const first = a.step(1 / 60, "idle", 0.3, 0.6)
    const buffer = first.cells
    const second = a.step(1 / 60, "idle", 0.3, 0.6)
    expect(second).toBe(first)
    expect(second.cells).toBe(buffer)
    b.step(1 / 60, "idle", 0.3, 0.6)
    expect(rows(b.step(1 / 60, "idle", 0.3, 0.6))).toEqual(rows(second))
  })

  it("holds any number of particles", () => {
    const particles = Array.from({ length: 5000 }, (_, n) => ({ x: ((n % 90) - 45) / 90, y: (Math.floor(n / 90) - 28) / 60, b: 1, c: n }))
    const f = frames({ build: () => frameOf({ particles }) }).step(0, "idle", 0.5, 0.5)
    expect(f.count).toBeGreaterThan(500)
    expect(f.cells.length).toBeGreaterThanOrEqual(f.count * FIELDS)
  })
})

describe("createTunnelFrames light", () => {
  it("raises the bloom with the build's core and hands the glow over as the tunnel grows", () => {
    const dark = frames({ build: () => frameOf({}) }).step(0, "idle", 0.5, 0.5)
    expect(dark.bloom).toBeCloseTo(0.35)
    expect(dark.strength).toBeCloseTo(0.08)
    const lit = frames({ build: () => frameOf({ core: 1 }) }).step(0, "idle", 0.5, 0.5)
    expect(lit.bloom).toBeCloseTo(0.85)
    expect(lit.strength).toBeCloseTo(0.9)
    expect(lit.glow.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)).toBe(true)
  })

  it("finishes a build four times faster when leaving, and then lives", () => {
    const dts: number[] = []
    const sim = frames({
      build: (dt) => {
        dts.push(dt)
        return dts.length < 3 ? frameOf({}) : null
      },
    })
    sim.step(0.1, "idle", 0.5, 0.5)
    sim.step(0.1, "granted", 0.5, 0.5)
    sim.step(0.1, "granted", 0.5, 0.5)
    sim.step(0.1, "granted", 0.5, 0.5)
    expect(dts[0]).toBeCloseTo(0.1)
    expect(dts[1]).toBeCloseTo(0.4)
    expect(dts).toHaveLength(3)
  })
})
