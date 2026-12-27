import type { ShipTargetKind } from "@/shared/analytics/events"
import type { Point } from "../flight/flight"
import { distanceTo, type Box } from "./calm-spot"

/** Something the ship can get into. */
export interface ShipTarget {
  id: string
  kind: ShipTargetKind
  /** What it is on the screen: a star is a point, a row its whole box. */
  box: Box
  /** Within this many px it wakes up; within `core` the ship is on it. */
  wake: number
  core: number
}

/** How long the ship has to stay on something to go in. A portal takes it at once: it is only ever flown into. */
export const STAY_MS: Record<ShipTargetKind, number> = { star: 300, memories: 300, memory: 500, entry: 700, portal: 0 }
/** Faster than this (px per second) it is passing over, not staying. */
const STAYING = 110

export interface Near {
  target: ShipTarget
  on: boolean
}

export function nearestTarget(targets: readonly ShipTarget[], at: Point): Near | null {
  let best: ShipTarget | null = null
  let least = Infinity
  for (const target of targets) {
    const distance = distanceTo(at, target.box)
    if (distance > target.wake || distance >= least) continue
    least = distance
    best = target
  }
  return best && { target: best, on: least <= best.core }
}

/** How much of the ship comes loose for being beside something it may go into, and how much more for staying. */
const LOOSE_NEAR = 0.34
const LOOSE_STAYING = 0.34
const LOOSE_OVER_ENTRY = 0.5

/** How far apart (0 to 1) the ship comes, by how near it is and how much of its stay is done (`share`). Whole only goes in. */
export function loosening(near: Near | null, at: Point, share: number): number {
  if (!near) return 0
  const { kind, box, wake, core } = near.target
  // A list is nothing but entries: flying over them says nothing, staying on one does.
  if (kind === "entry") return share * LOOSE_OVER_ENTRY
  const close = Math.min(Math.max((wake - distanceTo(at, box)) / (wake - core), 0), 1)
  return close * LOOSE_NEAR + share * LOOSE_STAYING
}

export interface Dwell {
  /** Where the ship is now; answers with what it has just gone into. */
  update(near: Near | null, speed: number, now: number): ShipTarget | null
  /** When what it is on takes it, if it stays: a ship at rest asks for no frames. Null when it is on nothing. */
  wait(): number | null
  /** How much of its stay is done, 0 to 1. */
  share(now: number): number
  /** What it has come out of and is still beside. */
  left(): string | null
  /** The ship comes out of this one: it is not taken back until it has gone away from it. */
  leave(id: string): void
}

export function createDwell(): Dwell {
  let on: { id: string; since: number; stay: number } | null = null
  let left: string | null = null
  return {
    update(near, speed, now) {
      if (left !== null && near?.target.id !== left) left = null
      const target = near?.on ? near.target : null
      if (!target || target.id === left || (target.kind !== "portal" && speed > STAYING)) {
        on = null
        return null
      }
      if (on?.id !== target.id) on = { id: target.id, since: now, stay: STAY_MS[target.kind] }
      if (now - on.since < on.stay) return null
      left = target.id
      on = null
      return target
    },
    wait: () => on && on.since + on.stay,
    share: (now) => (on ? Math.min((now - on.since) / Math.max(on.stay, 1), 1) : 0),
    left: () => left,
    leave(id) {
      left = id
      on = null
    },
  }
}
