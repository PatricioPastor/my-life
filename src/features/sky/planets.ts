import type { Size } from "./world"

/** Each one is drawn its own way (planet-glsl.ts), in this order. */
export const PLANET_IDS = ["planet", "ringed", "marble", "ember", "giant", "moon"] as const
export type PlanetId = (typeof PLANET_IDS)[number]

export interface Planet {
  id: PlanetId
  /** Where it hangs, in screens, y up. */
  x: number
  y: number
  /** Its body, as a share of the short side. */
  radius: number
  /** How far its rings go, in radiuses, across and up: 1 is a body with none. */
  reach: { x: number; y: number }
}

interface Hung extends Planet {
  /** On a screen that is taller than wide, where the names take most of the way across. */
  tall?: Partial<Pick<Planet, "x" | "y" | "radius">>
}

const BARE = { x: 1, y: 1 }

const HUNG: readonly Hung[] = [
  // Almost dark, with a rim of white light: what the stream falls to.
  { id: "planet", x: 0.87, y: 0.2, radius: 0.07, reach: BARE },
  // Gray and violet stripes, and a wide ring that sheds amber.
  { id: "ringed", x: 0.135, y: 0.3, radius: 0.078, reach: { x: 2.1, y: 1.2 }, tall: { x: 0.18, y: 0.19, radius: 0.06 } },
  // Small and blue, with a thin ring.
  { id: "marble", x: 0.92, y: 0.86, radius: 0.034, reach: { x: 1.9, y: 1.3 }, tall: { x: 0.9, radius: 0.045 } },
  // The only warm one.
  { id: "ember", x: 1.44, y: 0.62, radius: 0.085, reach: BARE },
  { id: "giant", x: -0.46, y: 0.42, radius: 0.135, reach: BARE },
  { id: "moon", x: 0.64, y: -0.46, radius: 0.055, reach: BARE },
]

/** The planets of the sky, as they hang on a screen of this size. */
export const planetsOf = ({ width, height }: Size): readonly Planet[] =>
  HUNG.map(({ tall, ...planet }) => (tall && height > width ? { ...planet, ...tall } : planet))
