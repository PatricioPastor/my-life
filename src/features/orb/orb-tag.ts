import type { Rect } from "./orb-path"

export type OrbTagSide = "right" | "left" | "below" | "above"

export interface OrbTagLayout {
  side: OrbTagSide
  /** The copy that fits: one of the candidates it was given. */
  text: string
  lines: 1 | 2
  /** The tag's box, in CSS px from the orb's centre (y down). */
  left: number
  top: number
  width: number
  height: number
}

export interface OrbTagInput {
  /** The orb's centre in CSS px from the top-left of the sky. */
  x: number
  y: number
  /** How far the orb (with its ring) reaches from its centre right now (see `orbReach`). */
  reach: number
  width: number
  height: number
  /** What it may say, best first (see `tagCopies`). */
  copies: readonly string[]
  /** The boxes it must not touch: the same ones the orb floats clear of. */
  keepOut: readonly Rect[]
  /** Where the tag was on the last frame: it stays there while that still fits. */
  previous?: OrbTagLayout | null
}

/** Silkscreen at 12px with 0.08em tracking runs about 9px a glyph; err wide so the label never clips. */
export const TAG_GLYPH_PX = 10
/** The tag's line height (1.5 at 12px). */
export const TAG_LINE_PX = 18
/** A longer label wraps onto a second line. */
export const TAG_MAX_PX = 220
/** Air between the orb's ring and the tag: what a facet label keeps from the disc of its star (8 to 13px). */
export const TAG_GAP_PX = 12
/** Least distance from the tag to the edge of the screen. */
export const TAG_EDGE_PX = 12
/** The dashed ring of a locked star sits this far outside the lens (globals.css, .orb-lock-ring). */
export const ORB_RING_PX = 5
const NARROW_VIEWPORT_PX = 640
// Boxes may touch: a tag nudged exactly against one must not fail on a rounding error.
const TOUCH_PX = 1e-6

/** How far the orb reaches from its centre, ring included; it grows with the lens as the orb peeks. */
export const orbReach = (lens: number, zoom: number) => lens + ORB_RING_PX * zoom

/** What the tag may say, best first. A phone has room only for the short copy, always the same one. */
export function tagCopies(label: string, short: string | undefined, viewportWidth: number): string[] {
  if (!short) return [label]
  return viewportWidth < NARROW_VIEWPORT_PX ? [short] : [label, short]
}

/** The widest line, in glyphs, of the most even way to break `text` in two; Infinity for a single word. */
function halfLength(text: string): number {
  const words = text.split(" ")
  let best = Infinity
  for (let i = 1; i < words.length; i++) {
    best = Math.min(best, Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length))
  }
  return best
}

const SIDES: readonly OrbTagSide[] = ["right", "left", "below", "above"]

/**
 * Where the label that names the orb for visitors with no hover (touch) sits: beside the orb, else below or above it, on
 * the first spot that touches no keep-out box and no edge. Null when there is none: then nothing is drawn, because a
 * tag on top of a facet's label would make both unreadable. Nor when the orb itself is out of the view: they go together.
 */
export function orbTagLayout({ x, y, reach, width: vw, height: vh, copies, keepOut, previous }: OrbTagInput): OrbTagLayout | null {
  if (x < 0 || y < 0 || x > vw || y > vh) return null
  const out = reach + TAG_GAP_PX

  const touches = (a: Rect, b: Rect) =>
    a.left < b.right - TOUCH_PX && a.right > b.left + TOUCH_PX && a.top < b.bottom - TOUCH_PX && a.bottom > b.top + TOUCH_PX
  const free = (b: Rect) =>
    Math.min(b.left, b.top, vw - b.right, vh - b.bottom) >= TAG_EDGE_PX - TOUCH_PX && !keepOut.some((r) => touches(b, r))

  // The label starts centred on the orb along its side, and moves the least that clears what is there: never past the
  // orb, so it is always beside it (or over or under it) and still reads as its name.
  const nudged = (size: number, centre: number, slack: number, edges: readonly number[]) =>
    [-size / 2, ...edges.map((edge) => edge - centre)]
      .filter((from) => from <= slack && from + size >= -slack)
      .sort((a, b) => Math.abs(a + size / 2) - Math.abs(b + size / 2))

  const at = (text: string, lines: 1 | 2, side: OrbTagSide): OrbTagLayout | null => {
    const width = (lines === 1 ? text.length : halfLength(text)) * TAG_GLYPH_PX
    if (width > TAG_MAX_PX) return null
    const height = lines * TAG_LINE_PX
    const spots =
      side === "right" || side === "left"
        ? nudged(height, y, reach, keepOut.flatMap((r) => [r.bottom, r.top - height])).map((top) => ({
            left: side === "right" ? out : -out - width,
            top,
          }))
        : nudged(width, x, 0, [TAG_EDGE_PX, vw - TAG_EDGE_PX - width, ...keepOut.flatMap((r) => [r.right, r.left - width])]).map((left) => ({
            left,
            top: side === "below" ? out : -out - height,
          }))
    const spot = spots.find(({ left, top }) => free({ left: x + left, top: y + top, right: x + left + width, bottom: y + top + height }))
    return spot ? { side, text, lines, ...spot, width, height } : null
  }

  if (previous && copies.includes(previous.text)) {
    const same = at(previous.text, previous.lines, previous.side)
    if (same) return same
  }
  for (const text of copies) {
    for (const lines of [1, 2] as const) {
      for (const side of SIDES) {
        const layout = at(text, lines, side)
        if (layout) return layout
      }
    }
  }
  return null
}
