import type { Point } from "../flight/flight"
import { BLANK, type GlyphCells } from "../solid/glyph-cells"
import { LIGHT_IDS } from "../solid/glyph-shapes"
import { MATERIAL_ID } from "../solid/mesh"
import type { CellFrame } from "../solid/cell-canvas"
import { EDGE_TONES, toneId } from "../solid/tones"

/**
 * The ship coming apart into its own characters: each one leaves its cell, turns round what the ship is going into and
 * falls in. Where a character is depends only on how far along it is, so the same way back puts the ship together.
 */
export interface LooseCells {
  /** 1 where the hull still has its character. */
  readonly held: Uint8Array
  /** How many are away from their cells. */
  readonly away: number
  /** Some have not got yet to where they are called. */
  readonly busy: boolean
  /** Something near calls them, `amount` (0 to 1) of the way; null lets them go home. */
  pull(to: Point | null, amount: number): void
  /** One step of their way out or home, for a ship whose centre is at `at`. */
  step(dt: number, at: Point): void
  /** All the way: `share` (0 to 1) of going into a point, or of coming out of one. */
  cross(point: Point, way: "in" | "out", share: number): void
  /** The ones that are away. `id` is their cell. */
  each(at: Point, draw: (x: number, y: number, glyph: number, tone: number, id: number) => void): void
  clear(): void
}

/** Leaving one after another takes this share of the whole; each one's own way, the rest. */
const APART = 0.66
const OWN = 1 - APART
/** Only near it, none goes further than this share of its way for each share it is called. */
const LEASH = 0.76
/** Ways per second, out and home, before the ship goes in. */
const LEAVES = 3.4
const RETURNS = 3.2
/** How far round it goes on its way, and how wide it swings out, in px. */
const SPIN = 4.4
const SWING = 34
/** Behind each one, where it was: how far back along its way, and how it looks there: only ink, as an outline. */
const ECHOES = [
  { back: 0.1, glyph: LIGHT_IDS[0], tone: EDGE_TONES + toneId(MATERIAL_ID.trim, 2) },
  { back: 0.05, glyph: LIGHT_IDS[1], tone: EDGE_TONES + toneId(MATERIAL_ID.trim, 4) },
] as const
/** From this far away it goes nearly straight: turning round it would cross the whole screen. */
const FAR = 110
/** Past this it is in. */
const GONE = 0.985

