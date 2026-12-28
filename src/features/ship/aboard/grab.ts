import type { Point } from "../flight/flight"

/** A ship seen from any side stays inside this share of its length; and the comfortable margin round it, in px. */
const SILHOUETTE = 1.12
const MARGIN_PX = 8
/** The least a finger asks for, with air. */
const LEAST_PX = 56

/** What is pressed of a ship this long: the diameter of a circle round all of it. */
export const hitSize = (size: number) => Math.max(Math.round(size * SILHOUETTE + MARGIN_PX * 2), LEAST_PX)

/** From this far past what is pressed the ship knows that a pointer is coming, and it is not gone until it is this much farther. */
const NOTICES_PX = 110
const LOSES_PX = 45
/** From farther still, if it comes fast and straight at it (px, px per second, and the cosine of how far off it points). */
const EXPECTS_PX = 260
const FAST = 220
const STRAIGHT = 0.92
/** Something is under the ship and it is getting out of the way: only a pointer that is on it stops it. */
const LEAVING_PX = 4
/** A pointer left beside it this long (ms) is not coming. */
const COMING_MS = 4000

export interface Hand extends Point {
  /** When it last moved, in ms, and how fast it goes, in px per second. */
  at: number
  vx: number
  vy: number
}

/** The hand once it has moved to a point: its speed is told over the last few moves, not by one. */
export function movedHand(hand: Hand | null, { x, y }: Point, at: number): Hand {
  const dt = hand ? (at - hand.at) / 1000 : 0
  if (!hand || dt > 0.2) return { x, y, at, vx: 0, vy: 0 }
  if (dt <= 0) return { ...hand, x, y }
  const k = 1 - Math.exp(-dt / 0.04)
  return { x, y, at, vx: hand.vx + ((x - hand.x) / dt - hand.vx) * k, vy: hand.vy + ((y - hand.y) / dt - hand.vy) * k }
}

/** Whether the ship should wait for this pointer. */
export function isComing(hand: Hand | null, ship: Point, hit: number, now: number, { waiting, leaving }: { waiting: boolean; leaving: boolean }): boolean {
  if (!hand) return false
  const [dx, dy] = [ship.x - hand.x, ship.y - hand.y]
  const distance = Math.hypot(dx, dy)
  const off = distance - hit / 2
  if (off <= LEAVING_PX) return true
  if (leaving || now - hand.at > COMING_MS) return false
  if (off <= NOTICES_PX + (waiting ? LOSES_PX : 0)) return true
  const speed = Math.hypot(hand.vx, hand.vy)
  return off <= EXPECTS_PX && speed > FAST && hand.vx * dx + hand.vy * dy > STRAIGHT * speed * distance
}

const PRESSED = "a[href], button, input, textarea, select, label, summary, [role='button'], [data-magnetic]"
const WORDS = "h1, h2, h3, h4, p, li, blockquote, figure, img, video, audio"
const SHIP = "[data-ship-ui]"

/**
 * What a press here is for although the ship is over it: a star, a control or words. They were there first: the ship is
 * only passing. Null when there is nothing but sky.
 */
export function beneath(doc: Document, x: number, y: number): HTMLElement | null {
  if (typeof doc.elementsFromPoint !== "function") return null
  for (const el of doc.elementsFromPoint(x, y)) {
    if (el.closest(SHIP)) continue
    const found = el.closest<HTMLElement>(PRESSED) ?? (el.matches(WORDS) ? (el as HTMLElement) : null)
    if (found) return found
  }
  return null
}
/** Whether a press on it does something. */
export const presses = (el: HTMLElement) => el.matches(PRESSED)
