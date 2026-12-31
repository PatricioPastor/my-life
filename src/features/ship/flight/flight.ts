import type { Handling } from "../ships/catalog"

/** The simulation's step, whatever the screen's rate: the same flight at 30, 60 or 144 Hz. */
export const STEP_S = 1 / 120
/** After a stall the ship goes on from where it was instead of jumping. */
const MAX_FRAME_S = 0.1

export interface Point {
  x: number
  y: number
}

/** Where the ship may be, in px. */
export interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

/** Something that pulls gently, inside `radius`. */
export interface Star extends Point {
  id: string
  radius: number
}

/** The ship's own controls: `thrust` along its nose (1 ahead, -1 back) and `turn` (1 to its right). */
export interface Helm {
  thrust: number
  turn: number
  /** A direction on the screen to turn to and go, as fast as `thrust` says, instead of `turn`: how a finger steers. */
  way?: number
  /** Its grip lets go: the nose swings while the ship goes on the way it went. */
  drift?: boolean
  /** Ahead, faster than the ship goes by itself. */
  boost?: boolean
}

/** A place where a ship that nobody pushes comes to rest: a point, or a line `span` px to each side of it. */
export interface Rest extends Point {
  span: number
  /** Within this many px it settles sooner. */
  reach: number
  /** Within these it is brought in, and stays. With 0 it only settles, where it is. */
  hold: number
}

/** What the pilot wants. `helm` flies it as a ship, also with nothing pressed; `target` is a place to fly to and hold. */
export interface Intent {
  helm: Helm | null
  target: Point | null
  brake: boolean
  /** Share of the ship's speed to use: 1 when flown, less when it drifts on its own. */
  pace: number
  /** It parks right on its target instead of holding near it: nobody's hand is moving it. */
  exact?: boolean
  /** Parked, it turns its nose this way. */
  face?: number
}

export const NO_INTENT: Intent = { helm: null, target: null, brake: false, pace: 1 }
/** The visitor has the controls and presses nothing. */
export const IDLE_HELM: Helm = { thrust: 0, turn: 0 }

export interface World {
  bounds: Bounds
  stars: readonly Star[]
  rests?: readonly Rest[]
}

export interface FlightState {
  x: number
  y: number
  vx: number
  vy: number
  /** Direction of the nose on the screen, unwrapped, and how fast it turns. */
  angle: number
  turn: number
  roll: number
  rollRate: number
  pitch: number
  pitchRate: number
  /** How hard the engines (below 0, in reverse) and the brake are actually working: neither starts at once. */
  thrust: number
  braking: number
  /** How much of the drift and of the boost there is, 0 to 1: neither comes nor goes at once. */
  drift: number
  boost: number
  /** How fast it slides sideways in a drift, as a share of its speed: above 0 to its right, below to its left. */
  slide: number
  /** The slide it has gathered, and the push along the nose it still has to get for it (px per second). */
  charge: number
  surge: number
  /** It drifts by itself, until the nose is where it was sent. */
  swinging: boolean
  /** Close enough to its target to hold there. */
  holding: boolean
  /** A place to rest is bringing it in. */
  drawn: boolean
  /** The edges it is past right now, one bit each, so a hit is told once. */
  touching: number
}

export type FlightEvent =
  | { type: "bump"; x: number; y: number; nx: number; ny: number; strength: number }
  | { type: "brake"; strength: number }

export const restAt = (x: number, y: number, angle = -0.6): FlightState => ({
  x, y, vx: 0, vy: 0, angle, turn: 0, roll: 0, rollRate: 0, pitch: 0, pitchRate: 0, thrust: 0, braking: 0,
  drift: 0, boost: 0, slide: 0, charge: 0, surge: 0, swinging: false, holding: false, drawn: false, touching: 0,
})

