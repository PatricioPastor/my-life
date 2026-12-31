import type { SkyParams } from "./sky-params"
import type { Offset } from "./world"

/**
 * The gas and the small stars go on without end and never come round with the world, however far the view goes. A shader's
 * numbers would run out: a million px away a place is already a sixteenth of a px off. So the shader counts from an origin near the
 * view, and is told apart, worked out here in full precision, what of the noise there is at that origin. Nothing on the
 * screen changes when the origin does.
 */

/** Whole cells of the grid between two origins: they keep the dither, and the pairs the largest stars take. */
const FRAME_CELLS = 512
/** The noise repeats after this many of its own cells on each of its octaves, which no other thing here does. A power of two: exact. */
export const NOISE_ROUND = 8192
/** The small stars do after this many cells of the grid: whole patches of 40, for all their layers at once. */
export const DUST_ROUND = 15360
/** The river of gas has others beside it, this many short sides of the screen apart: the first view never holds two. */
export const RIVERS_APART = 3.4

/** The film is this many octaves of noise. The planet's own noise goes nowhere. */
export const FAR_VECTORS = 2

/** The origin a pan (CSS px) is counted from, on one axis: a place of the sky, in CSS px. */
export function originFor(pan: number, pixel: number): number {
  const step = FRAME_CELLS * Math.max(pixel, 1)
  return -Math.round(pan / step) * step + 0
}

const folded = (v: number, round: number) => v - round * Math.floor(v / round + 0.5)

export interface Far {
  /** For each octave: the cell of the noise the origin is in, and how far into it. */
  noise: Float32Array
  /** How far along its river, and across it, the origin is; in short sides. */
  river: readonly [number, number]
  /** The origin in cells of the grid. */
  cells: readonly [number, number]
}

/** What the shader needs to know of an origin (CSS px, y up) on a screen whose short side is `side`. */
export function farOf({ x, y }: Offset, side: number, { scale, bandAngle, pixel }: Pick<SkyParams, "scale" | "bandAngle" | "pixel">): Far {
  const noise = new Float32Array(FAR_VECTORS * 4)
  const [u, v] = [x / side, y / side]
  let [px, py] = [u * scale, v * scale]
  for (let i = 0; i < FAR_VECTORS; i++) {
    const [cx, cy] = [Math.floor(px), Math.floor(py)]
    noise.set([folded(cx, NOISE_ROUND), folded(cy, NOISE_ROUND), px - cx, py - cy], i * 4)
    // The turn and the growth of each octave (swell in shaders.ts).
    ;[px, py] = [(0.8 * px + 0.6 * py) * 2.03, (0.8 * py - 0.6 * px) * 2.03]
  }
  const [cs, sn] = [Math.cos(bandAngle), Math.sin(bandAngle)]
  return {
    noise,
    // The river only winds along itself, in waves of 2.3 radians a side.
    river: [folded(u * cs + v * sn, (Math.PI * 2) / 2.3), folded(v * cs - u * sn, RIVERS_APART)],
    cells: [folded(x / pixel, DUST_ROUND), folded(y / pixel, DUST_ROUND)],
  }
}
