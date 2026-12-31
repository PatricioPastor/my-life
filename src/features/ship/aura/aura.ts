import { NEBULA, PALETTE } from "@/shared/lib/palette"
import type { AuraId } from "../looks/auras"
import type { Flame } from "../looks/trails"
import { cellFrame, type CellFrame } from "../solid/cell-canvas"
import { BLANK, createCells, type GlyphCells } from "../solid/glyph-cells"
import { GLYPHS } from "../solid/glyph-shapes"
import { shipFrame } from "../solid/ship-painter"
import { mix } from "../solid/tones"
import { BEHIND, corona, echo, GAP, LINE_IDS, lineAlong, moons, onOrbit, rays, wrapped, type AuraFigure, type Stage } from "./figures"

export type WornAura = Exclude<AuraId, "ninguna">

/** What the ship is doing. Speeds as a share of its fastest; `vx` and `vy` only say which way. */
export interface Weather {
  thrust: number
  speed: number
  turn: number
  vx: number
  vy: number
}

/** What a ship wears, in characters of its own grid. */
export interface Aura {
  readonly cells: GlyphCells
  /** It is not yet as it is at rest. */
  readonly stirred: boolean
  /** Where the prism's hues are on their round, in turns. */
  readonly hue: number
  step(dt: number, weather: Weather): void
  /** The ship shot: it swells for a moment. */
  shot(): void
  /** The ship's picture changed: it is measured again. */
  wrap(zoom: number): void
  /** Chooses the characters. */
  fill(zoom: number): void
}

/** The canvas, in lengths of the ship. */
const ROOM = 2.1
export function auraFrame(size: number): CellFrame & { fontPx: number } {
  const { cellW, cellH, fontPx } = shipFrame(size)
  return { ...cellFrame(size * ROOM, size * ROOM, cellW, cellH), fontPx }
}

// ---- the tones ----------------------------------------------------------------------------------------------

/** Of the colour the flame has further out, and then of the one it has at its mouth: pale ones, dimmed, turn grey. */
const HALO_STEPS = [0.42, 0.62, 0.86] as const
const HALO_TONES = HALO_STEPS.length + 2
/** The far side of the orbit, the near one, and the lights that run along it; after them, both as they are over the hull. */
const ORBIT_STEPS = [0.34, 0.5, 0.74, 1] as const
const ORBIT_TONES = ORBIT_STEPS.length + 2
const HUES = 12
const PRISM_STEPS = [0.42, 0.7, 1]
/** The sky's cyan, blue, violet and pink, there and back, so that cyan never lies next to pink. Deep: thin and dimmed, pale ones turn gray. */
const PRISM_RING = [mix(NEBULA.cyan, "#1FC4E8", 0.4), "#5C93FF", "#9A6BF0", "#F05ABB", "#9A6BF0", "#5C93FF"]

function prismAt(turn: number): string {
  const at = turn * PRISM_RING.length
  return mix(PRISM_RING[Math.floor(at) % PRISM_RING.length], PRISM_RING[(Math.floor(at) + 1) % PRISM_RING.length], at % 1)
}

/** Its tones, in the colours of what the engines blow. */
export function auraTones(id: WornAura, [hot, warm, cool, cold]: Flame): readonly string[] {
  const dim = (color: string, share: number) => mix(PALETTE.void, color, share)
  switch (id) {
    case "halo":
      return [...HALO_STEPS.map((share) => dim(cool, share)), mix(cool, warm, 0.5), warm]
    case "orbita":
      return [...ORBIT_STEPS.map((share) => dim(cool, share)), warm, hot, warm, hot]
    case "prisma":
      return Array.from({ length: HUES }, (_, i) => PRISM_STEPS.map((share) => dim(prismAt(i / HUES), share))).flat()
    case "corona":
      return [dim(cold, 0.8), cold, mix(cold, cool, 0.6), cool, mix(cool, warm, 0.6)]
    case "rayos":
      return [dim(cool, 0.55), dim(cool, 0.85), mix(cool, warm, 0.5), warm, hot]
    case "lunas":
      return [dim(cold, 0.7), mix(cold, cool, 0.4), cool, mix(cool, warm, 0.5), warm, hot]
    case "eco":
      return [cool, warm].flatMap((color) => ECHO_STEPS.map((share) => dim(color, share)))
  }
}
const ECHO_STEPS = [0.5, 0.68, 0.86, 1]

/**
 * What is under each of its characters. The orbit passes in front of the hull, so it hides it, and there it is a band of
 * the flame's colour: on the void it would be a cut. The halo is light and nothing else: with a ground it would be a dark
 * fringe over the gas. The corona burns and the echoes shine on a ground of their own colour, and the moons are solid.
 * The prism and the rays are thin lines, each on a dot of dark.
 */
