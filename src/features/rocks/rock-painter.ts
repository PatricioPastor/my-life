import { PALETTE } from "@/shared/lib/palette"
import { cellFrame, createCellCanvas, type CellFrame } from "@/features/ship/solid/cell-canvas"
import { BLANK, createCells, readCells } from "@/features/ship/solid/glyph-cells"
import { createGlyphSheet, type GlyphSheet } from "@/features/ship/solid/glyph-sheet"
import { unproject, viewMatrix, type Pose } from "@/features/ship/solid/projection"
import { toneId } from "@/features/ship/solid/tones"
import { createRaster, createRasterizer, SAMPLES_X, SAMPLES_Y } from "@/features/ship/solid/rasterize"
import type { Shard } from "./burst"
import { goldTone, hueTone, ROCK_GLYPHS, ROCK_TONES, rockGlyph, STONE, WHITE, whiteTone } from "./looks"
import { veinAt, type RockShape } from "./shapes"

/** Characters for each size of rock: smaller ones for a smaller rock, as a ship does. A screen with no more pixels to give keeps them larger. */
const CELL = { w: 5, h: 6, font: 8.4 }
const SCALES = [0.68, 0.84, 1] as const
const FINE_DPR = 1.5

export function cellScale(size: number, dpr: number): number {
  const step = size < 48 ? 0 : size < 74 ? 1 : 2
  return dpr >= FINE_DPR ? SCALES[step] * 0.9 : SCALES[step]
}

/** The sheets of characters, shared by every rock of a scale: those of a rock, which hide the sky, and those that fly. */
export interface Sheets {
  rock(scale: number): GlyphSheet | null
  loose(scale: number): GlyphSheet | null
  dispose(): void
}
export function createSheets(doc: Document, dpr: number): Sheets {
  const made = new Map<string, GlyphSheet | null>()
  const sheet = (scale: number, ground: string | undefined) => {
    const key = `${scale}${ground ?? ""}`
    let known = made.get(key)
    if (known === undefined) {
      const cell = { cellW: CELL.w * scale, cellH: CELL.h * scale, fontPx: CELL.font * scale }
      known = createGlyphSheet(doc, { glyphs: ROCK_GLYPHS, tones: ROCK_TONES, ...cell, ground }, dpr)
      made.set(key, known)
    }
    return known
  }
  return {
    rock: (scale) => sheet(scale, PALETTE.void),
    loose: (scale) => sheet(scale, undefined),
    dispose() {
      for (const one of made.values()) if (one) one.canvas.width = 0
      made.clear()
    },
  }
}

/** Where a shot broke it: a point of its surface, two fine cracks that leave from there, and how far they have got. */
export interface Crack {
  at: [number, number, number]
  ways: readonly [[number, number, number], [number, number, number]]
  /** In halves of a rock: past 2 it is all round. */
  reach: number
  /** A flash that runs along it, by how far it has got; none past the reach. */
  flash: number
}

export interface RockPainter {
  readonly frame: CellFrame
  readonly cell: { w: number; h: number }
  readonly scale: number
  /** Draws it if it looks different. A new `look` always does. */
  draw(pose: Pose, crack: Crack | null, look: number): boolean
  /** The point of the rock seen at (x, y), in px from its centre; false where there is none. */
  touch(x: number, y: number, out: [number, number, number]): boolean
  /** The rock as it is now, in loose characters. */
  shards(): Shard[]
}

const TURN_STEP = Math.PI / 105
/** Farther than anything: the rock is not there. */
const NOWHERE = 99
/** Along a vein, its colours go round this many times. */
const VEIN_TURNS = 2.3
/** Specks of gold, fixed in the stone: where three waves through it meet, which is in few places. */
const isSpeck = (x: number, y: number, z: number) => Math.sin(8.3 * x + 1.1) * Math.sin(9.1 * y + 2.3) * Math.sin(7.7 * z + 0.7) > 0.66
const LINES = ["-", "\\", "|", "/"].map(rockGlyph)
const CRYSTAL = ["*", "+", "x", "v", "^"].map(rockGlyph)
const HEART = rockGlyph("#")
/** The bare face of a half, from its border to its heart: white, light blue, green, pink, and crystals. */
const AGATE = [0.84, 0.68, 0.52, 0.34] as const