/** It holds inside the first distance from its target and leaves again past the second, so a still hand never shakes it. */
const HOLD_PX = 20
const LEAVE_PX = 38
/** Parking on its own it stops steering this near, and slides the last few px into its place. */
const PARK_PX = 14
const PARKED_PX = 1
/** Most of the brake a ship uses by itself to turn back: enough to be precise, little enough to feel its weight. */
const TURN_BRAKE = 0.65
/** Pull of a star at its strongest, px per second squared. */
const PULL = 150
const WALL_SPRING = 110
const WALL_DAMPING = 9
/** This far past an edge nothing goes on, however fast it came. */
const WALL_GIVE = 36
const BUMP_SPEED = 40
/** By hand it turns at this share of its fastest, and takes and leaves a turn at these shares of its quickness. */
const HELM_TURN = 0.78
const HELM_TAKES = 0.75
const HELM_LEAVES = 1.3
/** Back is slower and softer than ahead, and going ahead it is first of all a brake. */
const REVERSE_SPEED = 0.45
const REVERSE_PUSH = 0.6
const REVERSE_BRAKE = 0.7
/** By hand the hull holds its course better: the slip of a turn is seen, and settles. */
const HELM_GRIP = 3
/** Boosted it goes this much faster, pushed as much harder; and how soon that comes and goes, per second. */
const BOOST = 0.7
const BOOST_COMES = 9
const BOOST_GOES = 3.2
/** How soon the grip lets go and holds again, per second. The nose is this much quicker. */
const DRIFT_COMES = 16
const DRIFT_GOES = 4.5
const DRIFT_QUICKNESS = 2.2
/** The engines bite this much harder against the way a drift still goes: only to stop it, never to go faster. */
const DRIFT_BITES = 1.5
/** Sent somewhere by a finger the nose gets there this much sooner than by itself: a thumb has no patience. */
const WAY_TURN = 1.25
/** A slide counts past this share of its speed. This much of it (in seconds at full speed) is the whole push, which is this share of its speed. */
const SLIDES = 0.22
const FULL_CHARGE = 0.2
const PUSH = 0.34
const PUSH_GIVES = 10
/** Sent this far from where its nose is while it boosts it drifts, until it is this near (radians). */
const SWINGS = (70 * Math.PI) / 180
const SWUNG = 0.2
/** With nothing pushing it loses speed this much faster than its own drag, and faster still beside a place to rest. */
const COAST_DRAG = 1.9
const REST_DRAG = 4.5
/** How fast it is brought in, and when it is there. */
const REST_SPEED = 130
const REST_PX = 1.5
/** The hull's lean and lift are springs: they arrive with weight and settle once. */
const LEAN = { stiffness: 70, damping: 12.5 }
const LIFT = { stiffness: 60, damping: 11 }
const MAX_LIFT = 0.3

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
/** The shortest way round from one angle to another. */
export const shortest = (from: number, to: number) => {
  const d = (to - from) % (Math.PI * 2)
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d
}

/** The velocity the pilot is asking for. */
function wantedVelocity(s: FlightState, intent: Intent, h: Handling): Point | null {
  if (intent.brake) return null
  const top = h.maxSpeed * intent.pace
  if (!intent.target || s.holding) return null
  const [dx, dy] = [intent.target.x - s.x, intent.target.y - s.y]
  const distance = Math.hypot(dx, dy) || 1
  // As fast as the brakes can still undo before arriving.
  const speed = Math.min(top, Math.sqrt(2 * h.brake * 0.42 * intent.pace * distance))
  return { x: (dx / distance) * speed, y: (dy / distance) * speed }
}

/** How hard the engines, `power` times what they are, have to push for a speed along the nose: 0 to 1. */
const pushFor = (speed: number, forward: number, h: Handling, power = 1) =>
  clamp((speed - forward) / (h.maxSpeed * power * 0.16) + (speed * h.drag) / (h.thrust * power), 0, 1)

/** A step from one value to another, sooner up than down or the other way. Near enough it is there. */
function toward(from: number, to: number, comes: number, goes: number): number {
  const next = from + (to - from) * (1 - Math.exp(-STEP_S * (to > from ? comes : goes)))
  return Math.abs(to - next) < 0.002 ? to : next
}

/** The nearest place to rest within reach of a ship that nobody pushes, and the way to it. */
function restBeside(s: FlightState, rests: readonly Rest[] | undefined) {
  let best: { dx: number; dy: number; distance: number; rest: Rest } | null = null
  for (const rest of rests ?? []) {
    const dx = clamp(s.x, rest.x - rest.span, rest.x + rest.span) - s.x
    const dy = rest.y - s.y
    const distance = Math.hypot(dx, dy)
    if (distance <= rest.reach && distance < (best?.distance ?? Infinity)) best = { dx, dy, distance, rest }
  }
  return best
}

