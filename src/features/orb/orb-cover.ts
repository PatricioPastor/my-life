import { distanceToRect, type Point, type Rect } from "./orb-path"

/**
 * How much of the orb shows, 0 to 1, when the sky it hangs in is moved under the controls that stay on the screen: whole at
 * the distance it keeps from everything on its own (`clearance`), and gone before its window (`lens`, a radius) would
 * reach one. On its resting path it is always 1.
 */
export function orbClear(at: Point, lens: number, clearance: number, controls: readonly Rect[]): number {
  let room = Infinity
  for (const box of controls) room = Math.min(room, distanceToRect(at, box))
  if (room >= clearance) return 1
  return Math.min(Math.max((room - lens) / Math.max(clearance - lens, 1), 0), 1)
}
