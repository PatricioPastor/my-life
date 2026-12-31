import { blend } from "@/features/ship/solid/perceptual"
import { WARP } from "@/shared/lib/palette"

/** What it is made of has its own characters: round ones, as something thick and wet. From the thinnest to the densest. */
export const THICK = [".", ":", "~", "c", "s", "o", "e", "O", "0", "8", "@"] as const
/** The four lines a crest runs along, by eighths of a turn from the horizontal. */
export const CRESTS = ["-", "\\", "|", "/"] as const
const SPARKS = ["*", "+", "x"] as const

export const WARP_GLYPHS: readonly string[] = [...THICK, ...CRESTS, ...SPARKS]
export const warpGlyph = (glyph: string) => WARP_GLYPHS.indexOf(glyph)

const { deep, moss, leaf, lime, core } = WARP
const between = (from: string, to: string, steps: number) => Array.from({ length: steps }, (_, i) => blend(from, to, i / steps))
/** From its rim to its middle, in steps that look even. */
export const WARP_TONES: readonly string[] = [
  ...between(deep, moss, 3), ...between(moss, leaf, 4), ...between(leaf, lime, 3), ...between(lime, core, 3), core,
]
