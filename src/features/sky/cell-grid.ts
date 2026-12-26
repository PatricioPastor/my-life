/** The lowest density (buffer pixels per CSS px) the sky is drawn at: below it a star's thin rays could miss every row. */
const MIN_DENSITY = 2 / 3

/**
 * How many texels the gas needs: one per cell of the grid, plus a spare row and column for rounding. The grid is fixed
 * to the canvas (the parallax moves the gas inside it, and the zoom scales the whole canvas), so no other margin is needed.
 */
export function cellGrid(cssW: number, cssH: number, pixel: number): { cols: number; rows: number } {
  const px = Math.max(pixel, 1)
  return { cols: Math.ceil(cssW / px) + 1, rows: Math.ceil(cssH / px) + 1 }
}

/**
 * Buffer pixels per CSS px at a quality scale. A reduced one lands on a whole number of buffer pixels per cell, so every
 * dot of the halftone keeps the same shape instead of beating against the grid.
 */
export function bufferDensity(dpr: number, pixel: number, scale: number): number {
  if (scale >= 1) return dpr
  const px = Math.max(pixel, 1)
  const perCell = Math.max(Math.round(px * dpr * scale), Math.ceil(px * MIN_DENSITY))
  return Math.min(perCell / px, dpr)
}
