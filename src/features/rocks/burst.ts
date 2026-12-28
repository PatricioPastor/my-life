import { createChance } from "@/features/ship/particles/emitters"
import { lineGlyph } from "@/features/ship/particles/particles"
import { createHang, type FormId } from "./forms"
import { hueTone, rockGlyph, splitTone, whiteTone } from "./looks"

/** One character of the rock when it opened: where it was from the centre (px), how near a crack (0 on it), and on which side of the first one. */
export interface Shard {
  x: number
  y: number
  glyph: number
  tone: number
  crack: number
  side: number
}

/** `cut` is a rock that splits, `chips` what a hit takes off it, and `calm` how one goes with less motion. */
export type BurstForm = FormId | "cut" | "chips" | "calm"

export interface BurstSeed {
  form: BurstForm
  shards: readonly Shard[]
  radius: number
  /** Size of a character. */
  cell: { w: number; h: number }
  /** The way of the shot on the screen, and the way its first vein parts it. */
  along: number
  turn: number
  seed: number
}

export interface Burst {
  readonly alive: boolean
  /** Nothing is ever drawn farther than this from the centre, in px. */
  readonly reach: number
  readonly times: { hang: readonly [number, number]; end: number }
  /** Seconds since it began. */
  readonly age: number
  begin(seed: BurstSeed): void
  step(dt: number): void
  each(draw: (x: number, y: number, glyph: number, tone: number) => void): void
  /** 0 is all of it; 1 and 2, less and less. */
  setQuality(level: number): void
  clear(): void
}

export const SHARDS = 340
const TAU = Math.PI * 2
/** It opens along its veins, and one after another its characters leave: those beside a crack first. Seconds. */
const PARTS_S = 0.42
const LEAVES = 0.24
const LEAVES_FOR = 0.3
const FLIES_S = 0.62
/** Then they hang, and fall in, the nearest to the middle first. */
const FALLS_FOR = 0.34
const FALL_S = 0.52
const RING_S = 0.85
interface Pace { falls: number; end: number }
const paceOf = (form: BurstForm): Pace => {
  if (form === "chips") return { falls: 0, end: 0.42 }
  if (form === "calm") return { falls: 0, end: 0.5 }
  const falls = form === "cut" ? 1.05 : form === "cubo" ? 2.1 : 1.45
  return { falls, end: falls + FALLS_FOR + FALL_S + RING_S }
}

