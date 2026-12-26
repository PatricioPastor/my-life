import { describe, expect, it } from "vitest"
import type { Rect } from "./orb-path"
import { orbTagLayout, tagCopies, TAG_EDGE_PX, TAG_GAP_PX, TAG_GLYPH_PX, TAG_LINE_PX, TAG_MAX_PX, type OrbTagInput, type OrbTagLayout } from "./orb-tag"

const TODAY = "Agregar recuerdo"
const CTA = "Inicia sesión para ver los recuerdos"
const CTA_SHORT = "Inicia sesión"

const layout = (over: Partial<OrbTagInput> = {}) =>
  orbTagLayout({ x: 500, y: 400, reach: 46, width: 1024, height: 768, copies: [TODAY], keepOut: [], ...over })

/** Where the tag's box lands on screen. */
const box = (l: OrbTagLayout, x: number, y: number): Rect => ({ left: x + l.left, top: y + l.top, right: x + l.left + l.width, bottom: y + l.top + l.height })
const overlap = (a: Rect, b: Rect) => a.left < b.right - 1e-3 && a.right > b.left + 1e-3 && a.top < b.bottom - 1e-3 && a.bottom > b.top + 1e-3

describe("orbTagLayout", () => {
  it("sits to the right of the orb while there is room, and flips left at the right edge", () => {
    expect(layout({ x: 60 })!.side).toBe("right")
    expect(layout({ x: 960 })!.side).toBe("left")
  })

  it("leaves the same air past the orb's ring on every side", () => {
    expect(TAG_GAP_PX).toBeGreaterThanOrEqual(8)
    const blockSides = (n: number): Rect[] => [
      { left: 550, top: 330, right: 700, bottom: 470 },
      { left: 300, top: 330, right: 450, bottom: 470 },
      { left: 400, top: 450, right: 600, bottom: 520 },
    ].slice(0, n)
    const reach = 46
    const right = layout({ reach })!
    expect(right.left).toBe(reach + TAG_GAP_PX)
    const left = layout({ reach, keepOut: blockSides(1) })!
    expect([left.side, left.left + left.width]).toEqual(["left", -(reach + TAG_GAP_PX)])
    const below = layout({ reach, keepOut: blockSides(2) })!
    expect([below.side, below.top]).toEqual(["below", reach + TAG_GAP_PX])
    const above = layout({ reach, keepOut: blockSides(3) })!
    expect([above.side, above.top + above.height]).toEqual(["above", -(reach + TAG_GAP_PX)])
  })

  it("moves out with the orb as it grows into the peek, so it is never under the lens", () => {
    expect(layout({ reach: 92 })!.left).toBe(92 + TAG_GAP_PX)
  })

  it("budgets the real width and height of the copy: 10 px a glyph, 18 px a line, wrapped past the widest line", () => {
    expect(TAG_GLYPH_PX).toBeGreaterThanOrEqual(10)
    expect(layout()).toMatchObject({ text: TODAY, lines: 1, width: TODAY.length * TAG_GLYPH_PX, height: TAG_LINE_PX })
    const wrapped = layout({ copies: [CTA] })!
    expect(wrapped).toMatchObject({ lines: 2, width: "Inicia sesión para".length * TAG_GLYPH_PX, height: 2 * TAG_LINE_PX })
    expect(wrapped.width).toBeLessThanOrEqual(TAG_MAX_PX)
  })

  it("falls back to the shorter copy before giving up, and shows nothing rather than cover a label", () => {
    // A corridor only the short copy fits in.
    const walls: Rect[] = [
      { left: 0, top: 0, right: 1024, bottom: 340 },
      { left: 0, top: 460, right: 1024, bottom: 768 },
      { left: 0, top: 340, right: 440, bottom: 460 },
      { left: 700, top: 340, right: 1024, bottom: 460 },
    ]
    expect(layout({ copies: [CTA, CTA_SHORT], keepOut: walls })).toMatchObject({ text: CTA_SHORT })
    expect(layout({ copies: [CTA], keepOut: walls })).toBeNull()
  })

  it("stays where it is while it still fits, so a drifting orb does not make it hop between sides", () => {
    const start = layout({ x: 960 })!
    expect(start.side).toBe("left")
    // Back where the right side has room again: it keeps the left.
    expect(layout({ x: 500, previous: start })!.side).toBe("left")
    // And it leaves when something is in the way, or when the copy is not this one any more.
    expect(layout({ x: 500, previous: start, keepOut: [{ left: 300, top: 330, right: 450, bottom: 470 }] })!.side).toBe("right")
    expect(layout({ x: 500, previous: start, copies: [CTA] })!.text).toBe(CTA)
  })

  it("moves the least that clears a neighbour, still beside the orb, before it changes sides", () => {
    // A label just above the middle of the right side: the tag drops 6 px instead of hopping across.
    const l = layout({ keepOut: [{ left: 540, top: 360, right: 800, bottom: 397 }] })!
    expect(l.side).toBe("right")
    expect(400 + l.top).toBe(397)
  })

  it("never overlaps a box or leaves the screen, wherever the orb is", () => {
    const keepOut: Rect[] = [
      { left: 40, top: 120, right: 200, bottom: 184 },
      { left: 180, top: 320, right: 330, bottom: 384 },
    ]
    for (let x = 0; x <= 360; x += 6) {
      for (let y = 0; y <= 640; y += 8) {
        const l = layout({ x, y, reach: 32, width: 360, height: 640, copies: [CTA, CTA_SHORT], keepOut })
        if (!l) continue
        const b = box(l, x, y)
        expect(keepOut.some((r) => overlap(b, r)), `${x},${y}`).toBe(false)
        expect(Math.min(b.left, b.top, 360 - b.right, 640 - b.bottom), `${x},${y}`).toBeGreaterThanOrEqual(TAG_EDGE_PX - 1e-6)
      }
    }
  })
})

describe("tagCopies", () => {
  it("prefers the whole label where there is room, with the short one behind it", () => {
    expect(tagCopies(CTA, CTA_SHORT, 1440)).toEqual([CTA, CTA_SHORT])
  })

  it("uses only the short copy on a phone, so the words do not change as the orb drifts", () => {
    expect(tagCopies(CTA, CTA_SHORT, 390)).toEqual([CTA_SHORT])
    expect(tagCopies(TODAY, undefined, 390)).toEqual([TODAY])
  })
})
