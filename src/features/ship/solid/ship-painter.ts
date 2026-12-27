import { PORTAL } from "@/shared/lib/palette"
import type { ShipModel } from "../ships/models"
import { BLANK, createCells, readCells, type GlyphCells } from "./glyph-cells"
import { createGlyphSheet, type GlyphSheet } from "./glyph-sheet"
import { GLYPHS } from "./glyph-shapes"
import type { Pose } from "./projection"
import { createRaster, createRasterizer, SAMPLES_X, SAMPLES_Y } from "./rasterize"
import { ALL_TONES } from "./tones"

/**
 * Cells follow the ship's size, so a small one on a phone is the same picture in smaller characters: with fewer of them
 * its silhouette falls apart. Under 2 device px per stroke they would stop being characters, hence the floor.
 */
const FULL_SIZE = 108
const CELL = { w: 5, h: 6, font: 8.4 }
const MIN_CELL = 0.62
/** The canvas around a ship, in lengths: room for the nearest wing at any angle. */
const ROOM = 1.5

export interface ShipFrameSize {
  cols: number
  rows: number
  cellW: number
  cellH: number
  /** The canvas, in CSS px. The ship's centre is its centre. */
  width: number
  height: number
}

export function shipFrame(size: number): ShipFrameSize & { fontPx: number } {
  const scale = Math.min(Math.max(size / FULL_SIZE, MIN_CELL), 1)
  const [cellW, cellH] = [CELL.w * scale, CELL.h * scale]
  // An even count, so the centre is always on a corner between cells.
  const even = (n: number) => Math.ceil(n / 2) * 2
  const [cols, rows] = [even((size * ROOM) / cellW), even((size * ROOM) / cellH)]
  return { cols, rows, cellW, cellH, width: cols * cellW, height: rows * cellH, fontPx: CELL.font * scale }
}

/** The characters of a ship of this size. Shared by every ship drawn at it. Those away from the hull are only ink. */
export function shipSheet(doc: Document, size: number, dpr: number, away = false): GlyphSheet | null {
  return createGlyphSheet(doc, { glyphs: GLYPHS, tones: ALL_TONES, ...shipFrame(size), ground: away ? undefined : PORTAL.deep }, dpr)
}

/** Below these steps a turn cannot be seen in characters, so nothing is drawn again. */
const TURN_STEP = Math.PI / 150
const LEAN_STEP = Math.PI / 110
const GLOW_STEPS = 5
const BLANK_LOOK = 65535

export interface ShipPainter {
  readonly cells: GlyphCells
  readonly frame: ShipFrameSize
  /** Draws the ship if it looks different from the last time; returns whether it did. `glow` is the engines' thrust. */
  draw(pose: Pose, glow: number): boolean
  /** Leaves out the characters that are not in their cells (0 in `held`); null draws them all. */
  hold(held: Uint8Array | null): void
  /** Coarser turns, for a slow device. */
  setCoarse(coarse: boolean): void
}

export function createShipPainter(canvas: HTMLCanvasElement, sheet: GlyphSheet, model: ShipModel, size: number): ShipPainter | null {
  const frame = shipFrame(size)
  const { cols, rows, cellW, cellH } = frame
  const { dpr, tileW, tileH } = sheet
  canvas.width = Math.round(frame.width * dpr)
  canvas.height = Math.round(frame.height * dpr)
  canvas.style.width = `${frame.width}px`
  canvas.style.height = `${frame.height}px`
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const raster = createRaster(cols, rows)
  const rasterizer = createRasterizer(model.mesh)
  const cells = createCells(cols, rows)
  const xs = Array.from({ length: cols + 1 }, (_, i) => Math.round(i * cellW * dpr))
  const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round(i * cellH * dpr))
  /** What each cell of the canvas shows now. */
  const painted = new Uint16Array(cols * rows).fill(BLANK_LOOK)
  let drawn = ""
  let coarse = 1
  let held: Uint8Array | null = null

  function draw({ heading, pitch, roll }: Pose, glow: number) {
    const lean = LEAN_STEP * coarse
    const turn = TURN_STEP * coarse
    const steps = [Math.round(heading / turn), Math.round(pitch / lean), Math.round(roll / lean), Math.round(glow * GLOW_STEPS)]
    const wanted = steps.join()
    if (wanted === drawn) return false
    drawn = wanted
    const pose = { heading: steps[0] * turn, pitch: steps[1] * lean, roll: steps[2] * lean }
    const unit = size / 2
    rasterizer.draw(raster, pose, (unit * SAMPLES_X) / cellW, (unit * SAMPLES_Y) / cellH)
    readCells(raster, cells, steps[3] / GLOW_STEPS)
    paint()
    return true
  }

  /**
   * Only the cells that changed. Their tiles are opaque: the hull hides the stars behind it, and nothing around a cell
   * has to be drawn again with it.
   */
  function paint() {
    if (!ctx) return
    const { glyphs, tones } = cells
    for (let row = 0, i = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        const look = glyphs[i] === BLANK || (held && !held[i]) ? BLANK_LOOK : glyphs[i] * 256 + tones[i]
        if (look === painted[i]) continue
        painted[i] = look
        const x = xs[col], y = ys[row], w = xs[col + 1] - x, h = ys[row + 1] - y
        if (look === BLANK_LOOK) {
          ctx.clearRect(x, y, w, h)
          continue
        }
        sheet.ready(glyphs[i], tones[i])
        ctx.drawImage(sheet.canvas, glyphs[i] * tileW, tones[i] * tileH, w, h, x, y, w, h)
      }
    }
  }

  return {
    cells,
    frame,
    draw,
    hold(next) {
      if (!next && !held) return
      held = next
      paint()
    },
    setCoarse(value) {
      coarse = value ? 2 : 1
    },
  }
}
