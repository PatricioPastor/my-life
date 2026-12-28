import { hexToRgb } from "@/shared/lib/color"
import { EMBER_GAS, PALETTE, PORTAL } from "@/shared/lib/palette"
import { PAINTS, type Paint, type PaintId } from "../looks/paints"
import { MATERIALS, type Material } from "./mesh"

/** One colour toward another. */
export function mix(from: string, to: string, share: number): string {
  const [a, b] = [hexToRgb(from), hexToRgb(to)]
  return `#${a.map((v, i) => Math.round((v + (b[i] - v) * share) * 255).toString(16).padStart(2, "0")).join("")}`
}

const { ink: INK, signal: SIGNAL, void: VOID } = PALETTE
type Ramps = Record<Material, readonly string[]>

/** From shadow to light, for each material. The light of the cabin is the same in every paint. */
function rampsOf({ shadow, body, hull, accent, trail }: Paint): Ramps {
  const lit = mix(accent, INK, 0.3)
  return {
    hull: [
      shadow, mix(shadow, body, 0.36), mix(shadow, body, 0.7), body, mix(body, hull, 0.28), mix(body, hull, 0.58), hull,
    ],
    trim: [mix(shadow, accent, 0.06), mix(shadow, accent, 0.28), mix(shadow, accent, 0.52), mix(shadow, accent, 0.76), accent, lit],
    glass: [mix(shadow, SIGNAL, 0.45), mix(shadow, SIGNAL, 0.8), SIGNAL, SIGNAL, mix(SIGNAL, INK, 0.75)],
    nozzle: [mix(shadow, trail[3], 0.4), trail[3], trail[2], trail[1], trail[0]],
    port: [mix(VOID, shadow, 0.8), shadow],
  }
}

const [GOLD, CLAY, SANDY, BRONZE] = PORTAL.rings
const UMBER = EMBER_GAS.dusk
/** The embers' own, mixed by hand before there were other paints. */
const EMBERS: Ramps = {
  hull: [
    mix(UMBER, BRONZE, 0.42), mix(UMBER, SANDY, 0.5), mix(mix(UMBER, CLAY, 0.6), INK, 0.15), mix(mix(UMBER, CLAY, 0.75), INK, 0.42),
    mix(CLAY, INK, 0.62), mix(GOLD, INK, 0.86), INK,
  ],
  trim: [UMBER, mix(UMBER, BRONZE, 0.6), BRONZE, mix(BRONZE, SANDY, 0.6), SANDY, CLAY],
  glass: [mix(BRONZE, SIGNAL, 0.35), mix(BRONZE, SIGNAL, 0.75), SIGNAL, SIGNAL, mix(SIGNAL, INK, 0.75)],
  nozzle: [mix(UMBER, BRONZE, 0.3), BRONZE, SANDY, GOLD, INK],
  port: [mix(VOID, UMBER, 0.8), UMBER],
}

/** How many tones each material has, in every paint. */
export const TONE_STEPS: readonly number[] = MATERIALS.map((m) => EMBERS[m].length)
const STARTS = TONE_STEPS.map((_, i) => TONE_STEPS.slice(0, i).reduce((n, steps) => n + steps, 0))
export const toneId = (material: number, level: number) => STARTS[material] + level

const known = new Map<PaintId, readonly string[]>()
/** Every tone of a paint in one list, the rows of the glyph sheet. A tone keeps its place from one paint to another. */
export function shipTones(id: PaintId): readonly string[] {
  let tones = known.get(id)
  if (!tones) {
    const ramps = id === "brasa" ? EMBERS : rampsOf(PAINTS[id])
    tones = MATERIALS.flatMap((m) => ramps[m])
    known.set(id, tones)
  }
  return tones
}
