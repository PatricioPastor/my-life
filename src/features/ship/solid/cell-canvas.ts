import { BLANK, type GlyphCells } from "./glyph-cells"
import type { GlyphSheet } from "./glyph-sheet"

/** A grid of characters, and the size of its cells in CSS px. */
export interface CellFrame {
  cols: number
  rows: number
  cellW: number
  cellH: number
  /** All of it, in CSS px. What it draws is centred on its centre. */
  width: number
  height: number
}

/** An even count, so the centre is always on a corner between cells: two grids with the same cells and centre coincide. */
export function cellFrame(width: number, height: number, cellW: number, cellH: number): CellFrame {
  const even = (n: number) => Math.ceil(n / 2) * 2
  const [cols, rows] = [even(width / cellW), even(height / cellH)]
  return { cols, rows, cellW, cellH, width: cols * cellW, height: rows * cellH }
}

const BLANK_LOOK = 65535
/** Looks from here on are cells with only some of the margin: a bit for each side and corner a character is on. */
const MARGIN_LOOK = 65000 - 256

/** A band of one colour round everything drawn, which parts it from what is behind. */
export interface Margin {
  color: string
  /** How wide, as a share of a cell's width. */
  share: number
}

export interface CellCanvas {
  /** Draws the cells that changed since the last time. Those with a 0 in `held` are left out. */
  paint(cells: GlyphCells, held: Uint8Array | null): void
  clear(): void
}

/** A canvas of characters. Their tiles are opaque, so a cell can be drawn again alone. Null where there is no canvas. */
export function createCellCanvas(canvas: HTMLCanvasElement, sheet: GlyphSheet, frame: CellFrame, margin?: Margin): CellCanvas | null {
  const { cols, rows, cellW, cellH } = frame
  const { dpr, tileW, tileH } = sheet
  canvas.width = Math.round(frame.width * dpr)
  canvas.height = Math.round(frame.height * dpr)
  canvas.style.width = `${frame.width}px`
  canvas.style.height = `${frame.height}px`
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const xs = Array.from({ length: cols + 1 }, (_, i) => Math.round(i * cellW * dpr))
  const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round(i * cellH * dpr))
  /** What each cell of the canvas shows now. */
  const painted = new Uint16Array(cols * rows).fill(BLANK_LOOK)
  /** For each empty cell, the sides and corners where a character is: left, right, top, bottom, and the corners. */
  const beside = margin ? new Uint8Array(cols * rows) : null
  const band = margin ? Math.max(Math.round(margin.share * cellW * dpr), 1) : 0
  function measureMargin(glyphs: Uint8Array, held: Uint8Array | null) {
    if (!beside) return
    beside.fill(0)
    // The characters never reach the border of the grid, so every one has its eight neighbours.
    for (let row = 1; row < rows - 1; row++) {
      for (let i = row * cols + 1, end = i + cols - 2; i < end; i++) {
        if (glyphs[i] === BLANK || (held && !held[i])) continue
        beside[i + 1] |= 1
        beside[i - 1] |= 2
        beside[i + cols] |= 4
        beside[i - cols] |= 8
        beside[i + cols + 1] |= 16
        beside[i + cols - 1] |= 32
        beside[i - cols + 1] |= 64
        beside[i - cols - 1] |= 128
      }
    }
  }
  /** The same margin has the same number, so it is not drawn again: a corner a side already covers is left out. */
  const plain = Uint8Array.from({ length: 256 }, (_, s) => (s & 15) | (s & 5 ? 0 : s & 16) | (s & 6 ? 0 : s & 32) | (s & 9 ? 0 : s & 64) | (s & 10 ? 0 : s & 128))
  function fillMargin(sides: number, x: number, y: number, w: number, h: number) {
    if (!ctx || !margin) return
    ctx.fillStyle = margin.color
    const [bw, bh] = [Math.min(band, w), Math.min(band, h)]
    if (sides & 1) ctx.fillRect(x, y, bw, h)
    if (sides & 2) ctx.fillRect(x + w - bw, y, bw, h)
    if (sides & 4) ctx.fillRect(x, y, w, bh)
    if (sides & 8) ctx.fillRect(x, y + h - bh, w, bh)
    if (sides & 16) ctx.fillRect(x, y, bw, bh)
    if (sides & 32) ctx.fillRect(x + w - bw, y, bw, bh)
    if (sides & 64) ctx.fillRect(x, y + h - bh, bw, bh)
    if (sides & 128) ctx.fillRect(x + w - bw, y + h - bh, bw, bh)
  }
  return {
    paint({ glyphs, tones }, held) {
      measureMargin(glyphs, held)
      for (let row = 0, i = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++, i++) {
          const empty = glyphs[i] === BLANK || (held !== null && !held[i])
          const sides = empty && beside ? plain[beside[i]] : 0
          const look = !empty ? glyphs[i] * 256 + tones[i] : sides ? MARGIN_LOOK + sides : BLANK_LOOK
          if (look === painted[i]) continue
          painted[i] = look
          const x = xs[col], y = ys[row], w = xs[col + 1] - x, h = ys[row + 1] - y
          if (empty) {
            ctx.clearRect(x, y, w, h)
            if (sides) fillMargin(sides, x, y, w, h)
            continue
          }
          sheet.ready(glyphs[i], tones[i])
          ctx.drawImage(sheet.canvas, glyphs[i] * tileW, tones[i] * tileH, w, h, x, y, w, h)
        }
      }
    },
    clear() {
      painted.fill(BLANK_LOOK)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    },
  }
}