/** Always the same for a cell, so it takes the same way each time. */
function hashOf(i: number): number {
  let h = Math.imul(i + 1, 374761393)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function createLooseCells(cells: GlyphCells, { cols, cellW, cellH, width, height }: CellFrame): LooseCells {
  const count = cells.glyphs.length
  const held = new Uint8Array(count).fill(1)
  const progress = new Float32Array(count)
  /** How far along each one already was when the ship went in; null while it is not going in. */
  let began: Float32Array | null = null
  /** What each one looked like when it left. */
  const glyphs = new Uint8Array(count)
  const tones = new Uint8Array(count)
  const chance = Float32Array.from({ length: count }, (_, i) => hashOf(i))
  const homeX = Float32Array.from({ length: count }, (_, i) => ((i % cols) + 0.5) * cellW - width / 2)
  const homeY = Float32Array.from({ length: count }, (_, i) => (Math.floor(i / cols) + 0.5) * cellH - height / 2)
  const reach = Math.hypot(width, height) / 3
  const pole = { x: 0, y: 0 }
  let amount = 0
  let away = 0
  let busy = false
  let sense = 1

  function put(i: number, share: number) {
    if (share > 0 && held[i]) {
      if (cells.glyphs[i] === BLANK) return
      held[i] = 0
      away++
      glyphs[i] = cells.glyphs[i]
      tones[i] = cells.tones[i]
    } else if (share <= 0 && !held[i]) {
      held[i] = 1
      away--
    }
    progress[i] = Math.max(share, 0)
  }

  /** How far along each one belongs when `part` of the ship is called from (dx, dy): the ones on that side leave first. */
  function wanted(i: number, part: number, ux: number, uy: number, beside: number) {
    const facing = (homeX[i] * ux + homeY[i] * uy) / reach
    // Right on it there is no such side: the outline leaves first.
    const outer = (Math.hypot(homeX[i], homeY[i]) / reach) * 2 - 1
    const first = Math.min(Math.max((1 - (facing * beside + outer * (1 - beside))) / 2, 0), 1)
    // Two sides of it leave ahead of the other two: on their way round, those are the arms of a spiral.
    const [x, y] = [homeX[i], homeY[i]]
    const arm = (y * y) / Math.max(x * x + y * y, 1)
    const turn = chance[i] * 0.2 + first * 0.45 + arm * 0.35
    return Math.min(Math.max((part - turn * APART) / OWN, 0), 1)
  }

  return {
    held,
    get away() {
      return away
    },
    get busy() {
      return busy
    },
    pull(to, next) {
      if (to) {
        pole.x = to.x
        pole.y = to.y
      }
      sense = 1
      began = null
      const goal = to ? Math.min(Math.max(next, 0), 1) : 0
      if (goal !== amount) busy = true
      amount = goal
    },
    step(dt, at) {
      if (!busy) return
      busy = false
      const [dx, dy] = [pole.x - at.x, pole.y - at.y]
      const distance = Math.hypot(dx, dy) || 1
      const beside = Math.min(distance / 60, 1)
      const leash = Math.min(amount * LEASH, 1)
      for (let i = 0; i < count; i++) {
        if (held[i] && cells.glyphs[i] === BLANK) continue
        const goal = Math.min(wanted(i, amount, dx / distance, dy / distance, beside), leash)
        const from = progress[i]
        if (goal === from) continue
        const share = goal > from ? Math.min(from + LEAVES * dt * (0.6 + 0.8 * chance[i]), goal) : Math.max(from - RETURNS * dt, goal)
        if (share !== goal) busy = true
        put(i, share)
      }
    },
    cross(point, way, share) {
      pole.x = point.x
      pole.y = point.y
      sense = way === "in" ? 1 : -1
      busy = false
      amount = 0
      const part = way === "in" ? share : 1 - share
      // Whoever left before goes on from there: nobody turns back to leave with the rest, or waits for them.
      began = way === "in" ? (began ?? progress.slice()) : null
      for (let i = 0; i < count; i++) {
        const goal = wanted(i, part, 0, 0, 0)
        put(i, began ? began[i] + (1 - began[i]) * goal : goal)
      }
    },
    each(at, draw) {
      if (away === 0) return
      for (let i = 0; i < count; i++) {
        if (held[i]) continue
        const p = progress[i]
        if (p >= GONE) continue
        const [x0, y0] = [at.x + homeX[i] - pole.x, at.y + homeY[i] - pole.y]
        const far = Math.hypot(x0, y0)
        const from = Math.atan2(y0, x0)
        const spin = sense * SPIN * (0.94 + 0.12 * chance[i]) * Math.min(FAR / Math.max(far, 1), 1)
        const swing = SWING * (0.6 + 0.4 * chance[i])
        const place = (p: number, glyph: number, tone: number) => {
          const radius = far * (1 - p ** 1.6) + swing * Math.sin(Math.PI * p) * (1 - p)
          const angle = from + spin * p ** 1.4
          draw(pole.x + Math.cos(angle) * radius, pole.y + Math.sin(angle) * radius, glyph, tone, i)
        }
        for (const { back, glyph, tone } of ECHOES) if (p > back * 1.5) place(p - back, glyph, tone)
        place(p, glyphs[i], tones[i])
      }
    },
    clear() {
      held.fill(1)
      progress.fill(0)
      away = 0
      amount = 0
      began = null
      busy = false
    },
  }
}
