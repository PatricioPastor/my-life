import type { Box } from "../aboard/calm-spot"
import type { Bay } from "../create-ship"

/** A ship seen from any side, over its length, with room for what goes round it. */
const ACROSS = 1.36
const DOWN = 1.3
/** More than this is only larger; less is the ship as it flies. */
const MOST = 344
const LEAST = 84

/** The ship as large as the room the cabin leaves for it, in the middle of it. */
export function bayIn({ left, top, right, bottom }: Box): Bay {
  const size = Math.min((right - left) / ACROSS, (bottom - top) / DOWN)
  return { x: (left + right) / 2, y: (top + bottom) / 2, size: Math.round(Math.min(Math.max(size, LEAST), MOST) / 4) * 4 }
}
