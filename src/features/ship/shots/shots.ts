import type { Point } from "../flight/flight"
import type { Chance } from "../particles/emitters"
import { lineGlyph, PARTICLE_GLYPHS, TRAIL_SLOTS, type Pool } from "../particles/particles"
import type { Gun } from "./gun"

/** Something that answers when a shot reaches it: a star, the memory star, the planet, a portal. */
export interface Bell extends Point {
  id: string
  radius: number
}

/** What there is to shoot at. All of it is for play: nothing here opens or closes, and only a rock breaks. */
export interface Range {
  bells(): readonly Bell[]
  /** A shot is going to fly from one point to another in `seconds`: the dust parts; answers with the loose stars beside its way. */
  part(from: Point, to: Point, seconds: number): readonly Point[]
  rang(bell: Bell): void
  /** A shot is at a point, flying at a speed: whether something there took it. */
  hit?(x: number, y: number, vx: number, vy: number): boolean
}

/** Where a shot leaves, which way (length 1), and the speed the ship lends it. */
export interface Muzzle extends Point {
  dx: number
  dy: number
  vx: number
  vy: number
}

export interface Shots {
  readonly alive: number
  fire(gun: Gun, from: Muzzle, range: Range | null, reach?: number): void
  step(dt: number): void
  each(draw: (x: number, y: number, glyph: number, tone: number) => void): void
  /** The sky moved under them. */
  slide(dx: number, dy: number): void
  clear(): void
}

export const SHOTS = 16
/** The characters behind the head, and how far apart. */
const TAIL = 7
const TAIL_PX = 6
const HEAD = TRAIL_SLOTS.indexOf("hot")
const TAILS = (["hot", "warm", "warm", "cool", "cool", "cold", "cold"] as const).map((slot) => TRAIL_SLOTS.indexOf(slot))
/** Loose stars a shot shakes at most, and the px of its way for each grain of dust. */
const LOOSE = 10
const DUST_EVERY_PX = 42
const RING_GLYPHS = 22

interface Shot {
  life: number
  age: number
  x: number
  y: number
  vx: number
  vy: number
  glyph: number
  line: number
  wide: number
  travelled: number
  dusted: number
  range: Range | null
  /** What it was fired from inside of, which it does not ring. */
  under: ReadonlySet<string>
  loose: { at: number; x: number; y: number }[]
}

/** How far along a line a circle starts; null when the line misses it. */
function meets(from: Point, ux: number, uy: number, { x, y, radius }: Bell): number | null {
  const [dx, dy] = [x - from.x, y - from.y]
  const along = dx * ux + dy * uy
  const aside = Math.abs(dx * uy - dy * ux)
  return along <= 0 || aside >= radius ? null : along - Math.sqrt(radius * radius - aside * aside)
}

