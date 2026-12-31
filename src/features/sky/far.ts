import { worldSize, type Offset, type Size } from "./world"

/**
 * The sky goes on without end, and a shader's numbers would run out: a million px away a place is already a sixteenth of a
 * px off. So the shader counts from an origin near the view, and is told apart, worked out here in full precision, where in
 * the world and in the grid that origin is. Nothing on the screen changes when the origin does.
 */

/** Whole cells of the grid between two origins: they keep the dither, and the pairs the largest stars take. */
const FRAME_CELLS = 512
/** The small stars, which do not come round with the world, repeat after this many cells of the grid: whole patches of 40. */
export const DUST_ROUND = 15360

/** The origin a pan (CSS px) is counted from, on one axis: a place of the sky, in CSS px. */
export function originFor(pan: number, pixel: number): number {
  const step = FRAME_CELLS * Math.max(pixel, 1)
  return -Math.round(pan / step) * step + 0
}

const folded = (v: number, round: number) => v - round * Math.floor(v / round + 0.5)

/** The origin (CSS px) in cells of the grid. */
export const cellsAt = ({ x, y }: Offset, pixel: number): readonly [number, number] => [folded(x / pixel, DUST_ROUND), folded(y / pixel, DUST_ROUND)]

/** Where in the world the origin is, 0 to 1 on each axis from its lower-left corner: the stream comes round with it. */
export function worldAt({ x, y }: Offset, size: Size): readonly [number, number] {
  const world = worldSize(size)
  const share = (at: number, side: number, round: number) => {
    const v = (at + (round - side) / 2) / round
    return v - Math.floor(v)
  }
  return [share(x, size.width, world.x), share(y, size.height, world.y)]
}
