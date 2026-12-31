import { FILM } from "./film-push"

/** How fast a hand stirs (CSS px a second): at this speed two thirds of all it can. A slow one is felt too. */
const SPEED = 280
/** The film follows the hand a moment behind it, per second: a jerky pointer still draws a smooth way. */
const FOLLOW = 15
/** How fast the stirring comes, and goes once the hand is still: a twentieth is left after a second. */
const RISE_S = 0.14
const FALL_S = 0.34
/** The drag is a spring: how stiff it is, and how soon it settles. It swings back once, barely. */
const STIFF = 70
const DAMP = 11
/** A ring needs a way behind it, and at most two are alive at once: the next one starts after half the life of the last. */
const RING_EVERY_PX = 260
const RING_EVERY_S = FILM.ringLasts / FILM.rings
/** Under this much stirring a hand that stops leaves no ring. */
const RING_FROM = 0.3

/**
 * The hand on the film. It only counts while it moves: still, everything here goes back to nothing within about a second,
 * however long it had been moving. Positions are the sky's own, in CSS px with y up.
 */
export function createStir() {
  const at = { x: 0, y: 0 }
  const drag = { x: 0, y: 0 }
  const pull = { x: 0, y: 0 }
  const hand = { x: 0, y: 0 }
  const rings = new Float32Array(FILM.rings * 4)
  let next = 0
  let last = -Infinity
  let gone = 0
  let known = false
  /** The hand was moving, and a ring is due where it stops. */
  let moving = false
  const ring = (now: number, strength: number) => {
    rings.set([at.x, at.y, now, strength], next * 4)
    next = (next + 1) % FILM.rings
    last = now
    gone = 0
  }
  return {
    at,
    drag,
    /** Per ring: where, when it started and how strong it is. */
    rings,
    energy: 0,
    step(dt: number, now: number, x: number, y: number, active: boolean) {
      if (dt <= 0) return
      if (active) {
        // One by one: the build's minifier breaks a destructuring into an object nothing else sees.
        hand.x = x
        hand.y = y
        if (!known) {
          at.x = x
          at.y = y
        }
      }
      known = active
      const follow = 1 - Math.exp(-dt * FOLLOW)
      const [dx, dy] = [(hand.x - at.x) * follow, (hand.y - at.y) * follow]
      const went = Math.hypot(dx, dy)
      at.x += dx
      at.y += dy
      const speed = 1 - Math.exp(-went / dt / SPEED)
      this.energy += (speed - this.energy) * (1 - Math.exp(-dt / (speed > this.energy ? RISE_S : FALL_S)))
      if (this.energy < 0.004 && speed < 0.004) this.energy = 0

      // In small steps, so the spring stays a spring on a slow device.
      const [wantX, wantY] = went > 0 ? [(dx / went) * speed * FILM.drag, (dy / went) * speed * FILM.drag] : [0, 0]
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        pull.x += ((wantX - drag.x) * STIFF - pull.x * DAMP) * h
        pull.y += ((wantY - drag.y) * STIFF - pull.y * DAMP) * h
        drag.x += pull.x * h
        drag.y += pull.y * h
      }

      gone += went
      if (this.energy > RING_FROM && speed > 0.2) moving = true
      const free = now - last >= RING_EVERY_S || now < last
      const stops = moving && speed < 0.12
      if (stops) moving = false
      if (free && (stops || gone >= RING_EVERY_PX)) ring(now, 0.45 + 0.55 * this.energy)
    },
  }
}
export type Stir = ReturnType<typeof createStir>
