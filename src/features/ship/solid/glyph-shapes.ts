import { SAMPLES_X, SAMPLES_Y } from "./rasterize"

/**
 * Where the ink of each character falls inside its cell, as strokes from (0, 0) at the top left to (1, 1). They are
 * written by hand instead of read from the font, so the same pose gives the same characters on every device.
 */
type Stroke = readonly [number, number, number, number]

const STROKES: Record<string, readonly Stroke[]> = {
  "-": [[0.12, 0.52, 0.88, 0.52]],
  "|": [[0.5, 0.02, 0.5, 0.98]],
  "/": [[0.1, 0.98, 0.9, 0.02]],
  "\\": [[0.1, 0.02, 0.9, 0.98]],
  "_": [[0.02, 0.97, 0.98, 0.97]],
  "=": [[0.12, 0.38, 0.88, 0.38], [0.12, 0.66, 0.88, 0.66]],
  "(": [[0.72, 0.02, 0.38, 0.3], [0.38, 0.3, 0.38, 0.72], [0.38, 0.72, 0.72, 0.98]],
  ")": [[0.28, 0.02, 0.62, 0.3], [0.62, 0.3, 0.62, 0.72], [0.62, 0.72, 0.28, 0.98]],
  ".": [[0.5, 0.86, 0.5, 0.86]],
  ",": [[0.52, 0.84, 0.4, 0.98]],
  "'": [[0.5, 0.08, 0.5, 0.3]],
  '"': [[0.32, 0.08, 0.32, 0.32], [0.68, 0.08, 0.68, 0.32]],
}

/** The first ones are plain straight lines: where one volume passes in front of another, only they are used. */
export const STRAIGHT = 4

/** Characters an edge can be drawn with. */
export const EDGE_GLYPHS = Object.keys(STROKES)

/** Characters a lit surface is filled with, from the thinnest to the densest. */
export const LIGHT_GLYPHS = [".", ":", "-", "+", "=", "o", "*", "%", "#", "@"] as const

/** Every character a ship uses, once; cells refer to them by index. */
export const GLYPHS: readonly string[] = [...new Set<string>([...LIGHT_GLYPHS, ...EDGE_GLYPHS])]

export const SAMPLES = SAMPLES_X * SAMPLES_Y
const PEN = 0.17

function inkOf(strokes: readonly Stroke[]): number[] {
  const ink: number[] = []
  for (let y = 0; y < SAMPLES_Y; y++) {
    for (let x = 0; x < SAMPLES_X; x++) {
      const [px, py] = [(x + 0.5) / SAMPLES_X, (y + 0.5) / SAMPLES_Y]
      let nearest = Infinity
      for (const [x0, y0, x1, y1] of strokes) {
        const [dx, dy] = [x1 - x0, y1 - y0]
        const along = dx || dy ? Math.min(Math.max(((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy), 0), 1) : 0
        nearest = Math.min(nearest, Math.hypot(px - x0 - along * dx, py - y0 - along * dy))
      }
      ink.push(Math.max(1 - nearest / (PEN * 1.6), 0))
    }
  }
  const length = Math.hypot(...ink) || 1
  return ink.map((v) => v / length)
}

/** The ink of every edge character, one after another, each with the same total weight. */
export const EDGE_INK = new Float32Array(EDGE_GLYPHS.flatMap((g) => inkOf(STROKES[g])))
export const EDGE_IDS = EDGE_GLYPHS.map((g) => GLYPHS.indexOf(g))
export const LIGHT_IDS = LIGHT_GLYPHS.map((g) => GLYPHS.indexOf(g))
