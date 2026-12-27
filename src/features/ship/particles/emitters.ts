import type { FlightState } from "../flight/flight"
import type { Pool } from "./particles"

/** A repeatable source of chance: the same flight leaves the same trail. */
export type Chance = () => number

export function createChance(seed = 7): Chance {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** An engine's mouth, in px from the ship's centre, and the way its exhaust leaves it (length 1 or less: shorter when it points at the camera). */
export interface Nozzle {
  x: number
  y: number
  dx: number
  dy: number
}

const spread = (chance: Chance, amount: number) => (chance() - 0.5) * 2 * amount

/** Exhaust per second at full thrust, shared by the engines. */
const EXHAUST_PER_S = 130
/** Dust appears along the way, not over time. */
const DUST_EVERY_PX = 24
const DUST_SPEED = 90

export interface Trail {
  /** Whatever this step of flight leaves behind. `size` is the ship's length in px. */
  step(dt: number, s: FlightState, nozzles: readonly Nozzle[], size: number): void
  brake(s: FlightState, strength: number, size: number): void
  bump(x: number, y: number, nx: number, ny: number, strength: number): void
  /** Lines out of a point, or into it. */
  warp(x: number, y: number, way: "in" | "out"): void
  /** Share of the particles to use, for a slow device. */
  setDensity(share: number): void
}

export function createTrail(pool: Pool, chance: Chance = createChance()): Trail {
  let owed = 0
  let travelled = 0
  let engine = 0
  let density = 1
  return {
    setDensity(share) {
      density = share
    },
    step(dt, s, nozzles, size) {
      const speed = Math.hypot(s.vx, s.vy)
      // More thrust is more exhaust, faster and longer.
      if (s.thrust > 0.04 && nozzles.length > 0) {
        owed += EXHAUST_PER_S * density * s.thrust * dt
        while (owed >= 1) {
          owed--
          const nozzle = nozzles[engine++ % nozzles.length]
          const push = (90 + 210 * s.thrust) * (0.75 + 0.5 * chance())
          const width = size * (nozzles.length > 1 ? 0.05 : 0.085)
          pool.emit(
            "exhaust",
            s.x + nozzle.x + spread(chance, width), s.y + nozzle.y + spread(chance, width),
            nozzle.dx * push + s.vx * 0.35 + spread(chance, 26), nozzle.dy * push + s.vy * 0.35 + spread(chance, 26),
            (0.22 + 0.4 * s.thrust) * (0.6 + 0.6 * chance()),
          )
        }
      }
      if (speed > DUST_SPEED) {
        travelled += speed * density * dt
        while (travelled >= DUST_EVERY_PX) {
          travelled -= DUST_EVERY_PX
          const [ux, uy] = [s.vx / speed, s.vy / speed]
          const ahead = size * (0.55 + 0.35 * chance())
          const across = spread(chance, size * 0.5)
          pool.emit("dust", s.x + ux * ahead - uy * across, s.y + uy * ahead + ux * across, 0, 0, 0.45 + 0.45 * chance())
        }
      }
    },
    brake(s, strength, size) {
      const speed = Math.hypot(s.vx, s.vy) || 1
      const [ux, uy] = [s.vx / speed, s.vy / speed]
      const count = Math.round((6 + 12 * strength) * density)
      for (let i = 0; i < count; i++) {
        // From both sides of the nose, ahead and outward.
        const side = i % 2 ? 1 : -1
        const out = (50 + 70 * chance()) * side
        const push = speed * 0.8 + 60 + 90 * chance()
        pool.emit(
          "puff",
          s.x + ux * size * 0.36 - uy * side * size * 0.16, s.y + uy * size * 0.36 + ux * side * size * 0.16,
          ux * push - uy * out, uy * push + ux * out, 0.3 + 0.35 * chance(),
        )
      }
    },
    bump(x, y, nx, ny, strength) {
      const count = Math.round((6 + 16 * strength) * density)
      for (let i = 0; i < count; i++) {
        const angle = Math.atan2(ny, nx) + spread(chance, 1.25)
        const push = (110 + 240 * chance()) * (0.5 + strength)
        pool.emit("spark", x, y, Math.cos(angle) * push, Math.sin(angle) * push, 0.22 + 0.38 * chance())
      }
    },
    warp(x, y, way) {
      const count = Math.round(64 * density)
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + spread(chance, 0.08)
        const [c, s] = [Math.cos(angle), Math.sin(angle)]
        if (way === "out") {
          const push = 260 + 520 * chance()
          pool.emit("streak", x + c * 14, y + s * 14, c * push, s * push, 0.3 + 0.4 * chance())
        } else {
          // Placed so that each one reaches the point as it dies.
          const life = 0.28 + 0.26 * chance()
          const from = 90 + 130 * chance()
          const drag = 1.4
          const push = (from * drag) / (1 - Math.exp(-drag * life))
          pool.emit("streak", x + c * from, y + s * from, -c * push, -s * push, life)
        }
      }
    },
  }
}
