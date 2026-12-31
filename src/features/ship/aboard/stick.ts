import type { Helm, Point } from "../flight/flight"

/** Nearer than this to where it landed a finger says nothing; at the rim it says all of it (px). */
const DEAD_PX = 8
const RIM_PX = 64
/** Pushed this far it boosts, and until it is back this near. Farther there is nothing: the stick goes along. */
const BOOST_PX = RIM_PX + 24
const BOOST_ENDS_PX = 76

/** A stick with no place of its own: it is wherever a finger lands. */
export interface Stick {
  origin: Point
  finger: Point
  /** The direction from one to the other, and how much of it, 0 to 1. */
  way: number
  amount: number
  boost: boolean
}

/** What a finger says from where it landed. `boosting`: it already was. */
export function pullStick(origin: Point, finger: Point, boosting: boolean): Stick {
  const [dx, dy] = [finger.x - origin.x, finger.y - origin.y]
  const distance = Math.hypot(dx, dy)
  const past = Math.max(distance - BOOST_PX, 0) / (distance || 1)
  return {
    origin: past === 0 ? origin : { x: origin.x + dx * past, y: origin.y + dy * past },
    finger, way: Math.atan2(dy, dx),
    amount: Math.min(Math.max((distance - DEAD_PX) / (RIM_PX - DEAD_PX), 0), 1),
    boost: distance >= (boosting ? BOOST_ENDS_PX : BOOST_PX),
  }
}

/** The same, for the ship. Null: nothing. */
export const helmOf = ({ way, amount, boost }: Stick): Helm | null => (amount === 0 ? null : { thrust: amount, turn: 0, way, ...(boost && { boost }) })

/** Puts the ring where the finger landed and the dot under it (`.ship-stick`); null takes them away. */
export function drawStick(el: HTMLElement, stick: Stick | null): void {
  el.toggleAttribute("data-on", stick !== null)
  el.toggleAttribute("data-boost", stick?.boost === true)
  if (!stick) return
  const { origin, finger } = stick
  el.style.transform = `translate3d(${Math.round(origin.x)}px, ${Math.round(origin.y)}px, 0)`
  const dot = el.firstElementChild as HTMLElement | null
  if (dot) dot.style.transform = `translate3d(${Math.round(finger.x - origin.x)}px, ${Math.round(finger.y - origin.y)}px, 0)`
}
