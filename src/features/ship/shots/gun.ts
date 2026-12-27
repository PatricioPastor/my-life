import type { ShipId } from "../ships/catalog"

/** How a ship shoots. Seconds and px per second. */
export interface Gun {
  /** The head of a shot, one of the particles' characters. */
  glyph: string
  speed: number
  life: number
  /** Between two shots of a burst, how many a burst has, and the pause after it. */
  gap: number
  burst: number
  pause: number
  /** Push back, for a ship of mass 1. */
  recoil: number
  /** Two at once, this far to each side of the nose, as a share of the ship's length; 0 is one. */
  twin: number
  /** A wide shot has two more characters at its sides, this many px away. */
  wide: number
}

export const GUNS: Record<ShipId, Gun> = {
  ballena: { glyph: "@", speed: 760, life: 0.62, gap: 0.14, burst: 3, pause: 0.34, recoil: 26, twin: 0, wide: 6 },
  grillo: { glyph: "+", speed: 960, life: 0.5, gap: 0.1, burst: 4, pause: 0.3, recoil: 9, twin: 0, wide: 0 },
  mula: { glyph: "=", speed: 820, life: 0.58, gap: 0.17, burst: 2, pause: 0.34, recoil: 24, twin: 0.14, wide: 0 },
  aro: { glyph: "o", speed: 720, life: 0.62, gap: 0.13, burst: 3, pause: 0.32, recoil: 14, twin: 0, wide: 5 },
}

export interface Trigger {
  /** It is held, or somebody still owes a shot. */
  readonly busy: boolean
  hold(on: boolean): void
  /** Whether a shot leaves in this step. */
  step(dt: number, gun: Gun): boolean
}

/** Turns a held key into short bursts, and any press into one shot at least. */
export function createTrigger(): Trigger {
  let held = false
  let owed = false
  /** Until the next one may leave, and how many this burst has given. */
  let wait = 0
  let given = 0
  return {
    get busy() {
      return held || owed
    },
    hold(on) {
      if (on === held) return
      held = on
      if (on) owed = true
    },
    step(dt, gun) {
      wait = Math.max(wait - dt, 0)
      if (!held && !owed) {
        if (wait === 0) given = 0
        return false
      }
      if (wait > 0) return false
      owed = false
      given++
      // A frantic hand gets no more than a held key's burst, and hardly less.
      wait = held && given >= gun.burst ? gun.pause : gun.gap
      if (given >= gun.burst) given = 0
      return true
    },
  }
}
