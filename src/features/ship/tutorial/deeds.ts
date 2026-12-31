import type { ShipFrame } from "../create-ship"
import { shortest, type Helm } from "../flight/flight"
import type { Step } from "./lesson"

/** Pushed this far (px) and turned this much (radians), it has been flown; a finger does both at once. */
const FLOWN_PX = 130
const TURNED = 0.6
/** With the boost, and sliding, for this long (s). */
const BOOSTED_S = 0.5
const SLID_S = 0.3
/** Slower than this (px per second) nothing slides. */
const MOVING = 110
/** A finger's drift comes by itself: it is seen in how far the nose is from where the ship goes (radians). */
const ASIDE = 0.6
const SWUNG_S = 0.12

type Seen = Pick<ShipFrame, "vx" | "vy" | "speed" | "angle" | "boost">

export interface Deeds {
  /** Whether what is asked for has been done, from how the ship flies and what the hand says, `dt` seconds after the last time. */
  saw(asked: Step | "end", ship: Readonly<Seen>, helm: Helm | null, dt: number): boolean
}

/** Watches a flight for what the tutorial asks. What is asked for next starts from nothing. */
export function createDeeds(): Deeds {
  let on: Step | "end" | null = null
  let far = 0
  let turned = 0
  let held = 0
  let nose: number | null = null
  return {
    saw(asked, { vx, vy, speed, angle, boost }, helm, dt) {
      if (asked !== on) {
        on = asked
        far = turned = held = 0
        nose = null
      }
      const by = nose === null ? 0 : Math.abs(shortest(nose, angle))
      nose = angle
      if (!helm) return false
      const led = helm.way !== undefined
      if (asked === "fly") {
        if (helm.thrust > 0) far += speed * dt
        if (helm.turn !== 0) turned += by
        return far >= FLOWN_PX && (led || turned >= TURNED)
      }
      if (asked === "boost") {
        held = helm.boost && boost > 0.5 ? held + dt : 0
        return held >= BOOSTED_S
      }
      if (asked !== "drift") return false
      const aside = helm.boost === true && Math.abs(shortest(angle, Math.atan2(vy, vx))) > ASIDE
      const slides = speed > MOVING && (led ? aside : helm.drift === true && helm.turn !== 0)
      held = slides ? held + dt : 0
      return held >= (led ? SWUNG_S : SLID_S)
    },
  }
}