/** One fixed step, in place. What happened during it is added to `events`. */
export function stepFlight(s: FlightState, intent: Intent, world: World, h: Handling, events: FlightEvent[]): void {
  const dt = STEP_S
  if (intent.target) {
    const distance = Math.hypot(intent.target.x - s.x, intent.target.y - s.y)
    s.holding = distance < (intent.exact ? PARK_PX : s.holding ? LEAVE_PX : HOLD_PX)
  } else s.holding = false

  const parking = intent.exact === true && s.holding
  const helm = intent.brake ? null : intent.helm
  const wanted = wantedVelocity(s, intent, h)
  const speed = Math.hypot(s.vx, s.vy)
  const [nx, ny] = [Math.cos(s.angle), Math.sin(s.angle)]
  const forward = s.vx * nx + s.vy * ny

  const way = helm?.way
  const off = way === undefined ? 0 : shortest(s.angle, way)
  const boosting = helm?.boost === true && helm.thrust > 0
  s.swinging = way !== undefined && Math.abs(off) > (s.swinging ? SWUNG : SWINGS) && (s.swinging || boosting)
  const drifting = helm !== null && (helm.drift === true || s.swinging)
  s.boost = toward(s.boost, boosting ? 1 : 0, BOOST_COMES, BOOST_GOES)
  s.drift = toward(s.drift, drifting ? 1 : 0, DRIFT_COMES, DRIFT_GOES)
  const power = 1 + BOOST * s.boost
  const swing = 1 + (h.swing - 1) * s.drift

  // Turning: a steering torque with inertia. The nose follows what is asked, never faster than the ship can.
  const facing = parking && intent.face !== undefined ? shortest(s.angle, intent.face) : 0
  const error = way !== undefined ? off : wanted ? shortest(s.angle, Math.atan2(wanted.y, wanted.x)) : facing
  const nimble = h.turnAccel * (1 + (DRIFT_QUICKNESS - 1) * s.drift)
  if (helm && way === undefined) {
    const turnWanted = helm.turn * h.turnRate * HELM_TURN * swing
    const quickness = nimble * (helm.turn === 0 || helm.turn * s.turn < 0 ? HELM_LEAVES : HELM_TAKES)
    s.turn += clamp((turnWanted - s.turn) * 12, -quickness, quickness) * dt
  } else {
    const fastest = h.turnRate * swing * (way === undefined ? 1 : WAY_TURN)
    const turnWanted = clamp(error * 6.5, -fastest, fastest)
    s.turn += clamp((turnWanted - s.turn) * 14, -nimble, nimble) * dt
  }
  s.angle += s.turn * dt

  // Engines: they push along the nose, and only once it points more or less the right way.
  const wantedSpeed = wanted ? Math.hypot(wanted.x, wanted.y) : 0
  const aligned = wanted || way !== undefined ? Math.max(Math.cos(error), 0) : 0
  /** How fast it is asked to go ahead by hand. A finger asks for a speed, a key for all of it. */
  const most = h.maxSpeed * power * (way === undefined ? 1 : (helm?.thrust ?? 0))
  const reversing = helm !== null && helm.thrust < 0
  const thrust =
    reversing ? helm.thrust * REVERSE_PUSH * pushFor(h.maxSpeed * REVERSE_SPEED, -forward, h)
    : way !== undefined ? aligned * pushFor(most, forward, h, power)
    : helm ? helm.thrust * pushFor(most, forward, h, power)
    : wanted ? aligned * pushFor(wantedSpeed, forward, h) : 0
  s.thrust += (thrust - s.thrust) * (1 - Math.exp(-dt * (Math.abs(thrust) > Math.abs(s.thrust) ? 14 : 7)))
  if (Math.abs(s.thrust) < 0.002) s.thrust = 0

  // The brake: asked for, holding a place, arriving too fast, or still flying away from where it now wants to go.
  const excess = wanted ? forward - wantedSpeed : 0
  const away =
    way !== undefined ? (-(s.vx * Math.cos(way) + s.vy * Math.sin(way)) / h.maxSpeed) * (1 - s.drift)
    : wanted ? -(s.vx * wanted.x + s.vy * wanted.y) / (wantedSpeed * h.maxSpeed) : 0
  const brake =
    intent.brake || (intent.target && s.holding && !parking) ? 1
    : reversing ? clamp(forward / 80, 0, REVERSE_BRAKE)
    : intent.target && excess > 12 ? clamp(excess / 90, 0, 1)
    : clamp(away * 1.4, 0, TURN_BRAKE)
  const wasBraking = s.braking
  s.braking += (brake - s.braking) * (1 - Math.exp(-dt * 10))
  if (s.braking < 0.002) s.braking = 0
  if (wasBraking < 0.4 && s.braking >= 0.4 && speed > 90) events.push({ type: "brake", strength: clamp(speed / h.maxSpeed, 0, 1) })

  const [beforeX, beforeY] = [s.vx, s.vy]
  const against = s.thrust > 0 && speed > 0 ? Math.max(-forward / speed, 0) : 0
  const force = s.thrust * h.thrust * power * (1 + DRIFT_BITES * s.drift * against)
  s.vx += nx * force * dt
  s.vy += ny * force * dt
  // Sliding sideways fades faster than gliding ahead: that is what makes it go where it points.
  const side = s.vy * nx - s.vx * ny
  const grip = h.grip + (helm ? HELM_GRIP : 0)
  const kept = side * (1 - Math.exp(-(grip + (h.slip - grip) * s.drift) * dt))
  s.vx += ny * kept
  s.vy -= nx * kept
  s.slide = s.drift === 0 ? 0 : s.drift * clamp(side / h.maxSpeed, -1, 1) + 0
  if (!helm) s.charge = s.surge = 0
  else if (drifting) s.charge += Math.max(Math.abs(s.slide) - SLIDES, 0) * dt
  else if (s.charge > 0) {
    // Out of the slide: what it gathered goes along the nose, in a moment and not at once.
    s.surge = Math.min(s.charge / FULL_CHARGE, 1) * PUSH * h.maxSpeed
    s.charge = 0
  }
  if (s.surge > 0) {
    const given = s.surge < 1 ? s.surge : s.surge * (1 - Math.exp(-PUSH_GIVES * dt))
    s.surge -= given
    s.vx += nx * given
    s.vy += ny * given
  }
  const pushed = helm !== null && helm.thrust !== 0
  const beside = helm && !pushed && helm.turn === 0 ? restBeside(s, world.rests) : null
  const held = beside !== null && beside.distance < beside.rest.hold
  // A finger that asks for less than it has lets it glide too.
  const gliding = helm !== null && (!pushed || (way !== undefined && forward > most))
  const glide = Math.exp(-(h.drag + (gliding ? COAST_DRAG * (1 - s.drift) : 0) + (beside && !held ? REST_DRAG : 0)) * dt)
  s.vx *= glide
  s.vy *= glide
  const moving = Math.hypot(s.vx, s.vy)
  if (s.braking > 0 && moving > 0) {
    // Stops at zero and never pushes back.
    const left = Math.max(moving - s.braking * h.brake * dt, 0) / moving
    s.vx *= left
    s.vy *= left
  }
  if (!intent.brake && !s.holding) {
    for (const star of world.stars) {
      const [dx, dy] = [star.x - s.x, star.y - s.y]
      const distance = Math.hypot(dx, dy)
      if (distance >= star.radius || distance < 1) continue
      // Nothing at the rim and nothing at the centre, so it neither tugs nor shakes.
      const near = distance / star.radius
      const pull = (PULL * 4 * near * (1 - near) * dt) / distance
      s.vx += dx * pull
      s.vy += dy * pull
    }
  }
  const top = h.maxSpeed * 1.12 * power
  const now = Math.hypot(s.vx, s.vy)
  if (now > top) {
    s.vx *= top / now
    s.vy *= top / now
  }
  bounce(s, world.bounds, h, events)
  if (parking && intent.target) park(s, intent.target)
  s.drawn = held && bringIn(s, beside)
  // At rest it is really still, or it would never stop costing.
  if (!wanted && !pushed && !parking && !s.drawn && Math.hypot(s.vx, s.vy) < 1.5) s.vx = s.vy = 0
  s.x += s.vx * dt
  s.y += s.vy * dt

  // Lean with the turn, in proportion to the speed it is taken at; lift with the push.
  const accel = ((s.vx - beforeX) * nx + (s.vy - beforeY) * ny) / dt
  const lean = (s.turn / (h.turnRate * (helm ? HELM_TURN : 1))) * h.bank * (0.35 + 0.65 * Math.min(now / (h.maxSpeed * 0.6), 1))
  const lift = clamp(accel / h.thrust, -1, 1) * MAX_LIFT
  s.rollRate += ((lean - s.roll) * LEAN.stiffness - s.rollRate * LEAN.damping) * dt
  s.roll += s.rollRate * dt
  s.pitchRate += ((lift - s.pitch) * LIFT.stiffness - s.pitchRate * LIFT.damping) * dt
  s.pitch += s.pitchRate * dt
}

