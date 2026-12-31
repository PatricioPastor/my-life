import { lineId, PARTICLE_GLYPHS, TRAIL_SLOTS, type TrailSlot } from "./alphabet"

export type Draw = (x: number, y: number, glyph: number, tone: number) => void

/** One particle of a trail with a form of its own. */
export interface Grain {
  x: number
  y: number
  /** Which way it goes, of length 1. */
  ux: number
  uy: number
  /** How much of its life is gone, 0 to 1. */
  share: number
  /** What makes it differ from the others: its size, its phase or its part, by its form. */
  own: number
  /** How large the ship is, 1 on a desktop. */
  span: number
}
/** Draws one in a few characters. */
export type Figure = (grain: Readonly<Grain>, draw: Draw) => void

const g = (glyph: string) => PARTICLE_GLYPHS.indexOf(glyph)
const t = (slot: TrailSlot) => TRAIL_SLOTS.indexOf(slot)
const TINT = [t("tint 1"), t("tint 2"), t("tint 3"), t("tint 4"), t("tint 5"), t("tint 6")]
const [DOT, COLON, PLUS, STAR, CROSS, RING, HASH, EQUALS, TICK] = [".", ":", "+", "*", "x", "o", "#", "=", "'"].map(g)
const [ACROSS, FALLS, UP, RISES] = ["-", "\\", "|", "/"].map(g)

/** A tongue of fire: it swings from side to side as it goes, and drags what is under it. */
const LICKS = [["@", "hot"], ["#", "hot"], ["#", "warm"], ["#", "warm"], ["*", "cool"], ["#", "cool"], ["*", "cold"], ["+", "cold"], ["'", "gone"]].map(
  ([glyph, slot]) => [g(glyph), t(slot as TrailSlot)] as const,
)
const lick: Figure = ({ x, y, ux, uy, share, own, span }, draw) => {
  const at = (s: number, back: number) => {
    const swing = Math.sin(own * Math.PI * 2 + s * 8) * (2 + 11 * s) * span
    const [glyph, tone] = LICKS[Math.min(Math.floor(s * LICKS.length), LICKS.length - 1)]
    draw(x - ux * back - uy * swing, y - uy * back + ux * swing, glyph, tone)
  }
  if (share < 0.6) {
    at(share + 0.24, -13 * span)
    at(share + 0.12, -6.5 * span)
  }
  at(share, 0)
}

/** A snowflake, that loses its points. */
const POINTS = [[1, 0, ACROSS], [-1, 0, ACROSS], [0.5, 0.87, FALLS], [-0.5, -0.87, FALLS], [0.5, -0.87, RISES], [-0.5, 0.87, RISES]] as const
const crystal: Figure = ({ x, y, share, own, span }, draw) => {
  const large = own > 0.45
  const [whole, reach] = [large ? 0.62 : 0.3, 7.5 * span * (large ? 1 : 0.86)]
  if (share < whole) {
    const tone = TINT[share < whole * 0.4 ? 1 : 2]
    for (const [dx, dy, glyph] of POINTS) draw(x + dx * reach, y + dy * reach, glyph, tone)
  }
  draw(x, y, share < whole ? STAR : share < 0.8 ? CROSS : DOT, TINT[share < whole ? 0 : share < 0.8 ? 2 : 3])
}

/** Bands side by side, across the way. `own` says which engine it comes from: 0 the only one, and with two each blows its half. */
const BAND = 6.5
const slice: Figure = ({ x, y, ux, uy, share, own, span }, draw) => {
  const [from, count] = own === 0 ? [0, 5] : own === 1 ? [3, 2] : [0, 3]
  const line = lineId(ux, uy)
  const gap = BAND * Math.min(span, 1.5)
  for (let i = 0; i < count; i++) {
    // They end one after another, the outer ones first.
    const left = share + Math.abs(i - (count - 1) / 2) * 0.06
    if (left > 1) continue
    const off = (i - (count - 1) / 2) * gap
    draw(x - uy * off, y + ux * off, left > 0.86 ? DOT : left > 0.7 ? COLON : left < 0.4 ? EQUALS : line, TINT[from + i])
  }
}

