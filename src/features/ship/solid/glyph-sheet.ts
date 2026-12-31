/** Every character in every tone, written with the browser's own text the first time it is needed; drawing copies from here. */
export interface GlyphSheet {
  readonly canvas: HTMLCanvasElement
  /** Size of one tile in device px. */
  readonly tileW: number
  readonly tileH: number
  readonly dpr: number
  /** Call it before copying a tile: writes it if this is its first time. */
  ready(glyph: number, tone: number): void
}

export interface GlyphSheetSpec {
  glyphs: readonly string[]
  tones: readonly string[]
  /** The cell each character sits in, and its font size, in CSS px. */
  cellW: number
  cellH: number
  fontPx: number
  /**
   * For cells that touch: each tile is opaque, on this colour, and exactly its cell, so a cell can be drawn again alone.
   * Without it a tile is only ink. A list is one for each tone, undefined for those that are only ink.
   */
  ground?: string | readonly (string | undefined)[]
  /** The ground fades out before the edge of its tile: a dot of dark and not a square, for what is thin and all around. */
  soft?: boolean
  /** The ground stops this far from each side of its tile, as a share of it, and what is left is of the `edge` colour. */
  inset?: number
  edge?: string
}

/** Half of a soft ground, as a share of its tile. */
const SOFT_DOT = 0.5
const FONT = "ui-monospace, Menlo, Consolas, monospace"

/** One column per character, one row per tone. Null where the browser gives no canvas. */
export function createGlyphSheet(doc: Document, spec: GlyphSheetSpec, dpr: number): GlyphSheet | null {
  const { glyphs, tones, cellW, cellH, fontPx, ground, soft, inset = 0, edge } = spec
  const canvas = doc.createElement("canvas")
  // Cells land on whole pixels, so some are one wider than others.
  const tileW = Math.ceil(cellW * dpr)
  const tileH = Math.ceil(cellH * dpr)
  canvas.width = tileW * glyphs.length
  canvas.height = tileH * tones.length
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.font = `700 ${fontPx * dpr}px ${FONT}`
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  /** Where each character's baseline goes so that its ink stays inside the cell, whatever the font. */
  const baselines = glyphs.map((glyph) => {
    const { actualBoundingBoxAscent: up = 0, actualBoundingBoxDescent: down = 0 } = ctx.measureText(glyph) ?? {}
    const wanted = tileH * 0.9
    if (up + down >= tileH) return (tileH + up - down) / 2
    return Math.min(Math.max(wanted, up), tileH - Math.max(down, 0))
  })
  /** The ground of the tile whose corner is at (0, 0). */
  function fillGround(color: string) {
    if (!ctx) return
    if (edge) {
      ctx.fillStyle = edge
      ctx.fillRect(0, 0, tileW, tileH)
    }
    ctx.fillStyle = color
    if (soft) {
      ctx.beginPath()
      ctx.ellipse(tileW / 2, tileH / 2, tileW * SOFT_DOT, tileH * SOFT_DOT, 0, 0, Math.PI * 2)
      ctx.globalAlpha = 0.86
      ctx.fill()
      ctx.globalAlpha = 1
    } else {
      const [x, y] = [Math.round(tileW * inset), Math.round(tileH * inset)]
      ctx.fillRect(x, y, tileW - 2 * x, tileH - 2 * y)
    }
  }
  const written = new Uint8Array(glyphs.length * tones.length)

  function ready(glyph: number, tone: number) {
    const at = tone * glyphs.length + glyph
    if (written[at] || !ctx) return
    written[at] = 1
    const [x, y] = [glyph * tileW, tone * tileH]
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, tileW, tileH)
    ctx.clip()
    const under = typeof ground === "string" ? ground : ground?.[tone]
    if (under) {
      ctx.translate(x, y)
      fillGround(under)
      ctx.translate(-x, -y)
    }
    ctx.fillStyle = tones[tone]
    ctx.fillText(glyphs[glyph], x + tileW / 2, y + baselines[glyph])
    ctx.restore()
  }
  return { canvas, tileW, tileH, dpr, ready }
}
