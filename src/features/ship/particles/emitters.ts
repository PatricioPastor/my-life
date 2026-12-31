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
const RETRO_PER_S = 70
/** Dust appears along the way, not over time. */
const DUST_EVERY_PX = 24
/** Boosted the exhaust is this much more, faster and longer, and one of so many is a spark. */
const BOOSTED = { more: 0.35, faster: 0.45, longer: 0.3, sparks: 3 }
/** Sparks per second of a drift at its fullest. Slower than the least it throws none. */
const SLIDE_PER_S = 110
const LEAST_SLIDE = 0.1
const DUST_SPEED = 90

export interface Trail {
  /** Whatever this step of flight leaves behind. `size` is the ship's length in px. */
  step(dt: number, s: FlightState, nozzles: readonly Nozzle[], size: number): void
  brake(s: FlightState, strength: number, size: number): void
  bump(x: number, y: number, nx: number, ny: number, strength: number): void
  /** The nose lights up: a shot left it, along (dx, dy). */
  muzzle(s: FlightState, x: number, y: number, dx: number, dy: number): void
  /** Share of the particles to use, for a slow device. */
  setDensity(share: number): void
}

export function createTrail(pool: Pool, chance: Chance = createChance()): Trail {
  let owed = 0
  let slid = 0
  let travelled = 0
  let engine = 0
  let density = 1
  return {
    setDensity(share) {
      density = share
    },
    step(dt, s, nozzles, size) {
      const speed = Math.hypot(s.vx, s.vy)
      const { more, faster, longer, sparks } = BOOSTED
      // More thrust is more exhaust, faster and longer.
      if (s.thrust > 0.04 && nozzles.length > 0) {
        owed += EXHAUST_PER_S * density * s.thrust * (1 + more * s.boost) * dt
        while (owed >= 1) {
          owed--
          const nozzle = nozzles[engine++ % nozzles.length]
          // Seen close, it is as much longer as the ship is.
          const push = (90 + 210 * s.thrust) * (0.75 + 0.5 * chance()) * Math.max(size / 160, 1) * (1 + faster * s.boost)
          const width = size * (nozzles.length > 1 ? 0.05 : 0.085)
          pool.emit(
            s.boost > 0.5 && engine % sparks === 0 ? "spark" : "exhaust",
            s.x + nozzle.x + spread(chance, width), s.y + nozzle.y + spread(chance, width),
            nozzle.dx * push + s.vx * 0.35 + spread(chance, 26), nozzle.dy * push + s.vy * 0.35 + spread(chance, 26),
            (0.22 + 0.4 * s.thrust) * (0.6 + 0.6 * chance()) * (1 + longer * s.boost),
          )
        }
      }
      // In reverse the push comes out of both sides of the nose.
      if (s.thrust < -0.04) {
        owed += RETRO_PER_S * density * -s.thrust * dt
        while (owed >= 1) {
          owed--
          const [nx, ny, side] = [Math.cos(s.angle), Math.sin(s.angle), engine++ % 2 ? 1 : -1]
          const [on, out] = [90 + 90 * chance(), side * (40 + 50 * chance())]
          pool.emit(
            "puff", s.x + nx * size * 0.38 - ny * side * size * 0.17, s.y + ny * size * 0.38 + nx * side * size * 0.17,
            s.vx + nx * on - ny * out, s.vy + ny * on + nx * out, 0.18 + 0.2 * chance(),
          )
        }
      }
      // A drift scrapes the side it slides to, all along the hull, and throws what it scrapes out and on.
      const slide = Math.abs(s.slide)
      if (slide > LEAST_SLIDE) {
        slid += SLIDE_PER_S * density * slide * slide * dt
        while (slid >= 1) {
          slid--
          const [nx, ny, side] = [Math.cos(s.angle), Math.sin(s.angle), Math.sign(s.slide)]
          const [along, out] = [size * (0.2 - 0.6 * chance()), side * size * (0.2 + 0.08 * chance())]
          const [on, off] = [-30 - 90 * chance(), side * (60 + 170 * slide * chance())]
          pool.emit(
            chance() < 0.7 ? "spark" : "puff", s.x + nx * along - ny * out, s.y + ny * along + nx * out,
            s.vx * 0.5 + nx * on - ny * off, s.vy * 0.5 + ny * on + nx * off, 0.16 + 0.34 * slide * (0.5 + 0.5 * chance()),
          )
        }
      } else slid = 0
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
    muzzle(s, x, y, dx, dy) {
      const count = Math.round(5 * density)
      for (let i = 0; i < count; i++) {
        const [on, aside] = [30 + 130 * chance(), spread(chance, 80)]
        pool.emit("flash", x, y, s.vx + dx * on - dy * aside, s.vy + dy * on + dx * aside, 0.05 + 0.06 * chance())
      }
    },
  }
}
