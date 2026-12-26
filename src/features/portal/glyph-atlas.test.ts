import { describe, expect, it, vi } from "vitest"
import { ATLAS_INKS, PHASES, atlasLayout, drawAtlas, inkBoxes, measureGlyphs, primaryFamily, type GlyphMetrics } from "./glyph-atlas"

const GLYPHS: GlyphMetrics[] = [
  { width: 5, left: 1.5, right: 1.6, ascent: 6, descent: 6 },
  { width: 11.4, left: 4.7, right: 4.3, ascent: 4, descent: 4 },
]

describe("atlasLayout", () => {
  it("gives every glyph one tile per subpixel phase and brightness level, side by side", () => {
    const a = atlasLayout(GLYPHS, 1)
    expect(a.width).toBe(a.tileW * GLYPHS.length)
    expect(a.height).toBe(a.tileH * PHASES * ATLAS_INKS.length)
  })

  it("keeps the ink of the largest glyph, shifted by any phase, clear of the neighbouring tiles", () => {
    for (const dpr of [1, 1.25, 1.5]) {
      const a = atlasLayout(GLYPHS, dpr)
      for (const g of GLYPHS) {
        // Distances from the glyph's pen origin (left end of its advance) to its ink.
        expect(a.originX - (g.left - g.width / 2) * dpr).toBeGreaterThanOrEqual(3)
        expect(a.tileW - a.originX - (g.right + g.width / 2) * dpr - 1).toBeGreaterThanOrEqual(3)
        expect(a.originY - g.ascent * dpr).toBeGreaterThanOrEqual(3)
        expect(a.tileH - a.originY - g.descent * dpr).toBeGreaterThanOrEqual(3)
      }
      // Whole texels, and whole texels two mip levels down, so the bloom's small copy never mixes tiles unevenly.
      expect([a.tileW % 4, a.tileH % 4, a.originX % 1, a.originY % 1]).toEqual([0, 0, 0, 0])
    }
  })
})

describe("inkBoxes", () => {
  it("bounds each glyph's own ink in its tile, on whole texels, with room for antialiasing and every phase", () => {
    for (const dpr of [1, 1.25, 1.5]) {
      const a = atlasLayout(GLYPHS, dpr)
      const boxes = inkBoxes(GLYPHS, a, dpr)
      expect(boxes).toHaveLength(GLYPHS.length * 4)
      GLYPHS.forEach((g, n) => {
        const [x0, y0, x1, y1] = boxes.slice(n * 4, n * 4 + 4)
        expect([x0, y0, x1, y1].every(Number.isInteger)).toBe(true)
        expect(x0).toBeLessThanOrEqual(a.originX + (g.width / 2 - g.left) * dpr - 1)
        expect(x1).toBeGreaterThanOrEqual(a.originX + (g.width / 2 + g.right) * dpr + 1.75)
        expect(y0).toBeLessThanOrEqual(a.originY - g.ascent * dpr - 1)
        expect(y1).toBeGreaterThanOrEqual(a.originY + g.descent * dpr + 1)
        expect([x0 >= 0, y0 >= 0, x1 <= a.tileW, y1 <= a.tileH]).toEqual([true, true, true, true])
      })
      // The narrow bar costs far fewer pixels than the tile the widest glyph needs.
      expect((boxes[2] - boxes[0]) * (boxes[3] - boxes[1])).toBeLessThan(a.tileW * a.tileH * 0.6)
    }
  })
})

describe("drawAtlas", () => {
  it("writes each glyph once per phase and level, in its own tile, on whole device pixels plus the phase", () => {
    const calls: { text: string; x: number; y: number; ink: string }[] = []
    let ink = ""
    let scale = 1
    const ctx = {
      set fillStyle(v: string) {
        ink = v
      },
      setTransform: (a: number) => void (scale = a),
      fillRect: vi.fn(),
      fillText: (text: string, x: number, y: number) => calls.push({ text, x: x * scale, y: y * scale, ink }),
    } as unknown as CanvasRenderingContext2D
    const a = atlasLayout(GLYPHS, 1.5)
    drawAtlas(ctx, ["|", "#"], "13px X", a, 1.5)
    expect(calls).toHaveLength(2 * PHASES * ATLAS_INKS.length)
    const hash = calls.filter((c) => c.text === "#")
    hash.forEach((c, n) => {
      const phase = n % PHASES
      const level = Math.floor(n / PHASES)
      expect(c.x).toBeCloseTo(a.tileW + a.originX + phase / PHASES, 6)
      expect(c.y).toBeCloseTo((level * PHASES + phase) * a.tileH + a.originY, 6)
      expect(c.ink).toBe(`rgb(${ATLAS_INKS[level]}, ${ATLAS_INKS[level]}, ${ATLAS_INKS[level]})`)
    })
  })
})

describe("measureGlyphs", () => {
  it("measures about the pen origin and finds how far the baseline sits below the middle", () => {
    const ctx = {
      textAlign: "",
      textBaseline: "",
      font: "",
      measureText(this: { textBaseline: string }) {
        const middle = this.textBaseline === "middle"
        return {
          width: 10,
          actualBoundingBoxLeft: 4,
          actualBoundingBoxRight: 5,
          actualBoundingBoxAscent: middle ? 4 : 7.5,
          actualBoundingBoxDescent: middle ? 4 : 0.5,
        }
      },
    } as unknown as CanvasRenderingContext2D
    const m = measureGlyphs(ctx, ["#"], "13px X", 13)
    expect(m.baseline).toBeCloseTo(3.5)
    expect(m.glyphs[0]).toEqual({ width: 10, left: 4, right: 5, ascent: 7.5, descent: 0.5 })
  })

  it("falls back to sizes from the font when the browser gives only a width", () => {
    const ctx = { measureText: () => ({ width: 8 }) } as unknown as CanvasRenderingContext2D
    const m = measureGlyphs(ctx, ["#"], "20px X", 20)
    expect(m.glyphs[0].ascent).toBeGreaterThan(10)
    expect(Number.isFinite(m.baseline)).toBe(true)
  })
})

describe("primaryFamily", () => {
  it("is the first family of the list: next/font's metric fallback may never load and must not hide the real one", () => {
    expect(primaryFamily('"Silkscreen", "Silkscreen Fallback"')).toBe('"Silkscreen"')
    expect(primaryFamily("Silkscreen")).toBe("Silkscreen")
  })
})
