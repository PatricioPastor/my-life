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

export interface CellCanvas {
  /** Draws the cells that changed since the last time. Those with a 0 in `held` are left out. */
  paint(cells: GlyphCells, held: Uint8Array | null): void
  clear(): void
}

/** A canvas of characters. Their tiles are opaque, so a cell can be drawn again alone. Null where there is no canvas. */
export function createCellCanvas(canvas: HTMLCanvasElement, sheet: GlyphSheet, frame: CellFrame): CellCanvas | null {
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
  return {
    paint({ glyphs, tones }, held) {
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
    },
    clear() {
      painted.fill(BLANK_LOOK)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    },
  }
}