export function createRockPainter(canvas: HTMLCanvasElement, sheets: Sheets, { mesh, veins, cut, home }: RockShape, size: number, dpr: number): RockPainter | null {
  const scale = cellScale(size, dpr)
  const sheet = sheets.rock(scale)
  if (!sheet) return null
  const [w, h] = [CELL.w * scale, CELL.h * scale]
  const unit = size / 2
  const room = 2 * unit * mesh.radius * 1.07 + w * 2
  const frame = cellFrame(room, room, w, h)
  const paper = createCellCanvas(canvas, sheet, frame)
  if (!paper) return null
  const { cols, rows } = frame
  const raster = createRaster(cols, rows)
  const rasterizer = createRasterizer(mesh)
  const solid = createCells(cols, rows)
  const look = createCells(cols, rows)
  const cells = cols * rows
  /** How far each cell is from every vein and every crack, one sheet after another: a line is where that changes sign. */
  const SHEETS = veins.length + 2
  const far = new Float32Array(cells * SHEETS)
  /** The nearest of them, how far the crack has to go to get here, and how near the heart of the bare face it is. */
  const toCrack = new Float32Array(cells)
  const reached = new Float32Array(cells)
  const toHeart = new Float32Array(cells)
  const hues = new Float32Array(cells)
  const wasVein = new Uint8Array(cells)
  const specks = new Uint8Array(cells)
  const point: [number, number, number] = [0, 0, 0]
  let matrix = viewMatrix({ heading: 0, pitch: 0, roll: 0 })
  let drawn = ""

  /** A sample of the cell that the rock covers, the middle one if it does. */
  function sampleOf(cell: number): number {
    const [col, row] = [cell % cols, Math.floor(cell / cols)]
    const origin = row * SAMPLES_Y * raster.width + col * SAMPLES_X
    const middle = origin + 2 * raster.width + 2
    if (raster.near[middle] > 0) return middle
    for (let y = 0; y < SAMPLES_Y; y++) for (let x = 0; x < SAMPLES_X; x++) if (raster.near[origin + y * raster.width + x] > 0) return origin + y * raster.width + x
    return -1
  }
  function pointAt(sample: number) {
    const [sx, sy] = [(sample % raster.width) + 0.5, Math.floor(sample / raster.width) + 0.5]
    unproject(matrix, (((sx - raster.width / 2) / SAMPLES_X) * w) / unit, (((sy - raster.height / 2) / SAMPLES_Y) * h) / unit, raster.near[sample], point)
  }

  /** The stone in its own characters, and over it the bare face, the veins and the cracks. */
  function dress(crack: Crack | null) {
    toCrack.fill(1)
    toHeart.fill(NOWHERE)
    far.fill(NOWHERE)
    const [n0, n1, n2] = veins[1].n
    for (let i = 0; i < cells; i++) {
      if (solid.glyphs[i] === BLANK) {
        look.glyphs[i] = BLANK
        continue
      }
      const sample = sampleOf(i)
      pointAt(sample)
      look.glyphs[i] = STONE[solid.glyphs[i]]
      look.tones[i] = solid.tones[i]
      if (cut && raster.material[sample] === 1) {
        const { n, at, radius } = cut
        const [x, y, z] = [point[0] - n[0] * at, point[1] - n[1] * at, point[2] - n[2] * at]
        toHeart[i] = Math.hypot(x, y, z) / radius + 0.05 * Math.sin(7 * x + 5 * y) + 0.05 * Math.sin(8 * z - 4 * y + 2)
        continue
      }
      const [x, y, z] = [point[0] + home[0], point[1] + home[1], point[2] + home[2]]
      specks[i] = isSpeck(x, y, z) ? 1 : 0
      for (let v = 0; v < veins.length; v++) far[v * cells + i] = veinAt(veins[v], x, y, z)
      hues[i] = (x * n0 + y * n1 + z * n2 + z * 0.6) * VEIN_TURNS + matrix[8]
      if (!crack) continue
      const length = Math.hypot(x, y, z) || 1
      reached[i] = Math.hypot(x / length - crack.at[0], y / length - crack.at[1], z / length - crack.at[2])
      for (let k = 0; k < 2; k++) {
        const [a, b, c] = crack.ways[k]
        far[(veins.length + k) * cells + i] = a * x + b * y + c * z + 0.06 * Math.sin(9 * (x - y + z) + k)
      }
    }
    // The first vein is the one it opens along; a small rock has no room for more than that.
    const many = size < 40 ? 1 : size < 60 ? 2 : veins.length
    for (let i = 0; i < cells; i++) {
      if (look.glyphs[i] === BLANK) continue
      if (toHeart[i] < NOWHERE) {
        face(i)
        continue
      }
      let line = -1
      let main = false
      let open = false
      for (let v = 0; v < SHEETS; v++) {
        const isCrack = v >= veins.length
        if (isCrack ? !crack || reached[i] > crack.reach * 0.7 : v >= many && !crack) continue
        const turn = crossing(v * cells, i, wasVein[i] ? 0.68 : 0.52)
        toCrack[i] = Math.min(toCrack[i], Math.abs(far[v * cells + i]) / 0.42)
        if (turn < 0) continue
        line = turn
        main ||= v === 0
        open = crack !== null && reached[i] < crack.reach
        if (open) break
      }
      wasVein[i] = line < 0 ? 0 : 1
      const light = solid.tones[i] / (WHITE - 1)
      const level = light > 0.75 ? 3 : light > 0.45 ? 2 : light > 0.2 ? 1 : 0
      if (line < 0) {
        if (specks[i]) look.tones[i] = goldTone(level)
        // The stone beside an open crack takes some of its light.
        else if (crack && reached[i] < crack.reach && toCrack[i] < 0.34 && look.tones[i] < 5) look.tones[i] += 1
        continue
      }
      look.glyphs[i] = LINES[line]
      // Of its veins only the first is of gold, and the others are stone; what a crack lets out is light.
      if (!open || !crack) look.tones[i] = main || specks[i] ? goldTone(level) : solid.tones[i]
      else {
        const flash = crack.flash > 0 && Math.abs(reached[i] - crack.flash) < 0.3
        look.tones[i] = flash || reached[i] < 0.34 ? whiteTone(3) : hueTone(hues[i] * 1.4, 3)
      }
    }
  }

  const slope = (at: number, before: number, after: number) => {
    const [a, b, c] = [far[before], far[at], far[after]]
    return a < NOWHERE && c < NOWHERE ? (c - a) / 2 : c < NOWHERE ? c - b : a < NOWHERE ? b - a : 0
  }
  /** Whether a sheet crosses this cell, by how fast it comes and goes there, and which of the four lines it draws; -1 if not. */
  function crossing(sheet: number, i: number, wide: number): number {
    const at = sheet + i
    const [dx, dy] = [slope(at, at - 1, at + 1), slope(at, at - cols, at + cols)]
    if (Math.abs(far[at]) > wide * Math.max(Math.abs(dx), Math.abs(dy))) return -1
    const turn = Math.round(Math.atan2(dx / w, -dy / h) / (Math.PI / 4))
    return ((turn % 4) + 4) % 4
  }

  /** Inside it is a geode: bands of the prism's light round a heart of crystals. */
  function face(i: number) {
    wasVein[i] = 0
    toCrack[i] = 0
    const level = solid.tones[i] > toneId(1, 3) ? 3 : solid.tones[i] > toneId(1, 1) ? 2 : 1
    const [white, blue, green, pink] = AGATE
    const at = toHeart[i]
    const seed = (i * 7919) % 11
    if (at < pink) {
      look.tones[i] = whiteTone(seed > 5 ? 3 : 2)
      look.glyphs[i] = seed > 7 ? HEART : CRYSTAL[seed % 2]
      return
    }
    look.tones[i] = at > white ? whiteTone(level) : hueTone(at > blue ? 0 : at > green ? 2 : 4, level)
    // Its bands run round the heart.
    const side = (a: number, b: number) => (toHeart[a] < NOWHERE && toHeart[b] < NOWHERE ? toHeart[b] - toHeart[a] : 0)
    const [dx, dy] = [side(i, i + 1) || side(i - 1, i), side(i, i + cols) || side(i - cols, i)]
    const turn = Math.round(Math.atan2(dx / w, -dy / h) / (Math.PI / 4))
    look.glyphs[i] = at > white ? STONE[solid.glyphs[i]] : seed > 8 ? CRYSTAL[seed % CRYSTAL.length] : LINES[((turn % 4) + 4) % 4]
  }

  return {
    frame, scale, cell: { w, h },
    draw({ heading, pitch, roll }, crack, stage) {
      const steps = [Math.round(heading / TURN_STEP), Math.round(pitch / TURN_STEP), Math.round(roll / TURN_STEP)]
      const wanted = `${steps[0]},${steps[1]},${steps[2]},${stage}`
      if (wanted === drawn) return false
      drawn = wanted
      const pose = { heading: steps[0] * TURN_STEP, pitch: steps[1] * TURN_STEP, roll: steps[2] * TURN_STEP }
      matrix = viewMatrix(pose)
      rasterizer.draw(raster, pose, (unit * SAMPLES_X) / w, (unit * SAMPLES_Y) / h)
      readCells(raster, solid, 0)
      dress(crack)
      paper.paint(look, null)
      return true
    },
    touch(x, y, out) {
      const [sx, sy] = [Math.floor((x / w) * SAMPLES_X + raster.width / 2), Math.floor((y / h) * SAMPLES_Y + raster.height / 2)]
      if (sx < 0 || sy < 0 || sx >= raster.width || sy >= raster.height) return false
      const near = raster.near[sy * raster.width + sx]
      if (near === 0) return false
      unproject(matrix, x / unit, y / unit, near, out)
      for (let c = 0; c < 3; c++) out[c] += home[c]
      return true
    },
    shards() {
      const found: Shard[] = []
      for (let i = 0; i < look.glyphs.length; i++) {
        if (look.glyphs[i] === BLANK) continue
        found.push({
          x: ((i % cols) + 0.5) * w - frame.width / 2, y: (Math.floor(i / cols) + 0.5) * h - frame.height / 2,
          glyph: look.glyphs[i], tone: look.tones[i],
          crack: Math.min(toCrack[i], 1), side: far[i] >= 0 ? 1 : -1,
        })
      }
      return found
    },
  }
}
