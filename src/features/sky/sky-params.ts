import { rgba } from "@/shared/lib/color"
import { PALETTE, PRISM } from "@/shared/lib/palette"

export interface SkyParams {
  pixel: number
  dotMin: number
  dotMax: number
  levels: number
  scale: number
  warp: number
  drift: number
  density: number
  threshold: number
  softness: number
  band: number
  bandAngle: number
  bandOffset: number
  bandWidth: number
  haze: number
  stars: number
  twinkle: number
  starDrift: number
  seed: number
  spikeWidth: number
  planet: boolean
  planetX: number
  planetY: number
  planetRadius: number
  parallax: number
  lens: number
  lensRadius: number
  lensPush: number
  rippleSpeed: number
  vignette: number
  grain: number
  /** How the gas is drawn (texture.ts). */
  texture: number
  voidColor: string
  starColor: string
  /** The gas is a thin film that splits the light. Where round its three hues it starts, in turns, and how many it makes across the cloud. */
  filmTurn: number
  filmZones: number
  /**
   * The rest is measured in bodies of gas, 0 its rim and 1 its body (gasBody): the turns it makes from one to the other, and
   * between which two its color gives way to pearl.
   */
  filmBands: number
  filmWhiteFrom: number
  filmWhiteTo: number
  /** OKLab lightness of the thinnest gas, and where it is all lit. */
  filmDim: number
  filmRise: number
  /** How much of the dots' light the cell behind them takes: less of it leaves smaller, crisper points on black. */
  filmGlow: number
  filmSkyColor: string
  filmLeafColor: string
  filmRoseColor: string
  filmPearlColor: string
  /** Exact sparkle colors by tint index 0..3 (STAR_COLORS). */
  starTints: readonly [string, string, string, string]
}

/**
 * The sky: white gas whose rims split into light blue, green and pink, in that order, as light through a prism, over a
 * neutral near-black. Its dots are small and its edges soft, so its light is points on black and white never fills a cell.
 */
export const SKY: SkyParams = {
  pixel: 6, dotMin: 0.12, dotMax: 0.5, levels: 7,
  scale: 1.7, warp: 1.5, drift: 0.035, density: 0.46, threshold: 0.6, softness: 0.7,
  band: 0.5, bandAngle: 1.05, bandOffset: 0.42, bandWidth: 0.34, haze: 0.8,
  stars: 1, twinkle: 1.4, starDrift: 1.2, seed: 11, spikeWidth: 1,
  planet: true, planetX: 0.87, planetY: 0.2, planetRadius: 0.07,
  parallax: 1, lens: 0.55, lensRadius: 170, lensPush: 0.3, rippleSpeed: 420,
  vignette: 0.3, grain: 0.035, texture: 0,
  voidColor: PALETTE.void, starColor: PALETTE.ink,
  filmTurn: 0.85, filmZones: 0.35, filmBands: -1.4, filmWhiteFrom: 0.55, filmWhiteTo: 0.95,
  filmDim: 0.6, filmRise: 0.4, filmGlow: 0.4,
  filmSkyColor: "#86CDFB", filmLeafColor: "#9BEBD0", filmRoseColor: "#FFA9CF", filmPearlColor: "#F6F8FC",
  starTints: [PRISM.sky, PRISM.leaf, PRISM.rose, PRISM.pearl],
}

/** The sky with what is overridden. `pixel` is only honored inside 2..16, like the canvas. */
export function resolveSkyParams(overrides: Partial<SkyParams> = {}): SkyParams {
  const px = Number(overrides.pixel)
  return { ...SKY, ...overrides, pixel: px >= 2 && px <= 16 ? px : SKY.pixel }
}

/** Static CSS stand-in for the shader when WebGL2 is unavailable: a white cloud with its three thin rims, and a far veil. */
export function skyFallbackGradient(p: SkyParams): string {
  const [pearl, sky, leaf, rose] = [p.filmPearlColor, p.filmSkyColor, p.filmLeafColor, p.filmRoseColor]
  return (
    `radial-gradient(60% 45% at 12% 88%, ${rgba(pearl, 0.5)} 0%, ${rgba(pearl, 0.3)} 24%, ${rgba(sky, 0.2)} 36%, ${rgba(leaf, 0.12)} 46%, ${rgba(rose, 0.1)} 56%, transparent 74%), ` +
    `radial-gradient(40% 30% at 80% 30%, ${rgba(pearl, 0.16)} 0%, ${rgba(sky, 0.1)} 34%, ${rgba(rose, 0.07)} 52%, transparent 70%), ${p.voidColor}`
  )
}
