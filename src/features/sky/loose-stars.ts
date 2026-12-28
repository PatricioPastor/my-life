import type { Offset } from "./world"

/**
 * The small stars of the sky are not a list: the shader finds out for each pixel whether there is one (shaders.ts, the
 * three layers of `main`). This finds the same ones, for something that flies by to know which it shakes.
 */
export interface LooseField {
  /** Side of a cell, in CSS px, and the params of the stars. */
  pixel: number
  stars: number
  /** Whether it comes in patches, as it does over a texture of the gas. */
  patches?: boolean
  starDrift: number
  /** The clock of the shader. */
  time: number
  /** How far a layer leans, by its depth. */
  shift: (depth: number) => readonly [number, number]
}

const LAYERS = [
  { depth: 0.3, cells: 1, share: 0.009 },
  { depth: 0.7, cells: 1, share: 0.014 },
  { depth: 1.1, cells: 2, share: 0.01 },
] as const
/** In patches the near ones are fewer, and a patch is this many small cells wide. */
const NEAR_SHARE = 0.006
const PATCH = 40

const f = Math.fround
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
export function looseStarsBeside(from: Offset, to: Offset, reach: number, { pixel, stars, patches = false, starDrift, time, shift }: LooseField): Offset[] {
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
        const full = patches ? hash12(Math.floor((col * cells) / PATCH) + 191, Math.floor((row * cells) / PATCH) + 191) : 1
        const chance = stars * (patches && cells === 2 ? NEAR_SHARE : share) * (patches ? Math.min(1.5 * full * full, 1) : 1)
        if (hash12(f(col + f(layer * f(71.3))), f(row + f(layer * f(71.3)))) > 1 - chance) found.push({ x, y })
      }
    }
  })
  return found
}
