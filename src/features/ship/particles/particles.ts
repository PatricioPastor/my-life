import { rgba } from "@/shared/lib/color"
import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { PAINTS, type PaintId } from "../looks/paints"
import { mix } from "../solid/tones"

/** What a particle came from. Each kind has its own characters and cools down its own way. */
export const KINDS = ["exhaust", "puff", "spark", "dust", "mote", "ring", "flash"] as const
export type ParticleKind = (typeof KINDS)[number]

interface Look {
  /** From birth to death. An empty string is drawn as the line its own movement draws, or across it with `across`. */
  glyphs: readonly string[]
  across?: boolean
  tones: readonly TrailSlot[]
  /** Share of the speed lost per second. */
  drag: number
}

/**
 * The tones of everything that flies, by what they are for. The ship's own, from the mouth of an engine to nothing, follow
 * its paint; what it stirs in the sky (dust, loose stars, a star that rings) keeps the colours of the sky.
 */
export const TRAIL_SLOTS = [
  "hot", "warm", "cool", "cold", "gone", "puff", "puff thin", "puff last", "sky white", "sky ice", "sky cyan", "sky pink", "sky dim",
] as const
export type TrailSlot = (typeof TRAIL_SLOTS)[number]

/** The colours of a paint for each of them, in the same order. */
export function trailTones(id: PaintId): readonly string[] {
  const { trail: [hot, warm, cool, cold], shadow, hull } = PAINTS[id]
  return [
    hot, warm, cool, cold, mix(shadow, cold, 0.35), rgba(hull, 0.8), rgba(hull, 0.5), rgba(hull, 0.28),
    PALETTE.ink, NEBULA.ice, NEBULA.cyan, NEBULA.hot, SKY_DIM,
  ]
}
const SKY_DIM = "#4d4a7a"

/**
 * What is under the characters of a flame and of a shot: a block of its next colour, so it burns over a galaxy as over
 * the void. Its last ember, a puff and the sky's own are only characters.
 */
export function trailGrounds(id: PaintId): readonly (string | undefined)[] {
  const { trail: [, warm, cool, cold] } = PAINTS[id]
  const under: Partial<Record<TrailSlot, string>> = {
    hot: warm, warm: cool, cool: cold, cold: mix(PALETTE.void, cold, 0.5),
  }
  return TRAIL_SLOTS.map((slot) => under[slot])
}

const LOOKS: Record<ParticleKind, Look> = {
  exhaust: { glyphs: ["@", "#", "#", "*", "*", "+", ":", "."], tones: ["hot", "hot", "warm", "warm", "cool", "cool", "cold", "cold", "gone"], drag: 2.6 },
  puff: { glyphs: ["o", "o", ":", "."], tones: ["puff", "puff thin", "puff last"], drag: 4.2 },
  spark: { glyphs: [""], tones: ["hot", "warm", "cool", "cold"], drag: 3 },
  dust: { glyphs: [".", "+", ".", "."], tones: ["sky dim", "sky ice", "sky cyan", "sky dim"], drag: 2.4 },
  // Shaken off its place, it comes back to it, and is a star of the sky again.
  mote: { glyphs: ["*", "+", "+", ".", ".", "."], tones: ["sky white", "sky ice", "sky ice", "sky cyan", "sky ice", "sky white"], drag: 7 },
  ring: { glyphs: [""], across: true, tones: ["sky white", "sky cyan", "sky ice", "sky ice", "sky pink", "sky dim"], drag: 2.6 },
  flash: { glyphs: ["#", "*", "+"], tones: ["hot", "warm"], drag: 1 },
}
/** The other characters of a shot (shots/gun.ts). */
const SHOT_GLYPHS = ["@", "=", "o"]
/** Drawn along a movement, by its direction. */
const LINES = ["-", "\\", "|", "/"] as const

export const PARTICLE_GLYPHS: readonly string[] = [...new Set([...KINDS.flatMap((k) => LOOKS[k].glyphs), ...SHOT_GLYPHS, ...LINES])].filter(Boolean)

/** The character that runs along (vx, vy) on the screen. */
export function lineGlyph(vx: number, vy: number): string {
  const turn = Math.round(Math.atan2(vy, vx) / (Math.PI / 4))
  return LINES[((turn % 4) + 4) % 4]
}

export interface Pool {
  readonly capacity: number
  readonly alive: number
  /** Adds one. When the pool is full, the oldest gives its place. */
  emit(kind: ParticleKind, x: number, y: number, vx: number, vy: number, life: number): void
  /** One step of `dt` seconds. `ship` pushes the dust aside; null when it is not flying. */
  step(dt: number, ship: { x: number; y: number; speed: number } | null): void
  /** Every live one, with its character and tone (indexes into PARTICLE_GLYPHS and TRAIL_SLOTS). */
  each(draw: (x: number, y: number, glyph: number, tone: number) => void): void
  /** The sky moved under them: they go with it. */
  slide(dx: number, dy: number): void
  clear(): void
}

