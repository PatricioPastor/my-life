import { DIM_SHARE } from "./tunnel-math"

/**
 * The glyph atlas the GPU copies the tunnel's characters from. It is written by the browser's own text rasterizer, on
 * an opaque canvas, so it carries the same subpixel (LCD) coverage and hinting as text drawn straight on the tunnel.
 */

/** Horizontal positions within a pixel the rasterizer tells apart: a quarter each. Vertically it snaps to whole ones. */
export const PHASES = 4
/**
 * Grey each level's coverage is written with. The rasterizer thins or thickens text by its brightness, so the bright
 * and the dimmed glyphs each get a mask of their own; the shader divides the grey out again.
 */
export const ATLAS_INKS = [255, Math.round(255 * DIM_SHARE)] as const
/** Clear texels around the ink: antialiasing spills one, and the bloom reads the atlas four texels at a time. */
const MARGIN = 3

export interface GlyphMetrics {
  /** Advance, and the ink's extent around the center of the advance and the alphabetic baseline (CSS px). */
  width: number
  left: number
  right: number
  ascent: number
  descent: number
}

export interface AtlasLayout {
  tileW: number
  tileH: number
  /** Where a glyph's pen starts inside its tile (device px). */
  originX: number
  originY: number
  width: number
  height: number
}

const upTo4 = (n: number) => Math.ceil(n / 4) * 4

/** One column per glyph; one row per level and phase. All tiles share the size of the largest glyph. */
export function atlasLayout(glyphs: readonly GlyphMetrics[], dpr: number): AtlasLayout {
  let before = 0
  let after = 0
  let ascent = 0
  let descent = 0
  for (const g of glyphs) {
    before = Math.max(before, g.left - g.width / 2)
    after = Math.max(after, g.right + g.width / 2)
    ascent = Math.max(ascent, g.ascent)
    descent = Math.max(descent, g.descent)
  }
  const originX = Math.ceil(before * dpr) + MARGIN
  const originY = Math.ceil(ascent * dpr) + MARGIN
  // One more column for the phases, which push the ink right by up to three quarters of a pixel.
  const tileW = upTo4(originX + Math.ceil(after * dpr) + 1 + MARGIN)
  const tileH = upTo4(originY + Math.ceil(descent * dpr) + MARGIN)
  return { tileW, tileH, originX, originY, width: tileW * glyphs.length, height: tileH * PHASES * ATLAS_INKS.length }
}

/**
 * The part of its tile each glyph's ink can reach, as left, top, right and bottom texels: most of the tunnel is dots and
 * dashes, so drawing whole tiles would shade several times the pixels that show anything.
 */
export function inkBoxes(glyphs: readonly GlyphMetrics[], layout: AtlasLayout, dpr: number): number[] {
  return glyphs.flatMap((g) => [
    Math.max(Math.floor(layout.originX + (g.width / 2 - g.left) * dpr) - 1, 0),
    Math.max(Math.floor(layout.originY - g.ascent * dpr) - 1, 0),
    Math.min(Math.ceil(layout.originX + (g.width / 2 + g.right) * dpr) + 2, layout.tileW),
    Math.min(Math.ceil(layout.originY + g.descent * dpr) + 1, layout.tileH),
  ])
}

/** Sizes of `chars` in `font` (`size` CSS px), and how far below the vertical middle the baseline sits. */
export function measureGlyphs(ctx: CanvasRenderingContext2D, chars: readonly string[], font: string, size: number) {
  ctx.font = font
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const middle = ctx.measureText(chars[0]).actualBoundingBoxAscent
  ctx.textBaseline = "alphabetic"
  const or = (v: number | undefined, fallback: number) => (Number.isFinite(v) ? (v as number) : fallback)
  const glyphs = chars.map((c): GlyphMetrics => {
    const m = ctx.measureText(c)
    const width = or(m.width, size)
    return {
      width,
      left: or(m.actualBoundingBoxLeft, width / 2),
      right: or(m.actualBoundingBoxRight, width / 2),
      ascent: or(m.actualBoundingBoxAscent, size),
      descent: or(m.actualBoundingBoxDescent, size * 0.35),
    }
  })
  const baseline = Number.isFinite(middle) ? glyphs[0].ascent - middle : size * 0.35
  return { glyphs, baseline }
}

/** Writes every tile. `ctx` belongs to an opaque canvas of the layout's size. */
export function drawAtlas(ctx: CanvasRenderingContext2D, chars: readonly string[], font: string, layout: AtlasLayout, dpr: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, layout.width, layout.height)
  // The same font size and scale as text on the tunnel itself, so both rasterize alike.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.font = font
  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"
  ATLAS_INKS.forEach((ink, level) => {
    ctx.fillStyle = `rgb(${ink}, ${ink}, ${ink})`
    for (let phase = 0; phase < PHASES; phase++) {
      const y = (level * PHASES + phase) * layout.tileH + layout.originY
      chars.forEach((c, g) => ctx.fillText(c, (g * layout.tileW + layout.originX + phase / PHASES) / dpr, y / dpr))
    }
  })
}

/** The first family of a CSS list. next/font appends a metric fallback whose local font may not exist. */
export function primaryFamily(families: string): string {
  return families.split(",")[0].trim()
}
