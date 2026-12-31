/** The lowest density (buffer pixels per CSS px) the sky is drawn at: below it a star's thin rays could miss every row. */
const MIN_DENSITY = 2 / 3

/**
 * How many texels the film needs: one per cell of the grid, plus four spare rows and columns. A pan that stops in the
 * middle of a cell uses up one, a pixel is drawn from the four cells around it, so there is one more at each side, and the
 * first one is always even. The grid belongs to the sky: a pan moves it whole, dots and all, and the texture holds the
 * cells that are on the screen, from `firstCell` on. (The parallax moves the gas inside it, and the zoom scales the canvas.)
 */
export function cellGrid(cssW: number, cssH: number, pixel: number): { cols: number; rows: number } {
  const px = Math.max(pixel, 1)
  return { cols: Math.ceil(cssW / px) + 4, rows: Math.ceil(cssH / px) + 4 }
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

/** At most this many buffer pixels per step: 3 CSS px on the lowest quality, fine enough to follow a hand. */
const MAX_STEP = 3

/**
 * The step (CSS px) a pan moves by: whole buffer pixels, or every dot of the halftone would change shape on the way. Where
 * the canvas is scaled up it is the fewest that are also whole pixels of the screen, for the same reason.
 */
export function panStep(density: number, dpr: number): number {
  for (let n = 1; n <= MAX_STEP; n++) {
    const onScreen = (n / density) * dpr
    if (Math.abs(onScreen - Math.round(onScreen)) < 0.01) return n / density
  }
  return 1 / density
}

export const snapPan = (px: number, step: number): number => Math.round(px / step) * step + 0

/**
 * The first cell of an axis that a pixel may be drawn from once the picture has moved `pan` CSS px along it: the even one
 * before the first in view. The film takes its slope from pairs of cells, and this way a pan never pairs them anew.
 */
export const firstCell = (pan: number, pixel: number, density: number): number =>
  Math.floor((Math.floor((0.5 / density - pan) / Math.max(pixel, 1)) - 1) / 2) * 2