export function createShots(pool: Pool, chance: Chance): Shots {
  const shots: Shot[] = Array.from({ length: SHOTS }, () => ({
    life: 0, age: 0, x: 0, y: 0, vx: 0, vy: 0, glyph: 0, line: 0, wide: 0, travelled: 0, dusted: 0, range: null, under: new Set<string>(), loose: [],
  }))
  let next = 0
  let alive = 0
  const spread = (amount: number) => (chance() - 0.5) * 2 * amount

  function end(shot: Shot) {
    shot.life = 0
    shot.range = null
    shot.loose.length = 0
    alive--
  }

  /** A ring of characters that opens round what was reached, and the shot in sparks. */
  function ring(shot: Shot, bell: Bell) {
    for (let i = 0; i < RING_GLYPHS; i++) {
      const angle = (i / RING_GLYPHS) * Math.PI * 2
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      pool.emit("ring", bell.x + c * bell.radius, bell.y + s * bell.radius, c * 150, s * 150, 0.55)
    }
    sparks(shot, Math.atan2(shot.y - bell.y, shot.x - bell.x))
    shot.range?.rang(bell)
  }
  function sparks({ x, y }: Shot, back: number) {
    for (let i = 0; i < 7; i++) {
      const angle = back + spread(0.9)
      const push = 90 + 170 * chance()
      pool.emit("spark", x, y, Math.cos(angle) * push, Math.sin(angle) * push, 0.2 + 0.2 * chance())
    }
  }

  /** Off its way to both sides, forward with the shot, and back to where it was. */
  function shake(x: number, y: number, shot: Shot, speed: number, push: number) {
    const [ux, uy] = [shot.vx / speed, shot.vy / speed]
    const aside = (x - shot.x) * -uy + (y - shot.y) * ux
    const side = (aside >= 0 ? 1 : -1) * push * (0.7 + 0.6 * chance())
    const on = push * (0.35 + 0.5 * chance())
    pool.emit("mote", x, y, ux * on - uy * side, uy * on + ux * side, 1 + 0.15 * chance())
  }

  return {
    get alive() {
      return alive
    },
    fire(gun, from, range, reach = Infinity) {
      const shot = shots[next]
      next = (next + 1) % SHOTS
      if (shot.life > 0) end(shot)
      alive++
      const [vx, vy] = [from.dx * gun.speed + from.vx, from.dy * gun.speed + from.vy]
      const speed = Math.hypot(vx, vy) || 1
      const life = Math.min(gun.life, reach / speed)
      Object.assign(shot, {
        x: from.x, y: from.y, vx, vy, age: 0, life, travelled: 0, dusted: DUST_EVERY_PX * chance(), range,
        glyph: PARTICLE_GLYPHS.indexOf(gun.glyph), line: PARTICLE_GLYPHS.indexOf(lineGlyph(vx, vy)), wide: gun.wide,
      })
      if (!range) return
      const [ux, uy] = [vx / speed, vy / speed]
      const bells = range.bells()
      shot.under = new Set(bells.filter((b) => Math.hypot(b.x - from.x, b.y - from.y) < b.radius).map((b) => b.id))
      let far = speed * life
      for (const bell of bells) if (!shot.under.has(bell.id)) far = Math.min(far, meets(from, ux, uy, bell) ?? far)
      const loose = range.part(from, { x: from.x + ux * far, y: from.y + uy * far }, far / speed)
      for (let i = 0; i < Math.min(loose.length, LOOSE); i++) {
        const { x, y } = loose[i]
        shot.loose.push({ at: (x - from.x) * ux + (y - from.y) * uy, x, y })
      }
    },
    step(dt) {
      if (alive === 0) return
      for (const shot of shots) {
        if (shot.life === 0) continue
        shot.age += dt
        if (shot.age >= shot.life) {
          end(shot)
          continue
        }
        const speed = Math.hypot(shot.vx, shot.vy) || 1
        shot.x += shot.vx * dt
        shot.y += shot.vy * dt
        shot.travelled += speed * dt
        for (let i = shot.loose.length - 1; i >= 0; i--) {
          const { at, x, y } = shot.loose[i]
          if (at > shot.travelled) continue
          shake(x, y, shot, speed, 330)
          shot.loose.splice(i, 1)
        }
        while (shot.travelled - shot.dusted > DUST_EVERY_PX) {
          shot.dusted += DUST_EVERY_PX
          const aside = spread(9)
          shake(shot.x - (shot.vy / speed) * aside, shot.y + (shot.vx / speed) * aside, shot, speed, 210)
        }
        if (shot.range?.hit?.(shot.x, shot.y, shot.vx, shot.vy)) {
          sparks(shot, Math.atan2(-shot.vy, -shot.vx))
          end(shot)
          continue
        }
        for (const bell of shot.range?.bells() ?? []) {
          if (shot.under.has(bell.id) || Math.hypot(bell.x - shot.x, bell.y - shot.y) >= bell.radius) continue
          ring(shot, bell)
          end(shot)
          break
        }
      }
    },
    each(draw) {
      if (alive === 0) return
      for (const { life, age, x, y, vx, vy, glyph, line, wide, travelled } of shots) {
        if (life === 0) continue
        const speed = Math.hypot(vx, vy) || 1
        const left = 1 - age / life
        for (let i = TAIL; i >= 1; i--) {
          const back = i * TAIL_PX
          // It grows out of the nose, and its tail goes first.
          if (back > travelled || left < i * 0.07) continue
          draw(x - (vx / speed) * back, y - (vy / speed) * back, line, TAILS[i - 1])
        }
        if (wide > 0 && travelled > TAIL_PX) {
          const [bx, by, ax, ay] = [x - (vx / speed) * TAIL_PX, y - (vy / speed) * TAIL_PX, (-vy / speed) * wide, (vx / speed) * wide]
          draw(bx + ax, by + ay, line, TAILS[1])
          draw(bx - ax, by - ay, line, TAILS[1])
        }
        draw(x, y, glyph, HEAD)
      }
    },
    slide(dx, dy) {
      if (alive === 0) return
      for (const shot of shots) {
        shot.x += dx
        shot.y += dy
        for (const star of shot.loose) {
          star.x += dx
          star.y += dy
        }
      }
    },
    clear() {
      for (const shot of shots) if (shot.life > 0) end(shot)
    },
  }
}