export function auraGrounds(id: WornAura, flame: Flame): readonly (string | undefined)[] | undefined {
  if (id === "halo") return undefined
  const [, , cool, cold] = flame
  const tones = auraTones(id, flame)
  // Only the tips of the corona are ink alone. Pale tones in less light turn olive, so its ground and the echoes' are the deepest one's.
  if (id === "corona") return tones.map((_, i) => (i < 2 ? undefined : mix(PALETTE.void, i < 4 ? cold : mix(cold, cool, 0.5), 0.66)))
  if (id === "eco") return tones.map(() => mix(PALETTE.void, cold, 0.5))
  if (id === "lunas") return tones.map((tone) => mix(PALETTE.void, tone, 0.5))
  return tones.map((_, i) => (id !== "orbita" || i < ORBIT_TONES ? PALETTE.void : i === ORBIT_TONES ? cold : cool))
}
/** Whose grounds are dots, and not whole cells. */
export const auraSoft = (id: WornAura): boolean => id === "prisma" || id === "rayos" || id === "halo"

// ---- the characters -----------------------------------------------------------------------------------------

const glyphOf = (g: string) => GLYPHS.indexOf(g)
const SOFT = [".", ".", ".", ":", ":", "-", "+", "*", "*"].map(glyphOf)
/** Characters an aura uses in every one of its tones: written before they are needed, not one by one while it flies. */
export const auraGlyphs = (id: WornAura): readonly number[] => (id === "prisma" ? LINE_IDS : [])
const HEADS = ["@", "#", "o", "*", "+"].map(glyphOf)
/** The beads of the orbit, on this side of the ship and on the other. */
const [NEAR_BEAD, FAR_BEAD, FAR_LINE] = ["o", "+", "."].map(glyphOf)
/** Which cells of four by four light up first: the halo thins out like the gas of the sky. */
const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

/** All in lengths of the ship. How far the halo gets, and the three lines of the prism. */
const HALO = 0.15
const FRINGES = [0.055, 0.1, 0.15]
const FRINGE_SPREAD = 0.016
/** How much of the streaming they follow: near the hull they stay lines, and not shells. */
const FRINGE_STREAMS = 0.55

/** The orbit: its radius in ship units, how open it is seen, its slant, and the lights on it. */
const ORBIT = 1.44
const OPEN = 0.3
const SLANT = -0.34
const LIGHTS = 2
const BEADS = 22
const TAIL = 1.7
const ORBIT_SAMPLES = 220
/** A second, fainter line inside it, at this share of its radius: together they are a band and not a thread. */
const INNER = 0.88
/** Where a light is at its brightest it spreads over the cells beside it, this much fainter. */
const BLOOM = 0.62

const FAR = 10
/** Seconds the ship's push and a shot stay in it. */
const FOLLOWS = 5
const KICK_FADES = 3.4
const SETTLED = 0.02

/** Those that are drawn apart (figures.ts), and how fast each one goes round: at rest, and how much faster pushed, in turns per second. */
const FIGURES: Partial<Record<WornAura, AuraFigure>> = { corona, rayos: rays, lunas: moons, eco: echo }
const PACES: Record<WornAura, readonly [number, number]> = {
  halo: [0.03, 0.2], orbita: [0.03, 0.5], prisma: [0.03, 0.2], corona: [0, 0], rayos: [0.26, 0.75], lunas: [0.011, 0.42], eco: [0, 0],
}
/** The ones that need to know how far the hull is. */
const WRAPS: readonly WornAura[] = ["halo", "prisma", "corona", "eco"]
/** The corona's flames go faster while it pushes. */
const HURRIES = 3

