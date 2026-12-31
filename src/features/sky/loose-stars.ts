import { DUST_ROUND } from "./far"
import type { Offset } from "./world"

/**
 * The small stars of the sky are not a list: the shader finds out for each pixel whether there is one (shaders.ts, the
 * three layers of `main`). This finds the same ones, for something that flies by to know which it shakes.
 */
export interface LooseField {
  /** Side of a cell, in CSS px, and the params of the stars. */
  pixel: number
  stars: number
  starDrift: number
  /** The clock of the shader. */
  time: number
  /** How far a layer leans, by its depth. */
  shift: (depth: number) => readonly [number, number]
}

const LAYERS = [
  { depth: 0.3, cells: 1, share: 0.009 },
  { depth: 0.7, cells: 1, share: 0.014 },
  { depth: 1.1, cells: 2, share: 0.006 },
] as const
/** They come in patches, some full and some all but empty, this many small cells wide. */
const PATCH = 40

const f = Math.fround
/** Its cell, this many of the grid's wide, as the shader counts it wherever its origin is (`dustCell`). */
const cellOf = (at: number, wide: number) => at - (DUST_ROUND / wide) * Math.floor((at * wide) / DUST_ROUND + 0.5)
const fract = (v: number) => f(v - Math.floor(v))
/** `hash12` of the shader, in the same 32 bits. */
function hash12(x: number, y: number): number {
  let a = fract(f(f(x) * f(0.1031)))
  let b = fract(f(f(y) * f(0.1031)))
  let c = a
  const d = f(f(f(a * f(b + f(33.33))) + f(b * f(c + f(33.33)))) + f(c * f(a + f(33.33))))
  a = f(a + d)
  b = f(b + d)
  c = f(c + d)
  return fract(f(f(a + b) * c))
}

/** Every small star within `reach` px of the straight way between two places of the sky (CSS px, y up). */
export function looseStarsBeside(from: Offset, to: Offset, reach: number, { pixel, stars, starDrift, time, shift }: LooseField): Offset[] {
  const found: Offset[] = []
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length2 = Math.max(dx * dx + dy * dy, 1)
  LAYERS.forEach(({ depth, cells, share }, layer) => {
    const side = pixel * cells
    const lean = shift(depth)
    const [ox, oy] = [lean[0], lean[1] + Math.floor(time * starDrift * depth)]
    const first = (at: number) => Math.floor((at - reach) / side)
    const last = (at: number) => Math.floor((at + reach) / side)
    const [left, right] = [first(Math.min(from.x, to.x) + ox), last(Math.max(from.x, to.x) + ox)]
    for (let row = first(Math.min(from.y, to.y) + oy); row <= last(Math.max(from.y, to.y) + oy); row++) {
      const y = (row + 0.5) * side - oy
      for (let col = left; col <= right; col++) {
        const x = (col + 0.5) * side - ox
        const along = Math.min(Math.max(((x - from.x) * dx + (y - from.y) * dy) / length2, 0), 1)
        const [ax, ay] = [x - from.x - dx * along, y - from.y - dy * along]
        if (ax * ax + ay * ay > reach * reach) continue
        const [cx, cy] = [cellOf(col, cells), cellOf(row, cells)]
        const full = hash12(Math.floor((cx * cells) / PATCH) + 191, Math.floor((cy * cells) / PATCH) + 191)
        const chance = stars * share * Math.min(1.5 * full * full, 1)
        if (hash12(f(cx + f(layer * f(71.3))), f(cy + f(layer * f(71.3)))) > 1 - chance) found.push({ x, y })
      }
    }
  })
  return found
}
