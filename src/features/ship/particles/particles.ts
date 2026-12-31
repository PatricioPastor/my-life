import { rgba } from "@/shared/lib/color"
import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { PAINTS, type PaintId } from "../looks/paints"
import { DEFAULT_TRAIL, flameOf, TRAILS, type TrailId } from "../looks/trails"
import { mix } from "../solid/tones"
import { lineId, PARTICLE_GLYPHS, TINTS, TRAIL_SLOTS, type TrailSlot } from "./alphabet"
import { FIGURES, PIXEL, type Draw, type FigureKind, type Grain } from "./figures"

export { lineGlyph, PARTICLE_GLYPHS, TRAIL_SLOTS, type TrailSlot } from "./alphabet"

/** What a particle came from. Each kind has its own characters and cools down its own way. */
const PLAIN = ["exhaust", "puff", "spark", "dust", "mote", "ring", "flash"] as const
export type ParticleKind = (typeof PLAIN)[number] | FigureKind
export const KINDS: readonly ParticleKind[] = [...PLAIN, ...(Object.keys(FIGURES) as FigureKind[])]

interface Look {
  /** From birth to death. An empty string is drawn as the line its own movement draws, or across it with `across`. */
  glyphs: readonly string[]
  across?: boolean
  tones: readonly TrailSlot[]
  /** Share of the speed lost per second. */
  drag: number
}

/** The colours of a paint and its trail for each of the slots, in the same order. */
export function trailTones(paint: PaintId, trail: TrailId = DEFAULT_TRAIL): readonly string[] {
  const [hot, warm, cool, cold] = flameOf(paint, trail)
  const { tints, flame } = TRAILS[trail]
  // The paint's own goes out in the shadow of the hull, and its puffs are of the hull's light.
  const puff = flame ? mix(warm, hot, 0.4) : PAINTS[paint].hull
  const gone = flame ? mix(PALETTE.void, cold, 0.55) : mix(PAINTS[paint].shadow, cold, 0.35)
  return [
    hot, warm, cool, cold, gone, rgba(puff, 0.8), rgba(puff, 0.5), rgba(puff, 0.28),
    PALETTE.ink, NEBULA.ice, NEBULA.cyan, NEBULA.hot, SKY_DIM, ...TINTS.map((_, i) => tints[i] ?? cool),
  ]
}
const SKY_DIM = "#4d4a7a"
const TINT_GROUND = 0.8

/**
 * What is under the characters of a flame and of a shot: a block of its next colour, so it burns over a galaxy as over
 * the void. Its last ember, a puff and the sky's own are only characters. A form of its own lies on its same colour, a little darker.
 */
export function trailGrounds(paint: PaintId, trail: TrailId = DEFAULT_TRAIL): readonly (string | undefined)[] {
  const [, warm, cool, cold] = flameOf(paint, trail)
  const under: Partial<Record<TrailSlot, string>> = {
    hot: warm, warm: cool, cool: cold, cold: mix(PALETTE.void, cold, 0.5),
  }
  const { tints } = TRAILS[trail]
  return TRAIL_SLOTS.map((slot) => {
    const tint = TINTS.indexOf(slot)
    if (tint < 0) return under[slot]
    return mix(PALETTE.void, tints[tint] ?? cool, TINT_GROUND)
  })
}

const LOOKS: Record<(typeof PLAIN)[number], Look> = {
  exhaust: { glyphs: ["@", "#", "#", "*", "*", "+", ":", "."], tones: ["hot", "hot", "warm", "warm", "cool", "cool", "cold", "cold", "gone"], drag: 2.6 },
  puff: { glyphs: ["o", "o", ":", "."], tones: ["puff", "puff thin", "puff last"], drag: 4.2 },
  spark: { glyphs: [""], tones: ["hot", "warm", "cool", "cold"], drag: 3 },
  dust: { glyphs: [".", "+", ".", "."], tones: ["sky dim", "sky ice", "sky cyan", "sky dim"], drag: 2.4 },
  // Shaken off its place, it comes back to it, and is a star of the sky again.
  mote: { glyphs: ["*", "+", "+", ".", ".", "."], tones: ["sky white", "sky ice", "sky ice", "sky cyan", "sky ice", "sky white"], drag: 7 },
  ring: { glyphs: [""], across: true, tones: ["sky white", "sky cyan", "sky ice", "sky ice", "sky pink", "sky dim"], drag: 2.6 },
  flash: { glyphs: ["#", "*", "+"], tones: ["hot", "warm"], drag: 1 },
}
/** The same for those with a form of their own, which says the rest. */
const FIGURE_DRAG: Record<FigureKind, number> = { lick: 2.2, crystal: 3.4, slice: 1.4, bubble: 2.6, star: 3, pixel: 2.4, strand: 1.4 }

