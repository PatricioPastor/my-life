import type { Point } from "../flight/flight"
import type { Space } from "./calm-spot"

/** How near an edge (a share of the side, within limits) the ship starts to take the view along. */
const ZONE = 0.17
const MIN_ZONE = 72
const MAX_ZONE = 170
/** Fastest it moves, right at the edge, in px per second. */
const PAN_SPEED = 460

/** How hard a ship at `at` pulls between two edges: -1 at the first, 1 at the last, 0 anywhere away from both. */
export function edgePull(at: number, from: number, to: number): number {
  const zone = Math.min(Math.max((to - from) * ZONE, MIN_ZONE), MAX_ZONE)
  const [before, after] = [from + zone - at, at - (to - zone)]
  const deep = Math.min(Math.max(before, after) / zone, 1)
  return deep <= 0 ? 0 : deep ** 1.6 * (before > after ? -1 : 1)
}

/** What the pilot asks of one axis: a push (its sign), or a place to go to. */
export interface Ask {
  move: Point | null
  target: Point | null
}

/** How hard the ship takes the view along on one axis: only if it is sent that way, never because it happens to be there. */
export function askedPull(axis: "x" | "y", ship: Point, { move, target }: Ask, from: number, to: number): number {
  const pull = edgePull(ship[axis], from, to)
  if (pull === 0) return 0
  const wanted = target ? edgePull(target[axis], from, to) : (move?.[axis] ?? 0)
  return wanted * pull > 0 ? pull : 0
}

/** The pan of a sky that follows the ship: near an edge it shows what is past it, up to the end of the sky. */
export function edgePan(ship: Point, ask: Ask, pan: Point, reach: Point, { width, height }: Space, dt: number): Point {
  const axis = (value: number, pull: number, limit: number) => {
    if (pull === 0) return value
    return Math.min(Math.max(value - pull * PAN_SPEED * dt, -limit), limit)
  }
  const x = axis(pan.x, askedPull("x", ship, ask, 0, width), reach.x)
  const y = axis(pan.y, askedPull("y", ship, ask, 0, height), reach.y)
  return x === pan.x && y === pan.y ? pan : { x, y }
}
