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

/** Pushed at least this much of the way toward an edge, the view goes at its full speed. */
const FULL_PUSH = 0.6

/** What the pilot asks of the view: a push (a direction up to length 1), or a place to go to. */
export interface Ask {
  move: Point | null
  target: Point | null
}

/** How hard the ship takes the view along on one axis: only if it is sent that way, never because it happens to be there. */
export function askedPull(axis: "x" | "y", ship: Point, { move, target }: Ask, from: number, to: number): number {
  const pull = edgePull(ship[axis], from, to)
  if (pull === 0) return 0
  if (target) return edgePull(target[axis], from, to) * pull > 0 ? pull : 0
  const push = move?.[axis] ?? 0
  return push * pull > 0 ? pull * Math.min(Math.abs(push) / FULL_PUSH, 1) : 0
}

/** How far (px) the picture goes for a ship led to a place near an edge: it holds there and the sky passes under it. Null: it holds still. */
export function edgePan(ship: Point, target: Point | null, { width, height }: Space, dt: number): Point | null {
  if (!target) return null
  const ask = { move: null, target }
  const [x, y] = [askedPull("x", ship, ask, 0, width), askedPull("y", ship, ask, 0, height)]
  return x === 0 && y === 0 ? null : { x: -x * PAN_SPEED * dt + 0, y: -y * PAN_SPEED * dt + 0 }
}

/** The room a flown ship has in front of it, as a share of the side: where the view starts to go along, and what it keeps. */
const STARTS = 0.44
const KEEPS = 0.32
/** Nearer than that (it was taken there), the view gains on it this fast, per second, once it flies this many px a second. */
const GAINS_PER_S = 1.6
const FLYING = 160
/** Boosted it keeps this much more, and starts as much before. */
const BOOSTED = 0.1
/** A ship a finger flies is kept this far from every side, as a share of it, and brought in from there this fast, per second. */
const INNER = 0.23
const COMES_IN_PER_S = 2.4

type Moving = Point & { vx: number; vy: number }

/**
 * How far (px) the picture goes with a ship flown by hand, which goes along with it: the view follows its flight, so there
 * is always room to see what it is heading for, and more while it boosts (`boost`, 0 to 1). A ship that is still, wherever
 * it is, moves nothing. Null: it holds still.
 */
export function viewAhead({ x, y, vx, vy }: Moving, { width, height }: Space, dt: number, boost = 0): Point | null {
  const [starts, keeps] = [STARTS + BOOSTED * boost, KEEPS + BOOSTED * boost]
  const axis = (at: number, v: number, side: number) => {
    if (v === 0) return 0
    const ahead = v > 0 ? side - at : at
    const share = Math.min(Math.max((starts * side - ahead) / ((starts - keeps) * side), 0), 1)
    const short = Math.max(keeps * side - ahead, 0) * Math.min(Math.abs(v) / FLYING, 1)
    return -(v * share + Math.sign(v) * short * GAINS_PER_S) * dt + 0
  }
  const [dx, dy] = [axis(x, vx, width), axis(y, vy, height)]
  return dx === 0 && dy === 0 ? null : { x: dx, y: dy }
}

/**
 * How far (px) the picture goes to have a ship that a finger flies about the middle of the screen, whichever way it goes:
 * neither it nor the finger ever needs an edge. Only while it flies. Null: it is there.
 */
export function viewInside({ x, y, vx, vy }: Moving, { width, height }: Space, dt: number): Point | null {
  const share = (1 - Math.exp(-COMES_IN_PER_S * dt)) * Math.min(Math.hypot(vx, vy) / FLYING, 1)
  const axis = (at: number, side: number) => (Math.max(INNER * side - at, 0) - Math.max(at - (1 - INNER) * side, 0)) * share
  const [dx, dy] = [axis(x, width), axis(y, height)]
  return dx === 0 && dy === 0 ? null : { x: dx, y: dy }
}
