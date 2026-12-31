import { EDGE_IDS, EDGE_INK, LIGHT_IDS, SAMPLES, STRAIGHT } from "./glyph-shapes"
import { MATERIAL_ID, MATERIALS } from "./mesh"
import { SAMPLES_X, SAMPLES_Y, type Raster } from "./rasterize"
import { TONE_STEPS, toneId } from "./tones"

/** Nothing in this cell. */
export const BLANK = 255

/** The ship in characters: which one and in which tone, cell by cell. */
export interface GlyphCells {
  readonly cols: number
  readonly rows: number
  readonly glyphs: Uint8Array
  readonly tones: Uint8Array
}

export function createCells(cols: number, rows: number): GlyphCells {
  return { cols, rows, glyphs: new Uint8Array(cols * rows).fill(BLANK), tones: new Uint8Array(cols * rows) }
}

/** A cell the ship covers less than this is sky; once drawn, it stays until the ship covers clearly less. */
const MIN_COVER = 0.34
const KEEP_COVER = 0.26
/** One surface this much nearer than the next (as a share of its scale) is a separate volume in front of it. */
const CREASE_STEP = 0.022
/** A step of light has to be passed by this much before a cell changes, so nothing boils while a ship turns slowly. */
const LIGHT_HOLD = 0.24
/** The same for an edge: another character has to fit clearly better. */
const EDGE_HOLD = 1.12

/** Keeps `previous` while the level is still close to it. */
export function holdLevel(level: number, previous: number, steps: number, hold = LIGHT_HOLD): number {
  const wanted = Math.min(Math.max(Math.round(level), 0), steps - 1)
  if (previous < 0 || previous >= steps) return wanted
  return Math.abs(level - previous) < 0.5 + hold ? previous : wanted
}

/** The edge character that fits `wanted` best (per sample: ink there is good or bad), keeping `previous` if it nearly does. */
export function bestGlyph(wanted: Float32Array, previous: number, from = 0, to = EDGE_IDS.length): number {
  let best = EDGE_IDS[from]
  let bestScore = -Infinity
  let previousScore = -Infinity
  for (let g = from, at = from * SAMPLES; g < to; g++) {
    let score = 0
    for (let i = 0; i < SAMPLES; i++) score += EDGE_INK[at++] * wanted[i]
    if (EDGE_IDS[g] === previous) previousScore = score
    if (score > bestScore) {
      bestScore = score
      best = EDGE_IDS[g]
    }
  }
  return previousScore > 0 && previousScore * EDGE_HOLD >= bestScore ? previous : best
}

/** How a solid is read into characters where two kinds of solid differ: a stone and a ship. */
export interface Reading {
  /** Covered this much, a cell is the inside of it. */
  full: number
  /** Dimmest an outline can be. */
  outline: number
  /** How much lighter an outline square to the light is. */
  rim: number
  /** Added to the tone of an outline, which has tones of its own; 0 is none. */
  edge: number
}
const PLAIN: Reading = { full: 0.86, outline: 0.34, rim: 0, edge: 0 }
/** What the covered half of a cell adds up to when it is square to the light. */
const RIM_FULL = 1.4
/** How much of a cell has to be behind for the contact line to be drawn there, and how much light the shade leaves. */
const BEHIND_SHARE = 0.3
const CREASE_LIGHT = 0.4
const sampleAt = (origin: number, width: number, i: number) => origin + Math.floor(i / SAMPLES_X) * width + (i % SAMPLES_X)

const wanted = new Float32Array(SAMPLES)
const votes = new Float32Array(MATERIALS.length)
const WEIGHTS = MATERIALS.map((m) => (m === "hull" ? 1 : m === "lamp" ? 3 : 1.35))
/** For each sample of a cell, how far it is from the side the light comes from: what is covered away from it faces it. */
const AWAY = Float32Array.from({ length: SAMPLES }, (_, i) => {
  const [x, y] = [((i % SAMPLES_X) + 0.5) / SAMPLES_X - 0.5, (Math.floor(i / SAMPLES_X) + 0.5) / SAMPLES_Y - 0.5]
  return x * 0.63 + y * 0.78
})

/** The character for a cell the border of the ship crosses: ink belongs along the border, on the ship's side of it. */
function outlineGlyph({ near, width, height }: Raster, col: number, row: number, previous: number): number {
  const x0 = col * SAMPLES_X
  const y0 = row * SAMPLES_Y
  for (let i = 0; i < SAMPLES; i++) {
    const x = x0 + (i % SAMPLES_X)
    const y = y0 + Math.floor(i / SAMPLES_X)
    const at = y * width + x
    const border =
      (x > 0 && near[at - 1] === 0) || (x < width - 1 && near[at + 1] === 0) ||
      (y > 0 && near[at - width] === 0) || (y < height - 1 && near[at + width] === 0)
    wanted[i] = near[at] > 0 ? (border ? 1 : 0.3) : -0.75
  }
  return bestGlyph(wanted, previous)
}