/** A bubble grows until it bursts. */
const bubble: Figure = ({ x, y, share, own, span }, draw) => {
  const radius = (3 + (4 + 7 * own) * Math.sqrt(share)) * span
  if (radius < 6 * span && share < 0.8) return draw(x, y, RING, TINT[1])
  const burst = share > 0.84
  const count = burst ? 5 : Math.max(Math.round((radius * Math.PI * 2) / 8), 6)
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.39
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const far = burst ? radius + (share - 0.84) * 40 * span : radius
    // The light falls on it from up and to the left.
    const lit = c + s < -0.7
    draw(x + c * far, y + s * far, burst ? DOT : lineId(-s, c), TINT[burst ? 3 : lit ? 0 : c + s < 0.6 ? 1 : 2])
  }
}

/** A star of four points, or only a spark of one. */
const star: Figure = ({ x, y, share, own, span }, draw) => {
  const large = own > 0.55
  if (large && share < 0.7) {
    // Its points grow and shrink once.
    const reach = (5 + 6 * Math.sin(Math.PI * Math.min(share / 0.7, 1))) * span
    const tone = TINT[share < 0.35 ? 1 : 2]
    draw(x, y - reach, UP, tone)
    draw(x, y + reach, UP, tone)
    draw(x - reach * 0.9, y, ACROSS, tone)
    draw(x + reach * 0.9, y, ACROSS, tone)
  }
  draw(x, y, share < 0.6 ? (large ? STAR : PLUS) : share < 0.85 ? PLUS : DOT, TINT[share < 0.25 ? 0 : share < 0.55 ? 1 : share < 0.8 ? 2 : 3])
}

/**
 * A square of a screen with few of them. Where it falls on their grid is the pool's to say. The grid is the cells of a
 * sheet, for a ship of the desktop's size (particle-layer.ts).
 */
export const PIXEL = { w: 7, h: 9 }
const PIXELS = [HASH, HASH, EQUALS, PLUS, DOT]
const pixel: Figure = ({ x, y, share, own, span }, draw) => {
  const level = Math.min(Math.max(Math.floor((share + (own - 0.5) * 0.34) * 5), 0), 4)
  const glyph = PIXELS[Math.min(Math.floor(share * 5), 4)]
  draw(x, y, glyph, TINT[level])
  if (share > 0.5 || own < 0.3) return
  // Most of them start as four of its cells.
  const [w, h] = [PIXEL.w * Math.min(span, 1), PIXEL.h * Math.min(span, 1)]
  draw(x + w, y, glyph, TINT[level])
  draw(x, y + h, glyph, TINT[level])
  draw(x + w, y + h, glyph, TINT[level])
}

/** Two threads that go round each other: the one in front is the lighter. `own` is how far round they are, in turns. */
const TWIST = { wide: 10, steep: 0.95 }
const strand: Figure = ({ x, y, ux, uy, share, own, span }, draw) => {
  const angle = own * Math.PI * 2
  const [s, c] = [Math.sin(angle), Math.cos(angle)]
  const wide = TWIST.wide * span * (0.7 + 0.6 * share)
  for (const side of c > 0 ? [-1, 1] : [1, -1]) {
    const off = side * s * wide
    const slope = -side * c * TWIST.steep
    const front = side * c > 0
    const glyph = share > 0.88 ? DOT : share > 0.74 ? TICK : lineId(ux - uy * slope, uy + ux * slope)
    draw(x - uy * off, y + ux * off, glyph, TINT[(side > 0 ? 0 : 2) + (front && share < 0.7 ? 0 : 1)])
  }
}

export const FIGURES = { lick, crystal, slice, bubble, star, pixel, strand } as const satisfies Record<string, Figure>
export type FigureKind = keyof typeof FIGURES