export interface Pool {
  readonly capacity: number
  readonly alive: number
  /**
   * Adds one. When the pool is full, the oldest gives its place. `own` and `span` are for those with a form: what makes it
   * differ from the others, and how large the ship is (see Grain).
   */
  emit(kind: ParticleKind, x: number, y: number, vx: number, vy: number, life: number, own?: number, span?: number): void
  /** One step of `dt` seconds. `ship` pushes the dust aside; null when it is not flying. */
  step(dt: number, ship: { x: number; y: number; speed: number } | null): void
  /** Every live one, with its character and tone (indexes into PARTICLE_GLYPHS and TRAIL_SLOTS). */
  each(draw: Draw): void
  /** The sky moved under them: they go with it. */
  slide(dx: number, dy: number): void
  clear(): void
}

const PLAINS: readonly Look[] = PLAIN.map((kind) => LOOKS[kind])
const DRAWN = Object.values(FIGURES)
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
  const [x, y, vx, vy, age, life, homeX, homeY, own, span] = Array.from({ length: 10 }, () => new Float32Array(capacity))
  const kind = new Uint8Array(capacity)
  let next = 0
  let alive = 0
  const glyphIds = PLAINS.map((look) => look.glyphs.map((g) => PARTICLE_GLYPHS.indexOf(g)))
  const toneIds = PLAINS.map((look) => look.tones.map((t) => TRAIL_SLOTS.indexOf(t)))
  const drags = [...PLAINS.map((look) => look.drag), ...(Object.keys(FIGURES) as FigureKind[]).map((k) => FIGURE_DRAG[k])]
  const across = PLAINS.map((look) => look.across === true)
  const [EXHAUST, DUST, MOTE, PIXELS] = (["exhaust", "dust", "mote", "pixel"] as const).map((k) => KINDS.indexOf(k))
  /** How far the sky has gone: the grid of the squares is fixed to it. */
  let [gridX, gridY] = [0, 0]
  const grain: Grain = { x: 0, y: 0, ux: 1, uy: 0, share: 0, own: 0, span: 1 }
  /** One with a form of its own. */
  function figure(i: number, share: number, draw: Draw) {
    const speed = Math.hypot(vx[i], vy[i])
    grain.x = x[i]
    grain.y = y[i]
    grain.ux = speed > 0 ? vx[i] / speed : 1
    grain.uy = speed > 0 ? vy[i] / speed : 0
    grain.share = share
    grain.own = own[i]
    grain.span = span[i]
    if (kind[i] === PIXELS) {
      const [w, h] = [PIXEL.w * Math.min(span[i], 1), PIXEL.h * Math.min(span[i], 1)]
      grain.x = Math.round((x[i] - gridX) / w) * w + gridX
      grain.y = Math.round((y[i] - gridY) / h) * h + gridY
    }
    DRAWN[kind[i] - PLAIN.length](grain, draw)
  }
  return {
    capacity,
    get alive() {
      return alive
    },
    emit(which, px, py, pvx, pvy, seconds, mine = 0, large = 1) {
      if (life[next] === 0) alive++
      x[next] = homeX[next] = px
      y[next] = homeY[next] = py
      vx[next] = pvx
      vy[next] = pvy
      age[next] = 0
      life[next] = Math.max(seconds, 0.01)
      kind[next] = KINDS.indexOf(which)
      own[next] = mine
      span[next] = large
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
        if (kind[i] >= PLAIN.length) {
          figure(i, share, draw)
          continue
        }
        const glyph = at(glyphIds[kind[i]], share)
        if (kind[i] === EXHAUST && share > 0.04 && share < DRAGS) {
          // A flame is longer than one character: it drags its next colour behind.
          const [bx, by] = [x[i] - vx[i] * DRAG_S, y[i] - vy[i] * DRAG_S]
          if (Math.abs(bx - x[i]) + Math.abs(by - y[i]) > 2) draw(bx, by, at(glyphIds[EXHAUST], share + 0.12), at(toneIds[EXHAUST], share + 0.12))
        }
        const line = glyph >= 0 ? glyph : across[kind[i]] ? lineId(-vy[i], vx[i]) : lineId(vx[i], vy[i])
        draw(x[i], y[i], line, at(toneIds[kind[i]], share))
      }
    },
    slide(dx, dy) {
      gridX += dx
      gridY += dy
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
