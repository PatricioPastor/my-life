import { inertiaStep, sampleVelocity } from "@/shared/lib/pan-physics"
import { homeOffset, revealOffset, worldSize, type Offset, type Size, type SkyPlace } from "./world"

/** A flick loses its speed about twice as fast as in the memories: a short glide, never a slide out of control. */
const COAST_DECAY_PER_S = 7
/** A finger's is longer: on a phone it is the only way to go far. */
const FAR_COAST_DECAY_PER_S = 4
const MAX_SPEED = 2400
/** How fast the wheel's, the keys' and a short way's glide closes in: nearly all of it in 200 ms, landed by 350. */
const GLIDE_PER_S = 20
/** The picture moves by whole pixels, so half of one is there. */
const SNAP_PX = 0.5
/** A way longer than this (home from the other side of the world) is travelled, so it is seen where the view goes. */
const FAR_PX = 260
const TRAVEL_S = 0.35
const TRAVEL_PX_PER_S = 2400
/** Pushed from an edge the sky gathers its speed this fast, per second; let go, it coasts to a stop. */
const PUSH_RISES_PER_S = 2.6
/** With less motion it goes at this share of the speed, and at once. */
const REDUCED_PUSH = 0.5

/** The pan of a sky without end: where it is, and what a hand, a wheel, a key or an edge do to it. Pure: no DOM and no clock. */
export interface SkyPan {
  /** How far the picture is from where it first rested, in CSS px, y down. It has no limits (see world.ts). */
  offset: () => Offset
  size: () => Size
  /** A new screen keeps the same part of the sky in view. */
  resize: (size: Size) => void
  setReduced: (reduced: boolean) => void
  /** Off, it halts where it is, and nothing moves it until it is on again. */
  setEnabled: (enabled: boolean) => void
  enabled: () => boolean
  /** A press holds the sky still, `drag` moves it with the hand, and `release` lets it go (`coast`: it was a flick; `far`: a finger's). */
  grab: () => void
  drag: (dx: number, dy: number, dt: number) => void
  release: (coast: boolean, far?: boolean) => void
  /** Moves the picture by a wheel's or a key's step. */
  scroll: (dx: number, dy: number) => void
  /** Keeps the picture going at a speed (CSS px per second), which it gathers little by little; null lets it coast to a stop. */
  push: (speed: Offset | null) => void
  pushed: () => boolean
  /** Stops where it is, now. */
  halt: () => void
  /** Back to the resting view, the shortest way. */
  home: () => void
  /** The view goes along with the ship: the picture is there at once, whatever the hand may do. */
  follow: (to: Offset) => void
  /** Brings a place of the sky into the view, if it is out of it, the shortest way. */
  reveal: (at: SkyPlace) => void
  /** Advances whatever is under way by `dt` seconds. False when there is nothing left to do. */
  step: (dt: number) => boolean
  /** Whether `step` has something to do. */
  moving: () => boolean
  /** Called whenever the picture has moved or is about to. */
  subscribe: (listener: () => void) => () => void
}

/** Starts and lands softly. */
const eased = (share: number) => (share < 0.5 ? 4 * share ** 3 : 1 - (2 - 2 * share) ** 3 / 2)