const at = <T,>(list: readonly T[], share: number) => list[Math.min(Math.floor(share * list.length), list.length - 1)]
/** How far the ship's passing reaches the dust. */
const WAKE_PX = 74
const WAKE_PUSH = 1500
/** What a flame drags behind it is where it was this many seconds before. */
const DRAG_S = 0.03
/** Only while it burns hot: later it is sparks, each on its own. */
const DRAGS = 0.4
/** How hard a mote is called back to its place. */
const HOMING = 26

/** A fixed number of particles, allocated once. */
export function createPool(capacity: number): Pool {
  const [x, y, vx, vy, age, life, homeX, homeY] = Array.from({ length: 8 }, () => new Float32Array(capacity))
  const kind = new Uint8Array(capacity)
  let next = 0
  let alive = 0
  const glyphIds = KINDS.map((k) => LOOKS[k].glyphs.map((g) => PARTICLE_GLYPHS.indexOf(g)))
  const toneIds = KINDS.map((k) => LOOKS[k].tones.map((t) => TRAIL_SLOTS.indexOf(t)))
  const lineIds = new Map(LINES.map((g) => [g as string, PARTICLE_GLYPHS.indexOf(g)]))
  const drags = KINDS.map((k) => LOOKS[k].drag)
  const across = KINDS.map((k) => LOOKS[k].across === true)
  const [EXHAUST, DUST, MOTE] = [KINDS.indexOf("exhaust"), KINDS.indexOf("dust"), KINDS.indexOf("mote")]
  return {
    capacity,
    get alive() {
      return alive
    },
    emit(which, px, py, pvx, pvy, seconds) {
      if (life[next] === 0) alive++
      x[next] = homeX[next] = px
      y[next] = homeY[next] = py
      vx[next] = pvx
      vy[next] = pvy
      age[next] = 0
      life[next] = Math.max(seconds, 0.01)
      kind[next] = KINDS.indexOf(which)
      next = (next + 1) % capacity
    },
    step(dt, ship) {
      if (alive === 0) return
      for (let i = 0; i < capacity; i++) {
        if (life[i] === 0) continue
        age[i] += dt
        if (age[i] >= life[i]) {
          life[i] = 0
          alive--
          continue
        }
        if (ship && kind[i] === DUST) {
          const [dx, dy] = [x[i] - ship.x, y[i] - ship.y]
          const distance = Math.hypot(dx, dy)
          if (distance < WAKE_PX && distance > 0.5) {
            const push = (WAKE_PUSH * (1 - distance / WAKE_PX) * ship.speed * dt) / distance
            vx[i] += dx * push
            vy[i] += dy * push
          }
        }
        if (kind[i] === MOTE) {
          vx[i] += (homeX[i] - x[i]) * HOMING * dt
          vy[i] += (homeY[i] - y[i]) * HOMING * dt
        }
        const kept = Math.exp(-drags[kind[i]] * dt)
        vx[i] *= kept
        vy[i] *= kept
        x[i] += vx[i] * dt
        y[i] += vy[i] * dt
      }
    },
    each(draw) {
      if (alive === 0) return
      for (let i = 0; i < capacity; i++) {
        if (life[i] === 0) continue
        const share = age[i] / life[i]
        const glyph = at(glyphIds[kind[i]], share)
        if (kind[i] === EXHAUST && share > 0.04 && share < DRAGS) {
          // A flame is longer than one character: it drags its next colour behind.
          const [bx, by] = [x[i] - vx[i] * DRAG_S, y[i] - vy[i] * DRAG_S]
          if (Math.abs(bx - x[i]) + Math.abs(by - y[i]) > 2) draw(bx, by, at(glyphIds[EXHAUST], share + 0.12), at(toneIds[EXHAUST], share + 0.12))
        }
        const line = across[kind[i]] ? lineGlyph(-vy[i], vx[i]) : lineGlyph(vx[i], vy[i])
        draw(x[i], y[i], glyph < 0 ? lineIds.get(line)! : glyph, at(toneIds[kind[i]], share))
      }
    },
    slide(dx, dy) {
      if (alive === 0) return
      for (let i = 0; i < capacity; i++) {
        x[i] += dx
        y[i] += dy
        homeX[i] += dx
        homeY[i] += dy
      }
    },
    clear() {
      life.fill(0)
      alive = 0
      next = 0
    },
  }
}
