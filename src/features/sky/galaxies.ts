import { NEBULA } from "@/shared/lib/palette"
import type { Size } from "./world"

/**
 * The tones of the gas, from the dark it comes out of to its core. Each cell of the sky is one of them, whole: two that
 * lie side by side are dithered, never blended.
 */
export const RAMPS = {
  rose: [NEBULA.dusk, NEBULA.plum, NEBULA.orchid, NEBULA.magenta, NEBULA.hot, "#F27BD2", NEBULA.blush, "#FFE6FC"],
  violet: [NEBULA.dusk, "#38205C", NEBULA.plum, "#603683", NEBULA.orchid, "#9A62B8", "#C99BE4", NEBULA.blush],
  ice: [NEBULA.dusk, "#26305F", NEBULA.night, "#5876BE", "#8AA6E3", NEBULA.ice, "#E3EBFF", "#F6F4FF"],
  cyan: [NEBULA.dusk, "#24325E", "#2B5A90", "#3C8FB6", NEBULA.cyan, "#A5ECF2", "#D9F8FB", "#F6F4FF"],
} as const
export type Ramp = keyof typeof RAMPS
export const RAMP_STEPS = 8
const RAMP_IDS = Object.keys(RAMPS) as Ramp[]
/** Sparks in the stream and what a planet sheds: never more than a cell here and there. */
export const SPARKS = [NEBULA.amber, NEBULA.coral] as const
/** Every tone in one list, as the shader has them. */
export const TONES: readonly string[] = [...RAMP_IDS.flatMap((id) => RAMPS[id]), ...SPARKS]
export const rampIndex = (id: Ramp) => RAMP_IDS.indexOf(id)

interface Arm {
  ramp: Ramp
  /** Its share of the way from one arm to the next. */
  wide: number
}

export interface Galaxy {
  /** Where its core is, in screens, y up, as everything that hangs in the sky (world.ts). */
  x: number
  y: number
  /** From its core to where its arms end, in `galaxyUnit`s. */
  radius: number
  /** Which way its long side lies, in radians against the clock, and how open it is seen: 1 is from right above. */
  lean: number
  open: number
  /** Which way it turns: 1 is against the clock. */
  spin: 1 | -1
  /** How tightly its arms are wound. */
  wind: number
  /** How far its core reaches, as a share of it. */
  core: number
  /** Two to four, in the order they go round. */
  arms: readonly Arm[]
}

/** All of them hang along the stream (`streamAt`), which goes from one to the next and round the world. */
export const GALAXIES: readonly Galaxy[] = [
  // The one the sky rests on: pink and violet, with one arm of ice.
  {
    x: 0.47, y: 0.53, radius: 0.8, lean: 0.42, open: 0.47, spin: 1, wind: 9.6, core: 0.12,
    arms: [{ ramp: "rose", wide: 0.5 }, { ramp: "ice", wide: 0.34 }, { ramp: "violet", wide: 0.5 }],
  },
  // Up and to the left: seen from above, cyan and magenta.
  {
    x: -0.42, y: 1.36, radius: 0.54, lean: -0.5, open: 0.8, spin: -1, wind: 6.4, core: 0.12,
    arms: [{ ramp: "cyan", wide: 0.42 }, { ramp: "rose", wide: 0.5 }],
  },
  // Down and to the right: almost on its edge, and cold.
  {
    x: 1.42, y: -0.36, radius: 0.66, lean: -0.62, open: 0.33, spin: 1, wind: 7, core: 0.12,
    arms: [{ ramp: "ice", wide: 0.48 }, { ramp: "violet", wide: 0.48 }],
  },
  // Two small ones, off the stream.
  {
    x: 1.3, y: 1.04, radius: 0.26, lean: 0.9, open: 0.6, spin: -1, wind: 4.6, core: 0.17,
    arms: [{ ramp: "violet", wide: 0.5 }, { ramp: "rose", wide: 0.46 }],
  },
  {
    x: -0.28, y: -0.2, radius: 0.3, lean: 0.2, open: 0.72, spin: 1, wind: 5, core: 0.15,
    arms: [{ ramp: "cyan", wide: 0.44 }, { ramp: "violet", wide: 0.5 }, { ramp: "ice", wide: 0.36 }],
  },
]

/** What the size of a galaxy is counted in, in CSS px: a screen's own, tall or wide, so on a phone they go past its sides. */
export const galaxyUnit = ({ width, height }: Size): number => Math.sqrt(width * height) * 0.79
