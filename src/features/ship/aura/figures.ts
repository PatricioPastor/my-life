import { BLANK, type GlyphCells } from "../solid/glyph-cells"
import { GLYPHS } from "../solid/glyph-shapes"
import { CAMERA_DISTANCE } from "../solid/projection"
import type { CellFrame } from "../solid/cell-canvas"

/** Where an aura is drawn, and the ship it goes round. */
export interface Stage {
  readonly cells: GlyphCells
  readonly frame: CellFrame
  readonly size: number
  /** Of each column and row, in px from the ship's centre; and of each cell, in turns. */
  readonly xs: Float32Array
  readonly ys: Float32Array
  readonly angles: Float32Array
  /** From each cell to the nearest of the ship's characters, as a share of its length. */
  readonly distance: Float32Array
  readonly hull: CellFrame
  readonly hullCells: GlyphCells
  /** How near the ship's surface is at a point; 0 where it is not. */
  readonly nearAt: (x: number, y: number) => number
}

/** How it is now. */
export interface Mood {
  time: number
  /** How hard the ship pushes and how fast it is, 0 to 1; and what is left of a shot. */
  energy: number
  kick: number
  /** How far round it has gone, in turns. */
  round: number
  sway: number
  /** Behind the ship, as long as its speed. */
  backX: number
  backY: number
}
export type AuraFigure = (stage: Stage, mood: Mood, zoom: number) => void

const glyphOf = (g: string) => GLYPHS.indexOf(g)
const LINES = ["-", "\\", "|", "/"].map(glyphOf)
/** The character that runs along a line. */
export const lineAlong = (dx: number, dy: number) => LINES[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 4) + 4) % 4]
export const LINE_IDS: readonly number[] = LINES
export const wrapped = (turn: number) => ((turn % 1) + 1) % 1
/** Not on the hull's own outline: a little void between them keeps the shape clear. */
export const GAP = 0.034
/** How much farther an aura gets behind a ship at full speed. */
export const BEHIND = 1.1

