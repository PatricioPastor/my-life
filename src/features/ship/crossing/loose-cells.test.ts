import { describe, expect, it } from "vitest"
import { STEP_S } from "../flight/flight"
import { BLANK, createCells } from "../solid/glyph-cells"
import { createLooseCells } from "./loose-cells"

const FRAME = { cols: 20, rows: 16, cellW: 5, cellH: 6, width: 100, height: 96 }
const HERE = { x: 300, y: 200 }

function ship() {
  const cells = createCells(FRAME.cols, FRAME.rows)
  let count = 0
  for (let row = 4; row < 12; row++) {
    for (let col = 5; col < 15; col++) {
      const i = row * FRAME.cols + col
      cells.glyphs[i] = (row + col) % 7
      cells.tones[i] = col % 3
      count++
    }
  }
  const loose = createLooseCells(cells, FRAME)
  const run = (seconds: number, at = HERE) => {
    for (let t = 0; t < seconds; t += STEP_S) loose.step(STEP_S, at)
  }
  const out = () => {
    // The last one drawn for a cell is its character; before it come its echoes.
    const list = new Map<number, { x: number; y: number; glyph: number; tone: number }>()
    loose.each(HERE, (x, y, glyph, tone, id) => list.set(id, { x, y, glyph, tone }))
    return [...list.values()]
  }
  /** Cells the hull still draws. */
  const held = () => [...cells.glyphs].filter((g, i) => g !== BLANK && loose.held[i]).length
  return { cells, loose, count, run, out, held }
}
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

describe("the ship coming apart", () => {
  it("is whole until something calls it, and costs nothing", () => {
    const { loose, held, count, out } = ship()
    expect(loose.away).toBe(0)
    expect(loose.busy).toBe(false)
    expect(held()).toBe(count)
    expect(out()).toEqual([])
  })

  it("loosens its own characters toward what it is near, those on that side first, more the more it is asked", () => {
    const { loose, run, out, held, count } = ship()
    loose.pull({ x: 400, y: 200 }, 0.2)
    run(1)
    const few = out()
    expect(few.length).toBeGreaterThan(2)
    expect(held()).toBe(count - few.length)
    loose.pull({ x: 400, y: 200 }, 0.4)
    run(1)
    const more = out()
    expect(more.length).toBeGreaterThan(few.length * 2)
    expect(more.length).toBeLessThan(count * 0.8)
    // Off their cells, round it, and none has gone in.
    expect(mean(more.map((p) => Math.hypot(p.x - 400, p.y - 200)))).toBeLessThan(115)
    expect(Math.min(...more.map((p) => Math.hypot(p.x - 400, p.y - 200)))).toBeGreaterThan(8)
    // They are the ship's: only characters and tones it has.
    expect(more.every((p) => p.glyph < 7 && p.tone < 3)).toBe(true)
    expect(loose.busy).toBe(false)
  })

  it("puts itself together again if it leaves", () => {
    const { loose, run, held, count } = ship()
    loose.pull({ x: 400, y: 200 }, 0.4)
    run(0.6)
    loose.pull(null, 0)
    expect(loose.busy).toBe(true)
    run(1)
    expect(held()).toBe(count)
    expect(loose.away).toBe(0)
    expect(loose.busy).toBe(false)
  })

  it("never jumps: every character goes a little way in a step", () => {
    const { loose, out } = ship()
    loose.pull({ x: 380, y: 230 }, 0.4)
    let last = new Map<number, { x: number; y: number }>()
    let most = 0
    for (let i = 0; i < 60; i++) {
      loose.step(STEP_S, HERE)
      const now = new Map<number, { x: number; y: number }>()
      loose.each(HERE, (x, y, _glyph, _tone, id) => now.set(id, { x, y }))
      for (const [id, p] of now) {
        const was = last.get(id)
        if (was) most = Math.max(most, Math.hypot(p.x - was.x, p.y - was.y))
      }
      last = now
    }
    expect(out().length).toBeGreaterThan(10)
    expect(most).toBeLessThan(16)
  })

  it("goes in whole, turning round what it goes into, and comes out of another the same way back", () => {
    const { loose, held, count, out } = ship()
    loose.cross({ x: 330, y: 210 }, "in", 0.4)
    expect(held()).toBeGreaterThan(0)
    let widest = 0
    let turned = 0
    const first = new Map<number, number>()
    for (let i = 0; i <= 20; i++) {
      loose.cross({ x: 330, y: 210 }, "in", i / 20)
      loose.each(HERE, (x, y, _g, _t, id) => {
        const angle = Math.atan2(y - 210, x - 330)
        if (!first.has(id)) first.set(id, angle)
        turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(angle - first.get(id)!), Math.cos(angle - first.get(id)!))))
      })
      widest = Math.max(widest, out().length)
    }
    expect(widest).toBeGreaterThan(count * 0.7)
    expect(turned).toBeGreaterThan(1.2)
    expect(held()).toBe(0)
    expect(out()).toEqual([])
    loose.cross({ x: 300, y: 200 }, "out", 0)
    expect(held()).toBe(0)
    loose.cross({ x: 300, y: 200 }, "out", 0.5)
    expect(out().length).toBeGreaterThan(count * 0.4)
    loose.cross({ x: 300, y: 200 }, "out", 1)
    expect(held()).toBe(count)
    expect(loose.away).toBe(0)
  })

  it("goes on from where it already was when it is taken in", () => {
    const { loose, run, held } = ship()
    loose.pull({ x: 330, y: 200 }, 0.4)
    run(1)
    const before = held()
    loose.cross({ x: 330, y: 200 }, "in", 0)
    expect(held()).toBeLessThanOrEqual(before)
  })
})