const glyphs = (list: string) => [...list].map(rockGlyph)
const [CORE, SPLINTERS, DOT, COLON, STAR, PLUS, UP, SIDE] = [
  glyphs("#@%*"), glyphs("<>^vx+"), rockGlyph("."), rockGlyph(":"), rockGlyph("*"), rockGlyph("+"), rockGlyph("|"), rockGlyph("-"),
]
const LINES = ["-", "\\", "|", "/"].map(rockGlyph)
/** The line that runs along an angle. */
const lineAt = (angle: number) => LINES[(((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4)]
/** How far each side of the rock moves away from its first vein, in radii. */
const GAP = 0.36
/** How many characters each form needs to be read, for a reach of 54 px. A small rock draws some of its own again. */
const NEEDS: Record<FormId, number> = { flor: 260, galaxia: 230, prisma: 230, orbitas: 240, cubo: 360 }
const SPARKS = 9
const RAYS = 8
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export function createBurst(): Burst {
  const field = () => new Float32Array(SHARDS)
  const [homeX, homeY, crack, side, share, luck] = [field(), field(), field(), field(), field(), field()]
  const glyph = new Uint8Array(SHARDS)
  const tone = new Uint8Array(SHARDS)
  const order = new Uint16Array(SHARDS)
  const hang = createHang()
  const rays = Array.from({ length: RAYS }, () => ({ angle: 0, reach: 0, late: 0 }))
  const sparks = Array.from({ length: SPARKS }, () => ({ x: 0, y: 0, at: 0, lasts: 0, hue: 0, large: false }))
  let count = 0
  let form: BurstForm = "flor"
  let age = 0
  let alive = false
  let quality = 0
  let radius = 20
  let cell = { w: 4, h: 5 }
  let along = 0
  let turn = 0
  let pace = paceOf("flor")
  let reach = 40
  /** How far its forms go, and how many times each character is drawn along them. */
  let wide = 40
  let copies = 1

  /** How far a form has turned: quickly while it opens, hardly at all while it hangs, and away as it falls. */
  const turned = () => {
    const falling = Math.max(age - pace.falls, 0)
    return 0.8 * (1 - Math.exp(-age / 0.3)) + 0.16 * age + 1.6 * falling * falling
  }

  const spot = { x: 0, y: 0, fly: 0, fall: 0, gone: false }
  /** Where one is at a moment of the burst. Depends on nothing else, so any frame rate gives the same picture. */
  function find(i: number, when: number) {
    const parted = clamp(when / PARTS_S)
    const gap = side[i] * (3 + radius * GAP) * (1 - (1 - parted) ** 3)
    const [x0, y0] = [homeX[i] + Math.cos(turn) * gap, homeY[i] + Math.sin(turn) * gap]
    const fly = clamp((when - LEAVES - crack[i] * LEAVES_FOR - luck[i] * 0.05) / FLIES_S)
    spot.fly = fly
    spot.fall = 0
    spot.gone = false
    if (fly === 0) {
      spot.x = x0
      spot.y = y0
      return
    }
    if (form === "cut") seatOnCut(i, when)
    else hang.seat(share[i], luck[i])
    // Fast out of its place and then hardly moving, as if time stopped.
    const out = 1 - (1 - fly) ** 5
    const [hx, hy] = [hang.x * wide, hang.y * wide]
    const bow = Math.sin(Math.PI * out) * radius * 0.35
    const across = Math.atan2(hy - y0, hx - x0) + Math.PI / 2
    spot.x = x0 + (hx - x0) * out + Math.cos(across) * bow
    spot.y = y0 + (hy - y0) * out + Math.sin(across) * bow
    const far = Math.hypot(spot.x, spot.y)
    const fall = clamp((when - pace.falls - Math.min(far / wide, 1.2) * FALLS_FOR * 0.7 - luck[i] * FALLS_FOR * 0.16) / FALL_S)
    if (fall === 0) return
    spot.fall = fall
    spot.gone = fall >= 1
    const angle = Math.atan2(spot.y, spot.x) + 4.4 * fall ** 1.7
    const r = far * (1 - fall ** 2.1) + 0.5
    spot.x = Math.cos(angle) * r
    spot.y = Math.sin(angle) * r
  }

  /** Of a rock that splits, only what was beside the crack leaves it: a thin curtain of light between its halves. */
  function seatOnCut(i: number, when: number) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const down = (-homeX[i] * s + homeY[i] * c) / wide
    const sway = Math.sin(down * 5 + when * 1.3 + luck[i] * 2) * 0.1
    const off = (luck[i] - 0.5) * 0.5 * (1 - Math.min(Math.abs(down), 1)) + sway
    hang.x = c * off - s * down * 1.25
    hang.y = s * off + c * down * 1.25
    hang.near = 0.4 - Math.abs(off)
    hang.angle = turn + Math.PI / 2 + sway * 3
    hang.hue = Math.abs(off) < 0.06 ? -1 : (off + 0.35) * 6
  }

  function eachShard(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const some = quality === 2 ? 2 : 1
    if (form !== "cut" && form !== "calm" && form !== "chips") hang.prepare(form, along, turned())
    for (let i = 0; i < count; i += some) {
      find(i, age)
      if (spot.gone) continue
      const { x, y, fly, fall } = spot
      if (fly === 0) {
        // The light inside reaches the ones beside the crack before they leave.
        const lit = clamp(age / 0.2) - crack[i] * 1.5
        draw(x, y, glyph[i], lit > 0.35 ? whiteTone(1 + lit * 2.4) : tone[i])
        continue
      }
      const { hue, near, angle } = hang
      if (fall > 0) {
        if (quality === 0 && fall > 0.12 && fall < 0.9) {
          find(i, age - 0.035)
          draw(spot.x, spot.y, DOT, hueTone(hue < 0 ? 0 : hue, 1))
        }
        draw(x, y, fall > 0.72 ? DOT : fall > 0.45 ? COLON : lineAt(Math.atan2(y, x) + Math.PI / 2 - fall), fall > 0.6 ? whiteTone(3) : hueTone(hue < 0 ? 0 : hue, 3))
        continue
      }
      // A glint goes along the form while it hangs: one wave, and not a flicker of each character.
      const wave = Math.cos((share[i] * 2 - age * 0.95) * TAU)
      const level = 2.1 + near * 0.9 + (wave > 0.75 ? 1 : 0)
      const lit = fly < 0.3 || hue < 0 || wave > 0.965 ? whiteTone(fly < 0.3 ? 3 : level) : hueTone(hue + fly * 0.2, level)
      const own = fly < 0.4 ? glyph[i] : luck[i] > 0.86 ? SPLINTERS[i % SPLINTERS.length] : hue < 0 && luck[i] > 0.5 ? STAR : lineAt(angle)
      draw(x, y, own, lit)
      if (fly < 0.55 || quality > 0) continue
      for (let k = 1; k < copies; k++) {
        hang.seat((share[i] + k / (copies * count)) % 1, (luck[i] + k * 0.381) % 1)
        draw(hang.x * wide, hang.y * wide, lineAt(hang.angle), hang.hue < 0 ? whiteTone(level) : hueTone(hang.hue + 0.2, 1.4 + hang.near * 0.9))
      }
    }
  }

  /** Light through the crack: a hot middle, and lines that leave it in every colour, in the order of a prism. */
  function eachRay(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const some = quality > 0 ? 2 : 1
    for (let i = 0; i < RAYS; i += some) {
      const { angle, reach: far, late } = rays[i]
      const out = clamp((age - 0.04 - late) / 0.3)
      const gone = clamp((age - 0.3 - late) / 0.42)
      if (out === 0 || gone === 1) continue
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const step = Math.hypot(c * cell.w, s * cell.h) * 1.25
      const line = lineAt(angle)
      const [from, to] = [far * gone ** 1.5, far * (1 - (1 - out) ** 3)]
      for (let r = Math.max(from, step); r < to; r += step) draw(c * r, s * r, line, splitTone(r / far, 3 - 2.4 * gone))
    }
    slit(draw)
  }
  /** The light between the two halves while they part: as long as the crack, white in the middle and split at its sides. */
  function slit(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const gap = (3 + radius * GAP) * (1 - (1 - clamp(age / PARTS_S)) ** 3)
    const left = 1 - clamp((age - 0.4) / 0.34)
    if (left === 0 || gap < 1) return
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const long = radius * 0.94 * (0.35 + 0.65 * clamp(age / 0.2)) * left ** 0.6
    const wideness = gap * (0.55 + 0.45 * left)
    for (let y = -Math.floor(radius / cell.h); y <= radius / cell.h; y++) {
      for (let x = -Math.floor(radius / cell.w); x <= radius / cell.w; x++) {
        const [px, py] = [x * cell.w, y * cell.h]
        const down = Math.abs(-px * s + py * c) / long
        if (down > 1) continue
        const off = (px * c + py * s) / (wideness * Math.sqrt(1 - down * down) + 0.01)
        const far = Math.abs(off)
        if (far > 1) continue
        draw(px, py, CORE[Math.min(Math.floor(far * 2.5 + down * 1.5), 3)], far < 0.45 ? whiteTone(3) : splitTone(0.2 + (far - 0.45) * 1.4, 3))
      }
    }
  }
  /** A round of light in the middle, this wide. */
  function glare(draw: (x: number, y: number, glyph: number, tone: number) => void, size: number) {
    if (size < cell.w * 0.6) return
    for (let y = -Math.floor(size / cell.h); y <= size / cell.h; y++) {
      for (let x = -Math.floor(size / cell.w); x <= size / cell.w; x++) {
        const r = Math.hypot(x * cell.w, y * cell.h) / size
        if (r > 1) continue
        draw(x * cell.w, y * cell.h, CORE[Math.min(Math.floor(r * 4), 3)], r > 0.8 ? hueTone(0, 3) : whiteTone(3))
      }
    }
  }

  /** What it leaves: a ring that opens and thins out, and a few stars like those of the sky. */
  function eachTrace(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const from = pace.end - RING_S - 0.1
    const t = clamp((age - from) / RING_S)
    if (age > from - 0.16 && age < from + 0.14) glare(draw, Math.sin(Math.PI * clamp((age - from + 0.16) / 0.3)) * Math.max(radius * 0.26, cell.h * 1.7))
    if (t > 0 && t < 1) ring(draw, (0.12 + 0.88 * (1 - (1 - t) ** 3)) * radius * 1.32, t, age * 2.2)
    for (const { x, y, at, lasts, hue, large } of sparks) twinkle(draw, x, y, (age - from + 0.12 - at) / lasts, hue, large)
  }
  function ring(draw: (x: number, y: number, glyph: number, tone: number) => void, r: number, t: number, glint: number) {
    const many = Math.max(Math.round((TAU * r) / (cell.w * 1.5)), 8)
    for (let i = 0; i < many; i++) {
      const angle = (i / many) * TAU
      // It comes apart in arcs before it goes.
      if (t > 0.45 && Math.cos(angle * 3 + 1.3) < (t - 0.45) * 3.4 - 1) continue
      const shine = Math.cos(angle - glint) > 0.86
      draw(Math.cos(angle) * r, Math.sin(angle) * r, t > 0.8 ? DOT : lineAt(angle + Math.PI / 2), shine ? whiteTone(3) : splitTone(t * 1.05, 3.2 - t * 2.4))
    }
  }
  /** A star with four points that opens and closes. */
  function twinkle(draw: (x: number, y: number, glyph: number, tone: number) => void, x: number, y: number, t: number, hue: number, large: boolean) {
    if (t <= 0 || t >= 1) return
    const open = Math.sin(Math.PI * t)
    draw(x, y, open > 0.6 ? STAR : open > 0.3 ? PLUS : DOT, whiteTone(open * 3.4))
    const arms = open > 0.82 && large ? 2 : open > 0.5 ? 1 : 0
    for (let k = 1; k <= arms; k++) {
      const lit = hueTone(hue, 4 - k - (1 - open))
      draw(x + k * cell.w, y, SIDE, lit)
      draw(x - k * cell.w, y, SIDE, lit)
      draw(x, y + k * cell.h, UP, lit)
      draw(x, y - k * cell.h, UP, lit)
    }
  }

  /** A hit that does not open it: a few grains fly back the way the shot came. */
  function eachChip(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const t = age / pace.end
    for (let i = 0; i < 10; i++) {
      const angle = along + Math.PI + (luck[i] - 0.5) * 2.5
      const r = (8 + 30 * share[i]) * (1 - (1 - t) ** 3) + 2
      draw(Math.cos(angle) * r, Math.sin(angle) * r, t < 0.5 ? rockGlyph(lineGlyph(Math.cos(angle), Math.sin(angle))) : DOT, i % 3 ? hueTone(i, 3 - 3 * t) : whiteTone(3 - 3 * t))
    }
    twinkle(draw, 0, 0, clamp(age / 0.2), 0, true)
  }
  /** With less motion it goes out where it is, from its crack outward, and a still ring says so. */
  function eachCalm(draw: (x: number, y: number, glyph: number, tone: number) => void) {
    const gone = clamp(age / 0.22)
    for (let i = 0; i < count; i++) if (crack[i] * 0.8 + 0.2 > gone) draw(homeX[i], homeY[i], glyph[i], tone[i])
    ring(draw, radius, 0.12 + 0.6 * clamp((age - 0.12) / 0.38), 0.8)
  }

  return {
    get alive() {
      return alive
    },
    get reach() {
      return reach
    },
    get times() {
      return { hang: [LEAVES + LEAVES_FOR + FLIES_S * 0.75, pace.falls] as const, end: pace.end }
    },
    get age() {
      return age
    },
    begin(seed) {
      const chance = createChance(seed.seed)
      form = seed.form
      ;({ radius, cell, along, turn } = seed)
      pace = paceOf(form)
      wide = radius * 1.12 + 22
      reach = wide * 1.45 + 10
      age = 0
      alive = true
      const from = form === "cut" ? seed.shards.filter((s) => s.crack < 0.2) : seed.shards
      count = Math.min(from.length, SHARDS)
      for (let i = 0; i < SHARDS; i++) {
        share[i] = chance()
        luck[i] = chance()
      }
      // One that finds more characters than it has room for takes them evenly.
      const every = from.length / Math.max(count, 1)
      for (let i = 0; i < count; i++) {
        const s = from[Math.floor(i * every)]
        homeX[i] = s.x
        homeY[i] = s.y
        glyph[i] = s.glyph
        tone[i] = s.tone
        crack[i] = clamp(s.crack)
        side[i] = s.side
        order[i] = i
      }
      // Along a form in the order they are round the rock, so their ways hardly cross.
      if (form !== "chips") {
        order.subarray(0, count).sort((p, q) => Math.atan2(homeY[p], homeX[p]) - Math.atan2(homeY[q], homeX[q]))
        for (let i = 0; i < count; i++) share[order[i]] = (((i + 0.5) / count) * TAU - Math.PI + TAU) % TAU / TAU
      }
      copies = form in NEEDS ? Math.min(Math.max(Math.round((NEEDS[form as FormId] * wide) / 54 / Math.max(count, 1)), 1), 4) : 1
      rays.forEach((ray, i) => {
        // Most of the light comes out of the crack, to both its ends.
        const end = turn + (i % 2 ? Math.PI / 2 : -Math.PI / 2)
        ray.angle = end + (chance() - 0.5) * (i < 4 ? 0.6 : 2)
        ray.reach = wide * (i < 4 ? 0.95 + 0.25 * chance() : 0.55 + 0.3 * chance())
        ray.late = chance() * 0.1
      })
      sparks.forEach((spark, i) => {
        const [angle, r] = [(i / SPARKS) * TAU + chance(), wide * (0.3 + 0.75 * chance())]
        Object.assign(spark, { x: Math.cos(angle) * r, y: Math.sin(angle) * r, at: chance() * 0.32, lasts: 0.3 + 0.3 * chance(), hue: (i % 3) * 2, large: i % 3 === 0 })
      })
    },
    step(dt) {
      if (!alive) return
      age += dt
      if (age >= pace.end - 1e-6) alive = false
    },
    each(draw) {
      if (!alive) return
      if (form === "chips") return eachChip(draw)
      if (form === "calm") return eachCalm(draw)
      eachShard(draw)
      if (age < 0.9) eachRay(draw)
      if (age > pace.end - RING_S - 0.4) eachTrace(draw)
    },
    setQuality(level) {
      quality = level
    },
    clear() {
      alive = false
    },
  }
}
