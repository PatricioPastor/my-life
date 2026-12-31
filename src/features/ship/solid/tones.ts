import { hexToRgb } from "@/shared/lib/color"
import { PALETTE } from "@/shared/lib/palette"
import { PAINTS, type Paint, type PaintId } from "../looks/paints"
import { MATERIALS, type Material } from "./mesh"
import { blend, fromOklch, toOklch } from "./perceptual"

/** One colour toward another. */
export function mix(from: string, to: string, share: number): string {
  const [a, b] = [hexToRgb(from), hexToRgb(to)]
  return `#${a.map((v, i) => Math.round((v + (b[i] - v) * share) * 255).toString(16).padStart(2, "0")).join("")}`
}

const { ink: INK, void: VOID } = PALETTE
type Ramps = Record<Material, readonly string[]>

/** The same colour in less light: as saturated as before, which is what keeps it from turning grey. */
function shade(color: string, share: number): string {
  const [l, c, h] = toOklch(color)
  return fromOklch(l * share, c, unripe(h))
}

/** Yellow turns olive in less light: a little nearer to orange, it is still yellow. */
const unripe = (hue: number) => (hue > 62 && hue < 118 ? hue - 16 : hue)

/** The same colour in more light, and still a colour: with white in it red turns pink, so it goes toward yellow instead. */
function lighten(color: string, share: number): string {
  const [l, c, h] = toOklch(color)
  return fromOklch(l + (1 - l) * share, c, h > 10 && h < 75 ? h + 16 * share : h)
}

/** From shadow to light, for each material. */
function rampsOf({ shadow, body, hull, accent, glass, trail }: Paint): Ramps {
  const deep = shade(accent, 0.52)
  return {
    hull: [
      shadow, blend(shadow, body, 0.42), blend(shadow, body, 0.8), blend(body, hull, 0.06), blend(body, hull, 0.28), blend(body, hull, 0.62), hull,
    ],
    trim: [deep, blend(deep, accent, 0.34), blend(deep, accent, 0.68), accent, lighten(accent, 0.3), lighten(accent, 0.6)],
    glass: [shade(glass, 0.62), shade(glass, 0.82), glass, blend(glass, INK, 0.35), INK],
    nozzle: [trail[3], trail[2], trail[2], trail[1], trail[0]],
    port: [shade(glass, 0.7), glass],
    lamp: [trail[1], INK],
  }
}

/** Under the characters of each material, how light their ground is: from the shadow to the light, and always darker than them. */
const GROUND: Record<Material, readonly [number, number]> = {
  hull: [0.4, 0.84], trim: [0.42, 0.8], glass: [0.5, 0.72], nozzle: [0.5, 0.8], port: [0.5, 0.6], lamp: [0.6, 0.7],
}

/** Less colour than this is none. */
const PALE = 0.06
/** How many tones each material has, in every paint. */
const STEPS: Record<Material, number> = { hull: 7, trim: 6, glass: 5, nozzle: 5, port: 2, lamp: 2 }
export const TONE_STEPS: readonly number[] = MATERIALS.map((m) => STEPS[m])
const STARTS = TONE_STEPS.map((_, i) => TONE_STEPS.slice(0, i).reduce((n, steps) => n + steps, 0))
export const toneId = (material: number, level: number) => STARTS[material] + level
/** The outline has the same tones over the void, this many places after. */
export const EDGE_TONES = TONE_STEPS.reduce((n, steps) => n + steps, 0)

interface Looks {
  tones: readonly string[]
  grounds: readonly string[]
}
const known = new Map<PaintId, Looks>()
function looksOf(id: PaintId): Looks {
  let looks = known.get(id)
  if (!looks) {
    const paint = PAINTS[id]
    const ramps = rampsOf(paint)
    const inside = MATERIALS.flatMap((m) => ramps[m])
    const grounds = MATERIALS.flatMap((m) =>
      ramps[m].map((tone, i, { length }) => {
        const [low, high] = GROUND[m]
        const [l, c, h] = toOklch(tone)
        const share = low + ((high - low) * i) / Math.max(length - 1, 1)
        // A tone that is nearly white has no colour of its own to be dark in: its ground takes that of what it lies on.
        const [, base, hue] = toOklch(m === "trim" ? (toOklch(paint.accent)[1] < PALE ? paint.shadow : paint.accent) : m === "hull" ? paint.body : m === "nozzle" || m === "lamp" ? paint.trail[2] : paint.glass)
        return fromOklch(l * share, Math.max(c, base * 0.75), unripe(c < PALE ? hue : h))
      }),
    )
    looks = { tones: [...inside, ...inside], grounds: [...grounds, ...inside.map(() => VOID)] }
    known.set(id, looks)
  }
  return looks
}

/** Every tone of a paint in one list, the rows of the glyph sheet. A tone keeps its place from one paint to another. */
export const shipTones = (id: PaintId): readonly string[] => looksOf(id).tones
/** What is under a character of each tone, so that no sky shows through the hull. */
export const shipGrounds = (id: PaintId): readonly string[] => looksOf(id).grounds
