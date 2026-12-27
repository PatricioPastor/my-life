/** The feel of a surface that is dragged around: the pure pieces the memories canvas and the sky share. */

interface Vector {
  x: number
  y: number
}

/** One axis of a pan: free inside `[lo, hi]`, stiffer and stiffer outside it, and never more than `slack` out. */
export function resistAxis(value: number, delta: number, lo: number, hi: number, slack: number): number {
  const next = value + delta
  if (next >= lo && next <= hi) return next
  const dir = next < lo ? -1 : 1
  const edge = dir < 0 ? lo : hi
  const depthNow = Math.max(dir * (value - edge), 0)
  // Coming back toward the world is never resisted.
  if (dir * delta <= 0) return next
  const wanted = dir * (next - edge) - depthNow
  const resisted = Math.max(wanted, 0) * (1 - Math.min(depthNow / slack, 1)) ** 2
  return edge + dir * Math.min(depthNow + resisted, slack)
}

const RELAX_PER_S = 8
const RELAX_SNAP = 0.01

/** One axis that was dragged past its limits, a step of the way back to them; the same value when it is inside. */
export function relaxAxis(value: number, lo: number, hi: number, dt: number, snap = RELAX_SNAP): number {
  const target = Math.min(Math.max(value, lo), hi)
  return Math.abs(target - value) < snap ? target : value + (target - value) * (1 - Math.exp(-RELAX_PER_S * dt))
}

/** Velocity decay per second: about 0.2 s to lose half of it, so a flick glides a little and stops. */
const INERTIA_DECAY_PER_S = 3.4
/** Below this (screen px per second) the glide is over. */
const INERTIA_STOP = 8

/** One decay step of a drag velocity (screen px per second). Exact for any frame rate; ends at exactly zero. */
export function inertiaStep(v: Vector, dt: number, decayPerS = INERTIA_DECAY_PER_S): Vector {
  const k = Math.exp(-decayPerS * dt)
  const x = v.x * k
  const y = v.y * k
  return Math.hypot(x, y) < INERTIA_STOP ? { x: 0, y: 0 } : { x, y }
}

const VELOCITY_BLEND = 0.35

/** Folds one pointer move (`dx`, `dy` px in `dt` seconds) into a smoothed release velocity (px per second, up to `max`). */
export function sampleVelocity(prev: Vector, dx: number, dy: number, dt: number, max: number): Vector {
  if (!(dt > 0)) return prev
  const x = prev.x + (dx / dt - prev.x) * VELOCITY_BLEND
  const y = prev.y + (dy / dt - prev.y) * VELOCITY_BLEND
  const speed = Math.hypot(x, y)
  return speed > max ? { x: (x / speed) * max, y: (y / speed) * max } : { x, y }
}

/** How far (px) a press may wander and still be a tap: past it, it is a drag. A fingertip rolls more than a mouse. */
const TAP_PX = 6
const TOUCH_TAP_PX = 10

export function isTap(dx: number, dy: number, pointerType: string): boolean {
  return Math.hypot(dx, dy) < (pointerType === "touch" ? TOUCH_TAP_PX : TAP_PX)
}

const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_PX = 32

export interface Tap extends Vector {
  t: number
}

export function isDoubleTap(prev: Tap | null, next: Tap): boolean {
  return prev !== null && next.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_TAP_PX
}
