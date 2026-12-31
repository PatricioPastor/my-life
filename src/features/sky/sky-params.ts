import { NEBULA, PALETTE } from "@/shared/lib/palette"

export interface SkyParams {
  pixel: number
  dotMin: number
  dotMax: number
  levels: number
  stars: number
  twinkle: number
  starDrift: number
  seed: number
  spikeWidth: number
  parallax: number
  rippleSpeed: number
  vignette: number
  grain: number
  voidColor: string
  starColor: string
  /** Ice, cyan, blush and pearl, exact: the colors of the stars by tint index. */
  starTints: readonly [string, string, string, string]
}

/**
 * The sky: tilted galaxies made of square cells, from a dark plum to a core that is nearly white, joined by a loose stream
 * that goes round the world; planets, and a clean void between them. What hangs in it is in galaxies.ts and planets.ts.
 */
export const SKY: SkyParams = {
  pixel: 6, dotMin: 0.12, dotMax: 0.5, levels: 7,
  stars: 0.6, twinkle: 1.4, starDrift: 1.2, seed: 11, spikeWidth: 1,
  parallax: 1, rippleSpeed: 420,
  vignette: 0.22, grain: 0.012,
  voidColor: PALETTE.void, starColor: PALETTE.ink,
  starTints: [NEBULA.ice, NEBULA.cyan, NEBULA.blush, NEBULA.pearl],
}

/** The sky with what is overridden. `pixel` is only honored inside 2..16, like the canvas. */
export function resolveSkyParams(overrides: Partial<SkyParams> = {}): SkyParams {
  const px = Number(overrides.pixel)
  return { ...SKY, ...overrides, pixel: px >= 2 && px <= 16 ? px : SKY.pixel }
}