/**
 * Where a volume passes in front of another, the one behind is in its shade, cut by a line along the contact. BLANK when
 * most of the cell is the one in front.
 */
function creaseGlyph({ near, solid, width }: Raster, origin: number, nearest: number, previous: number): number {
  let front = 0
  for (let i = 0; i < SAMPLES; i++) {
    const at = sampleAt(origin, width, i)
    if (near[at] === nearest) front = solid[at]
  }
  let behind = 0
  for (let i = 0; i < SAMPLES; i++) {
    const at = sampleAt(origin, width, i)
    const isBehind = near[at] > 0 && solid[at] !== front && near[at] < nearest * (1 - CREASE_STEP)
    if (isBehind) behind++
    wanted[i] = isBehind ? 1 : -0.35
  }
  return behind >= SAMPLES * BEHIND_SHARE ? bestGlyph(wanted, previous, 0, STRAIGHT) : BLANK
}

/** How squarely a border faces the light, from 0 (away from it, or along it) to 1. */
function facing(near: Float32Array, origin: number, width: number): number {
  let toLight = 0
  for (let i = 0; i < SAMPLES; i++) if (near[sampleAt(origin, width, i)] > 0) toLight += AWAY[i]
  return Math.min(Math.max(toLight / RIM_FULL, 0), 1)
}

/** Turns the samples into characters. `glow` (0 to 1) is how hard the engines are burning. */
export function readCells(raster: Raster, cells: GlyphCells, glow: number, { full, outline, rim, edge }: Reading = PLAIN): void {
  const { cols, rows, width, near, light, material, area } = raster
  const left = Math.floor(area[0] / SAMPLES_X)
  const right = Math.ceil(area[2] / SAMPLES_X)
  const top = Math.floor(area[1] / SAMPLES_Y)
  const bottom = Math.ceil(area[3] / SAMPLES_Y)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col
      if (row < top || row >= bottom || col < left || col >= right) {
        cells.glyphs[cell] = BLANK
        continue
      }
      const origin = row * SAMPLES_Y * width + col * SAMPLES_X
      let covered = 0
      let sum = 0
      let nearest = 0
      let farthest = Infinity
      for (let m = 0; m < votes.length; m++) votes[m] = 0
      for (let y = 0; y < SAMPLES_Y; y++) {
        for (let x = 0; x < SAMPLES_X; x++) {
          const at = origin + y * width + x
          const depth = near[at]
          if (depth === 0) continue
          covered++
          sum += light[at]
          // Small parts (windows, lamps) would lose every vote against the hull around them.
          const of = material[at]
          votes[of] += WEIGHTS[of]
          if (depth > nearest) nearest = depth
          if (depth < farthest) farthest = depth
        }
      }
      const previous = cells.glyphs[cell]
      if (covered < SAMPLES * (previous === BLANK ? MIN_COVER : KEEP_COVER)) {
        cells.glyphs[cell] = BLANK
        continue
      }
      let kind = 0
      for (let m = 1; m < votes.length; m++) if (votes[m] > votes[kind]) kind = m
      const lit = sum / covered
      const steps = TONE_STEPS[kind]
      const border = covered < SAMPLES * full
      const base = toneId(kind, 0) + (border ? edge : 0)
      const previousTone = previous === BLANK ? -1 : cells.tones[cell] - base

      let level = kind === MATERIAL_ID.nozzle ? glow * 0.75 + lit * 0.25 : lit
      if (border) {
        cells.glyphs[cell] = outlineGlyph(raster, col, row, previous)
        // Barely covered cells are dimmer, which softens the border; none goes dark, or the shadow side would melt into
        // the sky.
        level = Math.max(level * Math.min(0.5 + (0.7 * covered) / SAMPLES, 1), outline)
        if (rim > 0) level = Math.min(level + rim * facing(near, origin, width), 1)
      } else {
        const crease = nearest - farthest > CREASE_STEP * nearest ? creaseGlyph(raster, origin, nearest, previous) : BLANK
        if (crease !== BLANK) {
          cells.glyphs[cell] = crease
          level = lit * CREASE_LIGHT
        } else {
          const ramp = LIGHT_IDS.length
          cells.glyphs[cell] = LIGHT_IDS[holdLevel(level * ramp - 0.5, LIGHT_IDS.indexOf(previous), ramp)]
        }
      }
      cells.tones[cell] = base + holdLevel(level * steps - 0.5, previousTone, steps)
    }
  }
}
