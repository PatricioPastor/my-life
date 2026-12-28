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
/** The noise repeats after this many of its own cells on each of its octaves, which no other thing here does. Powers of two: exact. */
export const NOISE_ROUND = 8192
export const DUST_ROUND = 16384
/** The river of gas has others beside it, this many short sides of the screen apart. */
export const RIVERS_APART = 2.7

const OCTAVES = 5
/** The noise is asked for at its own scale, at that of the zones of color, and by the planet, which goes nowhere. */
const SCALES = [1, 0.45, 0]
export const FAR_VECTORS = OCTAVES * SCALES.length

/** The origin a pan (CSS px) is counted from, on one axis: a place of the sky, in CSS px. */
export function originFor(pan: number, pixel: number): number {
  const step = FRAME_CELLS * Math.max(pixel, 1)
  return -Math.round(pan / step) * step + 0
}

const folded = (v: number, round: number) => v - round * Math.floor(v / round + 0.5)

export interface Far {
  /** For each scale and octave: the cell of the noise the origin is in, and how far into it. */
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
  SCALES.forEach((share, s) => {
    let [px, py] = [u * scale * share, v * scale * share]
    for (let i = 0; i < OCTAVES; i++) {
      const [cx, cy] = [Math.floor(px), Math.floor(py)]
      noise.set([folded(cx, NOISE_ROUND), folded(cy, NOISE_ROUND), px - cx, py - cy], (s * OCTAVES + i) * 4)
      // The turn and the growth of each octave (fbm in shaders.ts).
      ;[px, py] = [(0.8 * px + 0.6 * py) * 2.03, (0.8 * py - 0.6 * px) * 2.03]
    }
  })
  const [cs, sn] = [Math.cos(bandAngle), Math.sin(bandAngle)]
  return {
    noise,
    // The river only winds along itself, in waves of 2.3 radians a side.
    river: [folded(u * cs + v * sn, (Math.PI * 2) / 2.3), folded(v * cs - u * sn, RIVERS_APART)],
    cells: [folded(x / pixel, DUST_ROUND * 2), folded(y / pixel, DUST_ROUND * 2)],
  }
}