export function createAura(id: WornAura, size: number, hull: CellFrame, hullCells: GlyphCells, nearAt: (x: number, y: number) => number): Aura {
  const frame = auraFrame(size)
  const { cols, rows, cellW, cellH } = frame
  const cells = createCells(cols, rows)
  const { glyphs, tones } = cells
  const count = cols * rows
  /** To the nearest of the ship's characters, as a share of its length. */
  const distance = new Float32Array(count)
  const xs = Float32Array.from({ length: cols }, (_, i) => (i + 0.5 - cols / 2) * cellW)
  const ys = Float32Array.from({ length: rows }, (_, i) => (i + 0.5 - rows / 2) * cellH)
  const angles = Float32Array.from({ length: count }, (_, i) => Math.atan2(ys[Math.floor(i / cols)], xs[i % cols]) / (Math.PI * 2))
  const [offCol, offRow] = [(cols - hull.cols) / 2, (rows - hull.rows) / 2]

  let time = 0
  let energy = 0
  let kick = 0
  let hue = 0
  let round = 0
  let sway = 0
  /** Behind the ship, as long as its speed: the aura streams that way. */
  let [backX, backY] = [0, 0]

  const queue = new Uint16Array(count)
  /** What is closed off by the ship (the eye of a ring) is the ship's: nothing is lit in there. */
  function closeHoles() {
    const reached = 9
    let [from, to] = [0, 0]
    const visit = (i: number) => {
      if (distance[i] !== FAR) return
      distance[i] = reached
      queue[to++] = i
    }
    visit(0)
    while (from < to) {
      const i = queue[from++]
      const col = i % cols
      if (col > 0) visit(i - 1)
      if (col < cols - 1) visit(i + 1)
      if (i >= cols) visit(i - cols)
      if (i < count - cols) visit(i + cols)
    }
    for (let i = 0; i < count; i++) if (distance[i] === FAR) distance[i] = 0
  }

  /** Two passes over the grid: near enough to a real distance, and cheap. */
  function wrap(zoom: number) {
    distance.fill(FAR)
    for (let row = 0, i = 0; row < hull.rows; row++) {
      for (let col = 0; col < hull.cols; col++, i++) {
        if (hullCells.glyphs[i] !== BLANK) distance[(row + offRow) * cols + col + offCol] = 0
      }
    }
    closeHoles()
    const real = size * zoom
    const [w, h, d] = [cellW / real, cellH / real, Math.hypot(cellW, cellH) / real]
    for (let row = 1; row < rows; row++) {
      for (let col = 1, i = row * cols + 1; col < cols - 1; col++, i++) {
        const v = Math.min(distance[i - 1] + w, distance[i - cols] + h, distance[i - cols - 1] + d, distance[i - cols + 1] + d)
        if (v < distance[i]) distance[i] = v
      }
    }
    for (let row = rows - 2; row >= 0; row--) {
      for (let col = cols - 2, i = row * cols + col; col > 0; col--, i--) {
        const v = Math.min(distance[i + 1] + w, distance[i + cols] + h, distance[i + cols + 1] + d, distance[i + cols - 1] + d)
        if (v < distance[i]) distance[i] = v
      }
    }
  }

  /** How much farther it gets on a side of the ship: more behind it, less ahead. */
  function streaming(x: number, y: number) {
    const along = (x * backX + y * backY) / (Math.sqrt(x * x + y * y) || 1)
    return 1 + (along > 0 ? along * BEHIND : along * 0.4)
  }
  /** The most that gives anywhere: past it there is nothing to look at. */
  const mostStreaming = () => 1 + Math.hypot(backX, backY) * BEHIND

  function halo() {
    const swell = 1 + 0.35 * energy + 0.5 * kick
    const end = Math.min(HALO * swell * mostStreaming(), 0.6)
    for (let row = 0, i = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        const away = distance[i]
        glyphs[i] = BLANK
        if (away <= GAP || away > end) continue
        const reach = HALO * swell * streaming(xs[col], ys[row])
        // A slow wave goes round it.
        const breath = 0.07 * Math.sin(time * 0.7 + angles[i] * Math.PI * 4)
        const light = 1 - away / reach + breath + 0.18 * energy + 0.3 * kick
        if (away > reach || light <= DITHER[(row & 3) * 4 + (col & 3)] * 0.8) continue
        glyphs[i] = SOFT[Math.min(Math.floor(light * 0.72 * SOFT.length), SOFT.length - 1)]
        tones[i] = Math.min(Math.floor(light * 0.8 * HALO_TONES), HALO_TONES - 1)
      }
    }
  }

  function prism(zoom: number) {
    const half = (cellH / (size * zoom)) * 0.52
    glyphs.fill(BLANK)
    const ats = FRINGES.map((fringe, line) => fringe + (FRINGE_SPREAD * line + 0.02) * (energy * 0.8 + kick))
    const end = ats[ats.length - 1] * (1 + (mostStreaming() - 1) * FRINGE_STREAMS) + half
    for (let row = 1; row < rows - 1; row++) {
      for (let col = 1, i = row * cols + 1; col < cols - 1; col++, i++) {
        const away = distance[i]
        if (away <= GAP || away > end) continue
        const stream = 1 + (streaming(xs[col], ys[row]) - 1) * FRINGE_STREAMS
        for (let line = 0; line < FRINGES.length; line++) {
          if (Math.abs(away - ats[line] * stream) > half) continue
          // Broken at rest, whole when the ship pushes. The breaks go round slowly.
          const turn = wrapped(angles[i] * (3 + line) + line * 0.37 + round * (line % 2 ? -1 : 1))
          const lit = 0.5 + 0.5 * energy + 0.5 * kick - 0.08 * line
          if (turn > lit) continue
          const [gx, gy] = [(distance[i + 1] - distance[i - 1]) / cellW, (distance[i + cols] - distance[i - cols]) / cellH]
          glyphs[i] = lineAlong(-gy, gx)
          const color = Math.floor(wrapped(angles[i] + line / 3 + hue) * HUES) % HUES
          // It fades to both ends of each stretch.
          const ends = Math.min(turn, lit - turn) / Math.max(lit, 0.01)
          const strength = (ends > 0.12 ? 1 : 0) + (energy + kick > 0.45 || (line === 0 && ends > 0.3) ? 1 : 0)
          tones[i] = color * PRISM_STEPS.length + strength
          break
        }
      }
    }
  }

  const strengths = new Float32Array(count)
  function orbit(zoom: number) {
    glyphs.fill(BLANK)
    strengths.fill(0)
    const unit = (size / 2) * zoom
    const radius = ORBIT * (1 + 0.05 * energy + 0.07 * kick)
    const open = OPEN + sway * 0.12
    const slant = SLANT + sway * 0.2
    const place = (a: number, share = 1) => onOrbit(a, radius * share, open, slant, unit)
    const put = (col: number, row: number, glyph: number, strength: number) => {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return
      const i = row * cols + col
      if (strength <= strengths[i]) return
      strengths[i] = strength
      glyphs[i] = glyph
      const level = Math.min(Math.floor(strength * ORBIT_TONES), ORBIT_TONES - 1)
      tones[i] = nearAt(xs[col], ys[row]) > 0 ? ORBIT_TONES + (level < ORBIT_TONES - 1 ? 0 : 1) : level
    }
    for (let k = 0; k < ORBIT_SAMPLES; k++) {
      const a = (k / ORBIT_SAMPLES) * Math.PI * 2
      const front = Math.sin(a) > 0
      // How far behind one of the lights, in radians.
      const behind = wrapped((round * Math.PI * 2 - a) / ((Math.PI * 2) / LIGHTS)) * ((Math.PI * 2) / LIGHTS)
      const tail = TAIL * (1 + 0.5 * energy)
      const glow = behind < tail ? 1 - behind / tail : 0
      const stirred = glow * 0.5 + 0.12 * energy + 0.2 * kick
      for (const share of [1, INNER]) {
        const { x, y, near } = place(a, share)
        // The ship is in front of it here.
        const hullNear = nearAt(x, y)
        if (hullNear > near) continue
        const [col, row] = [Math.floor(x / cellW + cols / 2), Math.floor(y / cellH + rows / 2)]
        const next = place(a + 0.05, share)
        const line = lineAlong(next.x - x, next.y - y)
        if (share !== 1) {
          put(col, row, front ? line : FAR_LINE, (front ? 0.36 : 0.18) + stirred * 0.6)
          continue
        }
        const bead = wrapped((a / (Math.PI * 2) - round) * BEADS) < 0.5
        const lit = (front ? 0.66 : 0.34) * (bead ? 1 : 0.7) + stirred
        const head = glow > 0.72
        const glyph = head ? HEADS[Math.min(Math.floor((1 - glow) * 18), HEADS.length - 1)] : front ? (bead ? NEAR_BEAD : line) : bead ? FAR_BEAD : FAR_LINE
        put(col, row, glyph, lit)
        if (glow < 0.9) continue
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const [bx, by] = [x + dc * cellW, y + dr * cellH]
          if (nearAt(bx, by) <= near) put(col + dc, row + dr, FAR_BEAD, lit * BLOOM)
        }
      }
    }
  }

  const stage: Stage = { cells, frame, size, xs, ys, angles, distance, hull, hullCells, nearAt }
  const figure = FIGURES[id]
  const [slow, faster] = PACES[id]

  return {
    cells,
    get stirred() {
      return energy > SETTLED || kick > SETTLED || Math.hypot(backX, backY) > SETTLED || Math.abs(sway) > SETTLED
    },
    get hue() {
      return hue
    },
    step(dt, { thrust, speed, turn, vx, vy }) {
      const follow = 1 - Math.exp(-dt * FOLLOWS)
      energy += (Math.min(Math.abs(thrust) * 0.75 + speed * 0.35, 1) - energy) * follow
      kick *= Math.exp(-dt * KICK_FADES)
      sway += (turn - sway) * follow
      const fast = Math.hypot(vx, vy) || 1
      backX += ((-vx / fast) * speed - backX) * follow
      backY += ((-vy / fast) * speed - backY) * follow
      time += dt * (id === "corona" ? 1 + HURRIES * energy : 1)
      hue += dt * (0.02 + 0.5 * speed) + dt * 0.5 * turn
      round += dt * (slow + faster * energy)
    },
    shot() {
      kick = 1
    },
    wrap: WRAPS.includes(id) ? wrap : () => {},
    fill: figure ? (zoom) => figure(stage, { time, energy, kick, round, sway, backX, backY }, zoom) : id === "halo" ? halo : id === "prisma" ? prism : orbit,
  }
}
