import type { Offset, Size } from "./world"

/** The outer strip of the screen that moves the sky: this share of each side, and never more than so many px. */
const STRIP = 0.07
const STRIP_MAX_PX = 96
/** How long a mouse stays there before the sky starts: a hand on its way out of the window takes less. */
export const EDGE_STAY_MS = 200
/** The sky's speed right at the edge: this many of the longer side a second, within a comfortable range of px. */
const SPEED = 0.36
const [LEAST_SPEED, MOST_SPEED] = [320, 620]
/** Its share where the strip begins, and how fast it grows from there. */
const SLOWEST = 0.16
const GROWS = 1.5

/** How far into the strip of an axis a point is: -1 right at its start, 1 at its end, 0 anywhere between the two strips. */
function depth(at: number, side: number): number {
  const strip = Math.min(side * STRIP, STRIP_MAX_PX)
  if (at < 0 || at > side || strip <= 0) return 0
  if (at < strip) return -(strip - at) / strip
  if (at > side - strip) return (at - side + strip) / strip
  return 0
}

/**
 * The speed (CSS px per second) a mouse near the edge gives the picture: against the way it points, faster the nearer it
 * is, both ways at once in a corner and no faster there. Null inside.
 */
export function edgePush(at: Offset, size: Size): Offset | null {
  const [x, y] = [depth(at.x, size.width), depth(at.y, size.height)]
  if (x === 0 && y === 0) return null
  const top = Math.min(Math.max(Math.max(size.width, size.height) * SPEED, LEAST_SPEED), MOST_SPEED)
  const speed = (d: number) => (d === 0 ? 0 : -Math.sign(d) * top * (SLOWEST + (1 - SLOWEST) * Math.abs(d) ** GROWS))
  const [vx, vy] = [speed(x), speed(y)]
  const over = Math.max(Math.hypot(vx, vy) / top, 1)
  return { x: vx / over + 0, y: vy / over + 0 }
}
