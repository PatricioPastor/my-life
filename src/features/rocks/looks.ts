import { GOLD, MINERAL, NEBULA, PALETTE } from "@/shared/lib/palette"
import { EDGE_GLYPHS, GLYPHS, LIGHT_GLYPHS } from "@/features/ship/solid/glyph-shapes"
import { blend, fromOklch, toOklch } from "@/features/ship/solid/perceptual"

/** Stone has its own characters, from the thinnest to the densest: the grain of a ship is another. */
const GRAIN = [".", ",", ":", ";", "=", "c", "o", "%", "8", "&"] as const
/** What it is made of inside, and what comes out of it. */
const GLASS = ["*", "+", "x", "^", "v", "<", ">", "#", "@", "-", "\\", "|", "/"] as const

export const ROCK_GLYPHS: readonly string[] = [...new Set<string>([...GRAIN, ...EDGE_GLYPHS, ...GLASS])]
export const rockGlyph = (glyph: string) => ROCK_GLYPHS.indexOf(glyph)

/** The character of stone for each one the solids are drawn with. */
export const STONE = Uint8Array.from(GLYPHS, (glyph) => {
  const light = (LIGHT_GLYPHS as readonly string[]).indexOf(glyph)
  // "-" and "=" are also edges; there the grain is close enough.
  return rockGlyph((EDGE_GLYPHS as readonly string[]).includes(glyph) ? glyph : GRAIN[light])
})

/** Steps of light of everything that shines, from a glimmer to full. */
export const GLOWS = 4
/** Round the colors of the sky: from blush to magenta, violet, blue and cyan, and back over ice. No two that fight lie side by side. */
export const HUES = 6
const { blush, hot, cyan, ice } = NEBULA
const RING = [blush, blend(hot, blush, 0.3), "#A77BE8", "#7EA0F2", cyan, ice]

/** Darker glass has more colour, as in the arms of a galaxy. */
function glows(hex: string): string[] {
  const [l, c, h] = toOklch(hex)
  const deep = (share: number) => fromOklch(l * share, c * (c > 0.03 ? 1.75 : 1), h)
  return [deep(0.42), deep(0.62), deep(0.82), hex]
}

export const WHITE = MINERAL.length
export const HUE = WHITE + GLOWS
/** Every tone in one list, the rows of the sheet: stone from dark to light, white, each hue and gold, from a glimmer to full. */
export const ROCK_TONES: readonly string[] = [
  ...MINERAL, ...[0.34, 0.56, 0.78, 1].map((share) => blend(PALETTE.void, PALETTE.ink, share)), ...RING.flatMap(glows), ...GOLD,
]

export const whiteTone = (level: number) => WHITE + Math.min(Math.max(Math.round(level), 0), GLOWS - 1)
/** `hue` goes round: 0 blush, 2 violet, 4 cyan. */
export function hueTone(hue: number, level: number): number {
  const at = ((Math.round(hue) % HUES) + HUES) % HUES
  return HUE + at * GLOWS + Math.min(Math.max(Math.round(level), 0), GLOWS - 1)
}
export const goldTone = (level: number) => HUE + HUES * GLOWS + Math.min(Math.max(Math.round(level), 0), GOLD.length - 1)
/** As the light of a galaxy cools: `far` 0 is white, then blush, violet and blue, and cyan at 1. */
export const splitTone = (far: number, level: number) => (far < 0.2 ? whiteTone(level) : hueTone(((far - 0.2) / 0.8) * 4, level))