/** The place it was let go beside takes it, softly; false once it is there. */
function bringIn(s: FlightState, { dx, dy, distance }: { dx: number; dy: number; distance: number }): boolean {
  if (distance < REST_PX && Math.hypot(s.vx, s.vy) < 4) {
    s.vx = s.vy = 0
    return false
  }
  const settle = 1 - Math.exp(-STEP_S * 16)
  const speed = Math.min(distance * 5, REST_SPEED) / Math.max(distance, 0.01)
  s.vx += (dx * speed - s.vx) * settle
  s.vy += (dy * speed - s.vy) * settle
  return true
}

/** The last few px into a place, as if it were moored: no engines, no overshoot. */
function park(s: FlightState, { x, y }: Point) {
  const [dx, dy] = [x - s.x, y - s.y]
  const settle = 1 - Math.exp(-STEP_S * 12)
  s.vx += (dx * 4 - s.vx) * settle
  s.vy += (dy * 4 - s.vy) * settle
  if (Math.hypot(dx, dy) < PARKED_PX && Math.hypot(s.vx, s.vy) < 4) s.vx = s.vy = 0
}

/** The edges are soft: past them a spring pushes back, and the hull shakes with the hit. */
function bounce(s: FlightState, b: Bounds, h: Handling, events: FlightEvent[]) {
  const hit = (edge: number, axis: "x" | "y", out: number, dir: 1 | -1) => {
    const first = !(s.touching & edge)
    if (out <= 0) {
      s.touching &= ~edge
      return
    }
    s.touching |= edge
    const key = axis === "x" ? "vx" : "vy"
    const into = -s[key] * dir
    if (first && into > BUMP_SPEED) {
      const strength = clamp(into / 420, 0.1, 1)
      events.push({
        type: "bump", x: axis === "x" ? s.x - dir * 30 : s.x, y: axis === "y" ? s.y - dir * 30 : s.y,
        nx: axis === "x" ? dir : 0, ny: axis === "y" ? dir : 0, strength,
      })
      s.rollRate += (5 * strength * (axis === "x" ? Math.sin(s.angle) : Math.cos(s.angle)) * dir) / h.mass
      s.pitchRate -= (3.5 * strength) / h.mass
    }
    s[key] += (dir * out * WALL_SPRING - s[key] * WALL_DAMPING) * STEP_S
    if (out > WALL_GIVE && s[key] * dir < 0) s[key] = 0
  }
  hit(1, "x", b.left - s.x, 1)
  hit(2, "x", s.x - b.right, -1)
  hit(4, "y", b.top - s.y, 1)
  hit(8, "y", s.y - b.bottom, -1)
}