export function createSkyPan(): SkyPan {
  let size: Size = { width: 1, height: 1 }
  let at: Offset = { x: 0, y: 0 }
  let velocity: Offset = { x: 0, y: 0 }
  /** Where a glide is going; null when there is none. */
  let goal: Offset | null = null
  /** The long way there, when it is one. */
  let travel: { from: Offset; age: number; length: number } | null = null
  let coasting = COAST_DECAY_PER_S
  let pushing: Offset | null = null
  let held = false
  let enabled = false
  let reduced = false

  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  const move = (next: Offset) => {
    if (next.x === at.x && next.y === at.y) return
    at = next
    notify()
  }
  const stop = () => {
    velocity = { x: 0, y: 0 }
    goal = null
    travel = null
  }
  const halt = () => {
    stop()
    pushing = null
  }
  const moving = () =>
    enabled && !held && (pushing !== null || (!reduced && (goal !== null || velocity.x !== 0 || velocity.y !== 0)))

  const glideTo = (target: Offset, far = false) => {
    stop()
    if (target.x === at.x && target.y === at.y) return
    if (reduced) {
      move(target)
      return
    }
    goal = target
    const distance = Math.hypot(target.x - at.x, target.y - at.y)
    if (far && distance > FAR_PX) travel = { from: at, age: 0, length: TRAVEL_S + distance / TRAVEL_PX_PER_S }
    notify()
  }
  const land = () => {
    const landed = goal!
    stop()
    move(landed)
  }

  return {
    offset: () => at,
    size: () => size,
    resize: (next) => {
      // The rounds it has made of the world are as many of the new one.
      const [was, will, home] = [worldSize(size), worldSize(next), homeOffset(at, size)]
      const axis = (value: number, resting: number, round: number, newRound: number, side: number, newSide: number) =>
        Math.round(resting / round) * newRound + ((value - resting) / side) * newSide
      const scaled = {
        x: axis(at.x, home.x, was.x, will.x, size.width, next.width),
        y: axis(at.y, home.y, was.y, will.y, size.height, next.height),
      }
      size = next
      halt()
      move(scaled)
    },
    setReduced: (next) => {
      reduced = next
      if (reduced && !held) halt()
    },
    setEnabled: (next) => {
      if (next === enabled) return
      enabled = next
      held = false
      halt()
    },
    enabled: () => enabled,
    grab: () => {
      if (!enabled) return
      held = true
      halt()
    },
    drag: (dx, dy, dt) => {
      if (!enabled || !held) return
      velocity = sampleVelocity(velocity, dx, dy, dt, MAX_SPEED)
      move({ x: at.x + dx, y: at.y + dy })
    },
    release: (coast, far = false) => {
      if (!held) return
      held = false
      coasting = far ? FAR_COAST_DECAY_PER_S : COAST_DECAY_PER_S
      if (!coast || reduced) velocity = { x: 0, y: 0 }
      if (moving()) notify()
    },
    scroll: (dx, dy) => {
      if (!enabled || held) return
      const from = travel ? at : (goal ?? at)
      glideTo({ x: from.x + dx, y: from.y + dy })
    },
    push: (speed) => {
      if (speed && (!enabled || held)) return
      const started = speed !== null && pushing === null
      pushing = speed
      coasting = COAST_DECAY_PER_S
      if (reduced) velocity = { x: 0, y: 0 }
      if (started) notify()
    },
    pushed: () => pushing !== null,
    halt,
    home: () => {
      if (enabled && !held) glideTo(homeOffset(at, size), true)
    },
    follow: (to) => {
      halt()
      move(to)
    },
    reveal: (place) => {
      if (enabled && !held) glideTo(revealOffset(place, goal ?? at, size), true)
    },
    step: (dt) => {
      if (!moving()) return false
      if (goal && travel) {
        travel.age += dt
        const share = travel.age / travel.length
        if (share >= 1) land()
        else {
          const { from } = travel
          const k = eased(share)
          move({ x: from.x + (goal.x - from.x) * k, y: from.y + (goal.y - from.y) * k })
        }
        return moving()
      }
      if (goal) {
        const k = 1 - Math.exp(-GLIDE_PER_S * dt)
        const next = { x: at.x + (goal.x - at.x) * k, y: at.y + (goal.y - at.y) * k }
        if (Math.hypot(goal.x - next.x, goal.y - next.y) < SNAP_PX) land()
        else move(next)
        return moving()
      }
      if (pushing) {
        const k = reduced ? 1 : 1 - Math.exp(-PUSH_RISES_PER_S * dt)
        const share = reduced ? REDUCED_PUSH : 1
        velocity = { x: velocity.x + (pushing.x * share - velocity.x) * k, y: velocity.y + (pushing.y * share - velocity.y) * k }
        move({ x: at.x + velocity.x * dt, y: at.y + velocity.y * dt })
        return moving()
      }
      const next = { x: at.x + velocity.x * dt, y: at.y + velocity.y * dt }
      velocity = inertiaStep(velocity, dt, coasting)
      move(next)
      return moving()
    },
    moving,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
