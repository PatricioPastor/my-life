/** The characters of what flies, and what each of its tones is for. */

/**
 * The ship's own tones, from the mouth of an engine to nothing, follow its trail; what it stirs in the sky (dust, loose
 * stars, a star that rings) keeps the colours of the sky; and the last ones are those of a trail with a form of its own.
 */
export const TRAIL_SLOTS = [
  "hot", "warm", "cool", "cold", "gone", "puff", "puff thin", "puff last", "sky white", "sky ice", "sky cyan", "sky pink", "sky dim",
  "tint 1", "tint 2", "tint 3", "tint 4", "tint 5", "tint 6",
] as const
export type TrailSlot = (typeof TRAIL_SLOTS)[number]
export const TINTS = TRAIL_SLOTS.filter((slot) => slot.startsWith("tint"))

/** Drawn along a movement, by its direction. */
export const LINES = ["-", "\\", "|", "/"] as const
export const PARTICLE_GLYPHS: readonly string[] = ["@", "#", "*", "+", ":", ".", "o", "=", "x", "'", ...LINES]

const lineAt = (vx: number, vy: number) => ((Math.round(Math.atan2(vy, vx) / (Math.PI / 4)) % 4) + 4) % 4
/** The character that runs along (vx, vy) on the screen, and its place in PARTICLE_GLYPHS. */
export const lineGlyph = (vx: number, vy: number): string => LINES[lineAt(vx, vy)]
const FIRST_LINE = PARTICLE_GLYPHS.indexOf(LINES[0])
export const lineId = (vx: number, vy: number): number => FIRST_LINE + lineAt(vx, vy)