/** A shove from outside (a warp, a recoil), in px per second for a ship of mass 1. */
export function kick(s: FlightState, dx: number, dy: number, h: Handling): void {
  s.vx += dx / h.mass
  s.vy += dy / h.mass
  s.pitchRate += Math.min(Math.hypot(dx, dy) / 160, 3) / h.mass
}

/** Nothing left to move: the loop can stop. */
export function isStill(s: FlightState, intent: Intent): boolean {
  return (
    s.vx === 0 && s.vy === 0 && s.surge === 0 && !s.drawn && Math.abs(s.thrust) < 0.01 && Math.abs(s.turn) < 0.01 && Math.abs(s.roll) < 0.004 &&
    Math.abs(s.rollRate) < 0.02 && Math.abs(s.pitch) < 0.004 && Math.abs(s.pitchRate) < 0.02 &&
    !(intent.helm && (intent.helm.thrust || intent.helm.turn)) && (!intent.target || s.holding) &&
    (intent.face === undefined || !intent.exact || Math.abs(shortest(s.angle, intent.face)) < 0.03)
  )
}

/** Turns frame times into whole steps, and says how far between two of them the frame falls. */
export interface Stepper {
  /** Runs the steps this frame owes; returns 0 to 1, the share of the next one already elapsed. */
  advance(frameS: number, step: () => void): number
  reset(): void
}

export function createStepper(): Stepper {
  let owed = 0
  return {
    advance(frameS, step) {
      owed += clamp(frameS, 0, MAX_FRAME_S)
      while (owed >= STEP_S - 1e-9) {
        step()
        owed -= STEP_S
      }
      return clamp(owed / STEP_S, 0, 1)
    },
    reset() {
      owed = 0
    },
  }
}

/** The state to draw between two steps. */
export function between(a: FlightState, b: FlightState, share: number, out: FlightState): FlightState {
  Object.assign(out, b)
  for (const key of ["x", "y", "angle", "roll", "pitch", "thrust"] as const) out[key] = a[key] + (b[key] - a[key]) * share
  return out
}
