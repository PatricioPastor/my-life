import type { Point } from "../flight/flight"
import type { Space } from "./calm-spot"

export interface RingRows<T> {
  /** Right under the ship: the first thing to do. */
  main: T
  /** On both sides of it, two to a line. */
  rows: [T, T][]
  /** Under the main one. */
  foot: T | null
}

/** Actions in pairs that share a line, so every ring is even on both sides; an odd one goes under the main one. */
export function arrange<T>([main, ...rest]: readonly T[]): RingRows<T> {
  const rows: [T, T][] = []
  for (let i = 0; i + 1 < rest.length; i += 2) rows.push([rest[i], rest[i + 1]])
  return { main, rows, foot: rest.length % 2 ? rest[rest.length - 1] : null }
}

/** Lines of the ring, in px: who is here, the ship with an action's line on each side, and one line per action below. */
export const NAME_LINE = 32
export const ACTION_LINE = 44
const SHIP_ROOM = { narrow: 104, wide: 128 }
const WIDTH = { narrow: 344, wide: 440 }
const NARROW_PX = 700
/** Between the ring's box and the edge of the screen, for its words to be on the site's margin: 24 px, 48 on a wide one. */
const MARGIN = { narrow: 8, wide: 31 }

export interface RingSize {
  width: number
  height: number
  /** From the top of the ring to the ship's centre. */
  centre: number
  /** The ship's own room, across and down. */
  ship: { width: number; height: number }
  margin: number
}

export function ringSize(viewWidth: number, { rows, foot }: RingRows<unknown>): RingSize {
  const kind = viewWidth < NARROW_PX ? "narrow" : "wide"
  const height = Math.max(SHIP_ROOM[kind], rows.length * ACTION_LINE)
  const width = Math.min(WIDTH[kind], viewWidth - 2 * MARGIN[kind])
  return {
    width,
    height: NAME_LINE + height + ACTION_LINE * (foot === null ? 1 : 2),
    centre: NAME_LINE + height / 2,
    ship: { width: kind === "narrow" ? Math.min(Math.max(viewWidth - 276, 84), 96) : 128, height },
    margin: MARGIN[kind],
  }
}

/** Where the ship has to be for the whole ring to fit on the screen: where it is, if it does. */
export function ringPlace(ship: Point, ring: RingSize, view: Space): Point {
  const fit = (at: number, before: number, after: number, side: number) =>
    Math.max(Math.min(at, side - after - ring.margin), Math.min(before + ring.margin, side - after))
  return {
    x: fit(ship.x, ring.width / 2, ring.width / 2, view.width),
    y: fit(ship.y, ring.centre, ring.height - ring.centre, view.height),
  }
}
