import { inertiaStep, relaxAxis, resistAxis, sampleVelocity } from "@/shared/lib/pan-physics"
import { revealOffset, skyReach, type Offset, type Size, type SkyPlace } from "./world"

/** How far past the end of the sky a drag may pull it (CSS px) before it stops following. */
export const EDGE_SLACK_PX = 56
/** A flick loses its speed about twice as fast as in the memories: a short glide, in a sky this small. */
const COAST_DECAY_PER_S = 7
/** Past the end, a coasting sky stops almost at once. */
const EDGE_DECAY_PER_S = 16
const MAX_SPEED = 2400
/** How fast the wheel's, the keys' and the way home's glide closes in: nearly all of it in 200 ms, landed by 350. */
const GLIDE_PER_S = 20
/** The picture moves by whole pixels, so half of one is there. */
const SNAP_PX = 0.5

/** The bounded pan of the sky: where it is, and what a hand, a wheel or a key do to it. Pure: no DOM and no clock. */
export interface SkyPan {
  /** How far the picture is from rest right now, in CSS px, y down. */
  offset: () => Offset
  size: () => Size
  /** A new screen keeps the same part of the sky in view. */
  resize: (size: Size) => void
  setReduced: (reduced: boolean) => void
  /** Off, it halts where it is, and nothing moves it until it is on again. */
  setEnabled: (enabled: boolean) => void
  enabled: () => boolean
  /** A press holds the sky still, `drag` moves it with the hand, and `release` lets it go (`coast`: it was a flick). */
  grab: () => void
  drag: (dx: number, dy: number, dt: number) => void
  release: (coast: boolean) => void
  /** Moves the picture by a wheel's or a key's step. */
  scroll: (dx: number, dy: number) => void
  home: () => void
  /** The view goes along with the ship: the picture is there at once, within its bounds, whatever the hand may do. */
  follow: (to: Offset) => void
  /** Brings a place of the resting view into the view, if it is out of it. */
  reveal: (at: SkyPlace) => void
  /** Advances whatever is under way by `dt` seconds. False when there is nothing left to do. */
  step: (dt: number) => boolean
  /** Whether `step` has something to do. */
  moving: () => boolean
  /** Called whenever the picture has moved or is about to. */
  subscribe: (listener: () => void) => () => void
}

const clamp = (v: number, limit: number) => Math.min(Math.max(v, -limit), limit)

export function createSkyPan(): SkyPan {
  let size: Size = { width: 1, height: 1 }
  let reach: Offset = { x: 0, y: 0 }
  let at: Offset = { x: 0, y: 0 }
  let velocity: Offset = { x: 0, y: 0 }
  /** Where a glide is going; null when there is none. */
  let goal: Offset | null = null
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
  const inside = (p: Offset): Offset => ({ x: clamp(p.x, reach.x), y: clamp(p.y, reach.y) })
  const outside = () => Math.abs(at.x) > reach.x || Math.abs(at.y) > reach.y
  const halt = () => {
    velocity = { x: 0, y: 0 }
    goal = null
  }
  const moving = () => enabled && !held && !reduced && (goal !== null || velocity.x !== 0 || velocity.y !== 0 || outside())

  const glideTo = (target: Offset) => {
    halt()
    if (target.x === at.x && target.y === at.y) return
    if (reduced) {
      move(target)
      return
    }
    goal = target
    notify()
  }
  const pull = (dx: number, dy: number): Offset => ({
    x: resistAxis(at.x, dx, -reach.x, reach.x, EDGE_SLACK_PX),
    y: resistAxis(at.y, dy, -reach.y, reach.y, EDGE_SLACK_PX),
  })

  return {
    offset: () => at,
    size: () => size,
    resize: (next) => {
      const scaled = { x: (at.x / size.width) * next.width, y: (at.y / size.height) * next.height }
      size = next
      reach = skyReach(next.width, next.height)
      halt()
      move(inside(scaled))
    },
    setReduced: (next) => {
      reduced = next
      if (reduced && !held) {
        halt()
        move(inside(at))
      }
    },
    setEnabled: (next) => {
      if (next === enabled) return
      enabled = next
      held = false
      halt()
      // One that was let go past the end eases back.
      if (moving()) notify()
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
      move(reduced ? inside({ x: at.x + dx, y: at.y + dy }) : pull(dx, dy))
    },
    release: (coast) => {
      if (!held) return
      held = false
      if (!coast || reduced) velocity = { x: 0, y: 0 }
      if (moving()) notify()
    },
    scroll: (dx, dy) => {
      if (!enabled || held) return
      const from = goal ?? at
      glideTo(inside({ x: from.x + dx, y: from.y + dy }))
    },
    home: () => {
      if (enabled && !held) glideTo({ x: 0, y: 0 })
    },
    follow: (to) => {
      halt()
      move(inside(to))
    },
    reveal: (place) => {
      if (enabled && !held) glideTo(revealOffset(place, goal ?? at, size))
    },
    step: (dt) => {
      if (!moving()) return false
      if (goal) {
        const k = 1 - Math.exp(-GLIDE_PER_S * dt)
        const next = { x: at.x + (goal.x - at.x) * k, y: at.y + (goal.y - at.y) * k }
        if (Math.hypot(goal.x - next.x, goal.y - next.y) < SNAP_PX) {
          const landed = goal
          goal = null
          move(landed)
        } else move(next)
        return moving()
      }
      const pulled = pull(velocity.x * dt, velocity.y * dt)
      velocity = inertiaStep(velocity, dt, outside() ? EDGE_DECAY_PER_S : COAST_DECAY_PER_S)
      move({
        x: relaxAxis(pulled.x, -reach.x, reach.x, dt, SNAP_PX),
        y: relaxAxis(pulled.y, -reach.y, reach.y, dt, SNAP_PX),
      })
      return moving()
    },
    moving,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
