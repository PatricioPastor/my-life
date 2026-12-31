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
  /** The shares of the view where the film is lit at all and where it is all lit, and its contours from the one to the other. */
  lit: number
  thick: number
  contours: number
  band: number
  bandAngle: number
  bandOffset: number
  bandWidth: number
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
  rippleSpeed: number
  vignette: number
  grain: number
  voidColor: string
  starColor: string
  /** Light blue, green, pink and pearl, exact: the colors of the stars by tint index, and of the film's bands. */
  starTints: readonly [string, string, string, string]
}

/**
 * The sky: a thin veil over a neutral near-black, like a film of soap. Its contours are lines of white whose light splits
 * into light blue, green and pink on one side, in that order, as through a prism. A few are strong, most are faint, and
 * between them there is void.
 */
export const SKY: SkyParams = {
  pixel: 6, dotMin: 0.12, dotMax: 0.5, levels: 7,
  scale: 1.7, warp: 1.5, drift: 0.035, lit: 0.4, thick: 0.13, contours: 4.1,
  band: 0.5, bandAngle: 1.05, bandOffset: 0.42, bandWidth: 0.34,
  stars: 1, twinkle: 1.4, starDrift: 1.2, seed: 11, spikeWidth: 1,
  planet: true, planetX: 0.87, planetY: 0.2, planetRadius: 0.07,
  parallax: 1, rippleSpeed: 420,
  vignette: 0.3, grain: 0.035,
  voidColor: PALETTE.void, starColor: PALETTE.ink,
  starTints: [PRISM.sky, PRISM.leaf, PRISM.rose, PRISM.pearl],
}

/** The sky with what is overridden. `pixel` is only honored inside 2..16, like the canvas. */
export function resolveSkyParams(overrides: Partial<SkyParams> = {}): SkyParams {
  const px = Number(overrides.pixel)
  return { ...SKY, ...overrides, pixel: px >= 2 && px <= 16 ? px : SKY.pixel }
}

/**
 * Static CSS stand-in for the shader when WebGL2 is unavailable: a few contours of the veil, each white and its three
 * colors, as images to lay over the void.
 */
export function skyFallbackGradient(p: SkyParams): string {
  const [sky, leaf, rose, pearl] = p.starTints
  const stop = (hex: string, light: number, at: number) => `${rgba(hex, Number(light.toFixed(2)))} ${Number(at.toFixed(1))}%`
  const band = (at: number, light: number) =>
    [
      `transparent ${at}%`, stop(pearl, light, at + 0.1), stop(pearl, light, at + 0.4), stop(sky, light * 0.55, at + 0.6),
      stop(leaf, light * 0.36, at + 1.5), stop(rose, light * 0.3, at + 2.3), `transparent ${at + 3}%`,
    ].join(", ")
  return (
    `radial-gradient(70% 95% at 0% 22%, ${band(22, 0.7)}, ${band(38, 0.35)}, ${band(46, 0.9)}, ${band(56, 0.3)}), ` +
    `radial-gradient(60% 50% at 82% 112%, ${band(48, 0.3)}, ${band(66, 0.6)})`
  )
}