/** Always the same for a number. */
function chanceOf(n: number): number {
  let h = Math.imul(n + 1, 374761393)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Puts a character where the ship does not hide it. `near` is how near it is: 0 is behind everything. */
function putter({ cells: { glyphs, tones }, frame: { cols, rows, cellW, cellH }, nearAt }: Stage) {
  return (x: number, y: number, glyph: number, tone: number, near = 0) => {
    const [col, row] = [Math.floor(x / cellW + cols / 2), Math.floor(y / cellH + rows / 2)]
    if (col < 0 || row < 0 || col >= cols || row >= rows) return
    if (nearAt((col + 0.5 - cols / 2) * cellW, (row + 0.5 - rows / 2) * cellH) > near) return
    const i = row * cols + col
    glyphs[i] = glyph
    tones[i] = tone
  }
}

/** A point of a round way seen in perspective, in px from the ship's centre. `open` is how much of it is seen, 0 to 1. */
export function onOrbit(a: number, radius: number, open: number, slant: number, unit: number) {
  const [across, along] = [Math.cos(a) * radius, Math.sin(a) * radius]
  const near = CAMERA_DISTANCE / (CAMERA_DISTANCE - along * Math.sqrt(1 - open * open))
  const y = along * open
  const [cs, sn] = [Math.cos(slant), Math.sin(slant)]
  return { x: (across * cs - y * sn) * near * unit, y: (across * sn + y * cs) * near * unit, near }
}

// ---- the corona ---------------------------------------------------------------------------------------------

/** Tongues of light that rise from the hull: how far, how many round it, and what they are made of near it and at their tips. */
const CORONA = 0.215
const TONGUES = 9
const FIRE = ["'", ".", ":", "+", "*", "#"].map(glyphOf)
const CORONA_TONES = 5

export const corona: AuraFigure = ({ cells: { glyphs, tones }, frame: { cols, rows, cellW, cellH }, xs, ys, angles, distance }, { time, energy, kick, backX, backY }) => {
  glyphs.fill(BLANK)
  const swell = 1 + 0.35 * energy + 0.55 * kick
  const most = Math.min(CORONA * swell * (1 + Math.hypot(backX, backY) * BEHIND * 1.2), 0.66)
  for (let row = 1; row < rows - 1; row++) {
    for (let col = 1, i = row * cols + 1; col < cols - 1; col++, i++) {
      const away = distance[i]
      if (away <= GAP || away > most) continue
      const [x, y] = [xs[col], ys[row]]
      const turn = angles[i] * Math.PI * 2
      // Two waves of tongues, one slower than the other: they lean and grow, each in its time.
      const lean = Math.sin(time * 0.5 + turn * 2) * 0.5 + away * 5
      const tongue = 0.5 + 0.5 * Math.sin(turn * TONGUES + lean)
      const other = 0.5 + 0.5 * Math.sin(turn * 4 - time * 0.4)
      const along = (x * backX + y * backY) / (Math.hypot(x, y) || 1)
      const stream = 1 + (along > 0 ? along * BEHIND * 1.2 : along * 0.5)
      const reach = CORONA * swell * stream * (0.2 + 0.8 * tongue * tongue * (0.55 + 0.45 * other))
      if (away > reach) continue
      const light = 1 - away / reach
      const [gx, gy] = [(distance[i + 1] - distance[i - 1]) / cellW, (distance[i + cols] - distance[i - cols]) / cellH]
      // Its body is dense; along its sides and at its tip it is a line that goes out.
      glyphs[i] = light < 0.62 ? (light < 0.14 ? FIRE[0] : lineAlong(gx, gy)) : FIRE[Math.min(3 + Math.floor((light - 0.62) * 8), FIRE.length - 1)]
      tones[i] = Math.min(Math.floor((light * 0.86 + 0.14 * tongue + 0.12 * kick) * CORONA_TONES), CORONA_TONES - 1)
    }
  }
}

// ---- the rays -----------------------------------------------------------------------------------------------

/** Arcs that leave the hull, run round it and come back: how many, how long in turns, how high, and how many corners in a turn. */
const ARCS = 4
const MORE_ARCS = 3
const SPAN = 0.2
const LEAP = 0.15
const CORNERS = 34
/** The hull's outline as seen from its centre, in this many directions. */
const SIDES = 72
const rims = new Float32Array(SIDES)
const RAY_TONES = 5
const [HEAD, NODE, FORK] = ["*", "+", "'"].map(glyphOf)

function measureRim({ hull, hullCells }: Stage) {
  rims.fill(0)
  for (let row = 0, i = 0; row < hull.rows; row++) {
    for (let col = 0; col < hull.cols; col++, i++) {
      if (hullCells.glyphs[i] === BLANK) continue
      const [x, y] = [(col + 0.5 - hull.cols / 2) * hull.cellW, (row + 0.5 - hull.rows / 2) * hull.cellH]
      const side = Math.floor(wrapped(Math.atan2(y, x) / (Math.PI * 2)) * SIDES)
      rims[side] = Math.max(rims[side], Math.hypot(x, y))
    }
  }
  // Where nothing of the hull is seen it is as far as beside it.
  for (let k = 0; k < SIDES * 2; k++) if (rims[k % SIDES] === 0) rims[k % SIDES] = rims[(k + SIDES - 1) % SIDES] * 0.96
}
const rimAt = (turn: number) => {
  const at = wrapped(turn) * SIDES
  const from = Math.floor(at)
  return rims[from % SIDES] + (rims[(from + 1) % SIDES] - rims[from % SIDES]) * (at - from)
}

export const rays: AuraFigure = (stage, { energy, kick, round }, zoom) => {
  const { cells: { glyphs }, frame: { cellW }, size } = stage
  glyphs.fill(BLANK)
  measureRim(stage)
  const put = putter(stage)
  const unit = size * zoom
  const arcs = ARCS + Math.round(MORE_ARCS * Math.min(energy + kick, 1))
  for (let k = 0; k < arcs; k++) {
    // Each one in its own time: it runs out, holds, and its tail goes after it. Then it is born somewhere else.
    const at = round + k / ARCS + (k >= ARCS ? 0.11 : 0)
    const life = wrapped(at)
    const seed = (Math.floor(at) * 7 + k) * 101
    const sense = chanceOf(seed) < 0.5 ? -1 : 1
    const start = k / arcs + 0.3 * chanceOf(seed + 1)
    const span = SPAN * (0.75 + 0.6 * chanceOf(seed + 2)) * (1 + 0.4 * energy)
    const [head, tail] = [Math.min(life / 0.4, 1), Math.max((life - 0.6) / 0.4, 0) * (1 - kick)]
    const leap = LEAP * (0.6 + 0.5 * chanceOf(seed + 3)) * (1 + 0.45 * energy + 0.5 * kick)
    const corners = Math.max(Math.round(span * CORNERS), 4)
    const corner = (n: number) => {
      const share = n / corners
      const jag = n === 0 || n === corners ? 0.02 : 0.05 + leap * Math.sin(Math.PI * share) * (n % 2 ? 1 : 0.42 + 0.3 * chanceOf(seed + 9 + n))
      const turn = start + sense * span * share
      const radius = rimAt(turn) + jag * unit
      return { x: Math.cos(turn * Math.PI * 2) * radius, y: Math.sin(turn * Math.PI * 2) * radius }
    }
    let from = corner(0)
    for (let n = 0; n < corners; n++) {
      const to = corner(n + 1)
      const [dx, dy] = [to.x - from.x, to.y - from.y]
      const steps = Math.max(Math.ceil(Math.hypot(dx, dy) / (cellW * 0.8)), 1)
      const line = lineAlong(dx, dy)
      for (let s = 0; s < steps; s++) {
        const share = (n + s / steps) / corners
        if (share < tail || share > head) continue
        // It is brightest where it is new.
        const fresh = 1 - Math.min((head - share) * 1.6, 1)
        const tone = Math.min(Math.floor((0.34 + 0.4 * fresh + 0.25 * energy + 0.5 * kick) * RAY_TONES), RAY_TONES - 1)
        put(from.x + dx * (s / steps), from.y + dy * (s / steps), s === 0 ? NODE : line, tone)
      }
      // A short branch that goes nowhere.
      if (n % 3 === 1 && (n + 1) / corners < head && (n + 1) / corners > tail) {
        const [ux, uy] = [to.x / (Math.hypot(to.x, to.y) || 1), to.y / (Math.hypot(to.x, to.y) || 1)]
        for (let b = 1; b < 3; b++) put(to.x + ux * b * cellW * 1.3, to.y + uy * b * cellW * 1.3, b === 2 ? FORK : lineAlong(ux, uy), 1)
      }
      from = to
    }
    if (tail < head && head < 1) {
      const n = Math.min(Math.floor(head * corners), corners - 1)
      const [a, b] = [corner(n), corner(n + 1)]
      const share = head * corners - n
      put(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share, HEAD, RAY_TONES - 1)
    }
  }
}

// ---- the moons ----------------------------------------------------------------------------------------------

/** Each moon: how large, as a share of the ship; its way round, in ship units; and how many turns it gives while the other gives one. */
const MOONS = [
  { size: 0.15, radius: 1.22, open: 0.42, slant: -0.42, pace: 1, from: 0.62 },
  { size: 0.1, radius: 1.28, open: 0.5, slant: 0.72, pace: -1.6, from: 0.06 },
] as const
const SKIN = [".", ":", "-", "+", "o", "*", "#", "@"].map(glyphOf)
const MOON_TONES = 6
/** Dust on the way of the larger one. */
const CRUMBS = 26
const [CRUMB, SEED] = [".", "+"].map(glyphOf)

export const moons: AuraFigure = (stage, { energy, kick, round, sway }, zoom) => {
  const { cells: { glyphs }, frame: { cellW, cellH }, size } = stage
  glyphs.fill(BLANK)
  const put = putter(stage)
  const unit = (size / 2) * zoom
  const wide = 1 + 0.05 * energy + 0.12 * kick
  const [way] = MOONS
  for (let k = 0; k < CRUMBS; k++) {
    const chance = chanceOf(k + 40)
    const a = ((k + chance * 0.7) / CRUMBS + round * 0.5) * Math.PI * 2
    const { x, y, near } = onOrbit(a, way.radius * wide * (0.94 + 0.12 * chance), way.open, way.slant + sway * 0.2, unit)
    const front = Math.sin(a) > 0
    put(x, y, chance > 0.7 ? SEED : CRUMB, (front ? 2 : 1) + (energy > 0.4 ? 1 : 0), near)
  }
  for (const { size: share, radius, open, slant, pace, from } of MOONS) {
    const a = (from + round * pace) * Math.PI * 2
    const { x, y, near } = onOrbit(a, radius * wide, open, slant + sway * 0.2, unit)
    const r = share * size * zoom * near
    // Lit from up and to the left, like the planets. Every cell its middle is in.
    const [left, top] = [Math.ceil((x - r) / cellW - 0.5), Math.ceil((y - r) / cellH - 0.5)]
    for (let row = top; (row + 0.5) * cellH < y + r; row++) {
      for (let col = left; (col + 0.5) * cellW < x + r; col++) {
        const [nx, ny] = [((col + 0.5) * cellW - x) / r, ((row + 0.5) * cellH - y) / r]
        const flat = nx * nx + ny * ny
        if (flat > 1) continue
        const light = Math.min(Math.max(0.16 + 0.84 * (-0.55 * nx - 0.6 * ny + 0.58 * Math.sqrt(1 - flat)) + 0.2 * kick, 0.05), 0.999)
        put((col + 0.5) * cellW, (row + 0.5) * cellH, SKIN[Math.floor(light * SKIN.length)], Math.floor(light * MOON_TONES), near)
      }
    }
  }
}

// ---- the echo ----------------------------------------------------------------------------------------------

/** The ship again, twice, behind itself: how far at rest, and how much farther at full speed. */
const APART = 0.2
const LEFT_BEHIND = 0.27
/** One of so many rows is missing, and a line of light goes down them. */
const SCAN = 2
const ECHO_LEVELS = 4

export const echo: AuraFigure = ({ cells: { glyphs, tones }, frame: { cols, rows, cellW, cellH }, distance, hull, hullCells, size }, { time, energy, kick, backX, backY }, zoom) => {
  glyphs.fill(BLANK)
  const [offCol, offRow] = [(cols - hull.cols) / 2, (rows - hull.rows) / 2]
  const real = size * zoom
  const speed = Math.min(Math.hypot(backX, backY), 1)
  // At rest one stands to each side of it and they sway a little; running, both follow it, one farther than the other.
  const angle = 0.5 + Math.sin(time * 0.23) * 0.34
  const aside = APART * (1 + 0.5 * kick) * (1 - speed)
  const beam = Math.floor(wrapped(time * 0.16) * rows * 1.3)
  for (let k = 1; k >= 0; k--) {
    const side = k ? -1 : 1
    const behind = LEFT_BEHIND * (1 + k * 0.85) * (1 + 0.5 * kick)
    const x = side * Math.cos(angle) * aside * real + backX * behind * real
    const y = -side * Math.sin(angle) * aside * real * 0.8 + backY * behind * real
    const [dc, dr] = [Math.round(x / cellW), Math.round(y / cellH)]
    for (let row = 0; row < hull.rows; row++) {
      const to = row + offRow + dr
      if (to < 1 || to >= rows - 1 || to % SCAN) continue
      const lit = Math.abs(to - beam) < 2 ? 1 : 0
      for (let col = 0; col < hull.cols; col++) {
        const glyph = hullCells.glyphs[row * hull.cols + col]
        const at = col + offCol + dc
        if (glyph === BLANK || at < 1 || at >= cols - 1) continue
        const i = to * cols + at
        if (distance[i] <= GAP) continue
        // Its outline is the brightest of it.
        const edge = col === 0 || col === hull.cols - 1 || hullCells.glyphs[row * hull.cols + col - 1] === BLANK || hullCells.glyphs[row * hull.cols + col + 1] === BLANK
        glyphs[i] = glyph
        tones[i] = k * ECHO_LEVELS + Math.min((edge ? 1 : 0) + lit + (energy + kick > 0.5 ? 1 : 0), ECHO_LEVELS - 1)
      }
    }
  }
}
