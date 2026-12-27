import { hexToRgb } from "@/shared/lib/color"
import { EMBER_GAS, PALETTE, PORTAL } from "@/shared/lib/palette"
import { MATERIALS, type Material } from "./mesh"

/** One token toward another. The ship has no colour of its own: every tone lies between two of the site's. */
function mix(from: string, to: string, share: number): string {
  const [a, b] = [hexToRgb(from), hexToRgb(to)]
  return `#${a.map((v, i) => Math.round((v + (b[i] - v) * share) * 255).toString(16).padStart(2, "0")).join("")}`
}

const [GOLD, CLAY, SANDY, BRONZE] = PORTAL.rings
const { ink: INK, signal: SIGNAL } = PALETTE
const UMBER = EMBER_GAS.dusk

/** From shadow to light. */
const RAMPS: Record<Material, readonly string[]> = {
  hull: [
    mix(UMBER, BRONZE, 0.42), mix(UMBER, SANDY, 0.5), mix(mix(UMBER, CLAY, 0.6), INK, 0.15), mix(mix(UMBER, CLAY, 0.75), INK, 0.42),
    mix(CLAY, INK, 0.62), mix(GOLD, INK, 0.86), INK,
  ],
  trim: [UMBER, mix(UMBER, BRONZE, 0.6), BRONZE, mix(BRONZE, SANDY, 0.6), SANDY, CLAY],
  // The cabin, with its light on: the one yellow light of the ship.
  glass: [mix(BRONZE, SIGNAL, 0.35), mix(BRONZE, SIGNAL, 0.75), SIGNAL, SIGNAL, mix(SIGNAL, INK, 0.75)],
  nozzle: [mix(UMBER, BRONZE, 0.3), BRONZE, SANDY, GOLD, INK],
  // The other windows are dark.
  port: [mix(PORTAL.deep, UMBER, 0.8), UMBER],
}

export const TONES: readonly (readonly string[])[] = MATERIALS.map((m) => RAMPS[m])
const STARTS = TONES.map((_, i) => TONES.slice(0, i).reduce((n, ramp) => n + ramp.length, 0))

/** Every tone in one list, the rows of the glyph sheet. */
export const ALL_TONES: readonly string[] = TONES.flat()
export const toneId = (material: number, level: number) => STARTS[material] + level
