import type { Space } from "../aboard/calm-spot"
import type { Point } from "../flight/flight"

/** From the edge of the screen to the middle of the mark, in px. */
const INSET_PX = 28

/** Where the edge of the screen is on the way from the ship to something out of it, and which way that is. Null: it can be seen. */
export function edgeMark({ x, y, radius }: Point & { radius: number }, from: Point, { width, height }: Space): (Point & { angle: number }) | null {
  if (x > -radius && y > -radius && x < width + radius && y < height + radius) return null
  const [dx, dy] = [x - from.x, y - from.y]
  const inside = (at: number, side: number) => Math.min(Math.max(at, INSET_PX), side - INSET_PX)
  const [fromX, fromY] = [inside(from.x, width), inside(from.y, height)]
  const reach = (at: number, by: number, side: number) => (by === 0 ? Infinity : ((by > 0 ? side - INSET_PX : INSET_PX) - at) / by)
  const share = Math.min(reach(fromX, dx, width), reach(fromY, dy, height))
  return { x: fromX + dx * share, y: fromY + dy * share, angle: Math.atan2(dy, dx) }
}
