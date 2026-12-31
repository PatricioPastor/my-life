import { PALETTE } from "@/shared/lib/palette"
import type { PaintId } from "../looks/paints"
import { DEFAULT_TRAIL, type TrailId } from "../looks/trails"
import type { ShipModel } from "../ships/models"
import { cellFrame, createCellCanvas, type CellFrame, type Margin } from "./cell-canvas"
import { createCells, readCells, type GlyphCells, type Reading } from "./glyph-cells"
import { createGlyphSheet, type GlyphSheet } from "./glyph-sheet"
import { GLYPHS } from "./glyph-shapes"
import type { Pose } from "./projection"
import { createRaster, createRasterizer, SAMPLES_X, SAMPLES_Y } from "./rasterize"
import { EDGE_TONES, shipGrounds, shipTones, wakeTones } from "./tones"

/**
 * Cells follow the ship's size, so a small one on a phone is the same picture in smaller characters: with fewer of them
 * its silhouette falls apart. Under 2 device px per stroke they would stop being characters, hence the floor.
 */
const FULL_SIZE = 108
const CELL = { w: 5, h: 6, font: 8.4 }
const MIN_CELL = 0.62
/** Seen close, in its cabin, it is made of more characters, and each one a little larger. */
const CLOSE_CELL = 1.3
const CLOSE_FROM = 150
/** The canvas around a ship, in lengths: room for the nearest wing at any angle. */
const ROOM = 1.5
/** Its outline is a lit line, and round it goes a thin band of night: over a galaxy, that is what cuts it out. */
export const READING: Reading = { full: 0.62, outline: 0.5, rim: 0.45, edge: EDGE_TONES }
const MARGIN: Margin = { color: PALETTE.void, share: 0.6 }

export interface ShipFrameSize extends CellFrame {
  fontPx: number
}

export function shipFrame(size: number): ShipFrameSize {
  const scale = size >= CLOSE_FROM ? CLOSE_CELL : Math.min(Math.max(size / FULL_SIZE, MIN_CELL), 1)
  return { ...cellFrame(size * ROOM, size * ROOM, CELL.w * scale, CELL.h * scale), fontPx: CELL.font * scale }
}

/** Each piece that comes off the hull has a line of night round it, as the whole ship has. */
const LOOSE = { inset: 0.12, edge: PALETTE.void }

/**
 * The characters of a ship of this size, in its paint and with its engines in the colours of its trail. Those `away` from
 * the hull take their ground with them, as pieces of it, and an outline is only ink; what they leave behind is of the trail.
 */
export function shipSheet(doc: Document, size: number, dpr: number, paint: PaintId, trail: TrailId = DEFAULT_TRAIL, away = false): GlyphSheet | null {
  const { cellW, cellH, fontPx } = shipFrame(size)
  const [all, grounds] = [shipTones(paint, trail), shipGrounds(paint, trail)]
  const tones = away ? [...all, ...wakeTones(paint, trail)] : all
  const ground = away ? grounds.map((color, tone) => (tone < EDGE_TONES ? color : undefined)) : grounds
  return createGlyphSheet(doc, { glyphs: GLYPHS, tones, cellW, cellH, fontPx, ground, ...(away ? LOOSE : {}) }, dpr)
}

/** Below these steps a turn cannot be seen in characters, so nothing is drawn again. */
const TURN_STEP = Math.PI / 150
const LEAN_STEP = Math.PI / 110
const GLOW_STEPS = 5
const ZOOM_STEPS = 60

export interface ShipPainter {
  readonly cells: GlyphCells
  readonly frame: ShipFrameSize
  /**
   * Draws the ship if it looks different from the last time; returns whether it did. `glow` is the engines' thrust. With a
   * `zoom` under 1 it is smaller in the same characters: it comes nearer by gaining them.
   */
  draw(pose: Pose, glow: number, zoom?: number): boolean
  /** How near its surface is at a point, in CSS px from its centre, as a perspective scale; 0 where it is not. */
  nearAt(x: number, y: number): number
  /** Leaves out the characters that are not in their cells (0 in `held`); null draws them all. */
  hold(held: Uint8Array | null): void
  /** Coarser turns, for a slow device. */
  setCoarse(coarse: boolean): void
}

export function createShipPainter(canvas: HTMLCanvasElement, sheet: GlyphSheet, model: ShipModel, size: number): ShipPainter | null {
  const frame = shipFrame(size)
  const { cols, rows, cellW, cellH } = frame
  const paper = createCellCanvas(canvas, sheet, frame, MARGIN)
  if (!paper) return null
  const raster = createRaster(cols, rows)
  const rasterizer = createRasterizer(model.mesh)
  const cells = createCells(cols, rows)
  let drawn = ""
  let coarse = 1
  let held: Uint8Array | null = null

  return {
    cells,
    frame,
    draw({ heading, pitch, roll }, glow, zoom = 1) {
      const lean = LEAN_STEP * coarse
      const turn = TURN_STEP * coarse
      const steps = [
        Math.round(heading / turn), Math.round(pitch / lean), Math.round(roll / lean), Math.round(glow * GLOW_STEPS), Math.round(zoom * ZOOM_STEPS),
      ]
      const wanted = steps.join()
      if (wanted === drawn) return false
      drawn = wanted
      const pose = { heading: steps[0] * turn, pitch: steps[1] * lean, roll: steps[2] * lean }
      const unit = (size / 2) * (steps[4] / ZOOM_STEPS)
      rasterizer.draw(raster, pose, (unit * SAMPLES_X) / cellW, (unit * SAMPLES_Y) / cellH)
      readCells(raster, cells, steps[3] / GLOW_STEPS, READING)
      paper.paint(cells, held)
      return true
    },
    nearAt(x, y) {
      const [col, row] = [Math.floor((x / cellW) * SAMPLES_X + raster.width / 2), Math.floor((y / cellH) * SAMPLES_Y + raster.height / 2)]
      return col < 0 || row < 0 || col >= raster.width || row >= raster.height ? 0 : raster.near[row * raster.width + col]
    },
    hold(next) {
      if (!next && !held) return
      held = next
      paper.paint(cells, held)
    },
    setCoarse(value) {
      coarse = value ? 2 : 1
    },
  }
}
