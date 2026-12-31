// @vitest-environment node
import { describe, expect, it } from "vitest"
import type { Visitor } from "@/features/auth"
import { FACETS, type KeepOutRect } from "@/features/facets"
import { labelSide, estimateLabelWidth } from "@/features/facets/label-side"
import { labelBox, labelTurned } from "@/features/facets/star-label"
import { orbClear } from "@/features/orb/orb-cover"
import { createOrbMotion, orbMetrics } from "@/features/orb/orb-motion"
import { ORB_SEED } from "@/features/orb/orb"
import { orbReach, orbTagLayout, tagCopies, type OrbTagLayout } from "@/features/orb/orb-tag"
import { planetsOf, resolveSkyParams } from "@/features/sky"
import { driftPos } from "@/features/sky/drift"
import { offsetOf, offsetOfPlace, worldSize } from "@/features/sky/world"
import { cornerBoxes, skyKeepOut, tagKeepOut } from "./sky-keep-out"
import { starCopy } from "./star-copy"

/**
 * The rule behind S4's label: at every point the orb wanders through, on the sky it really wanders (same seed, same
 * keep-out, same frame loop), its tag covers no facet star or label, no calm corner and no edge, and it is on screen. The
 * facets are taken where they are drawn: their layer rides the sky's parallax, which wanders by itself with no hand on
 * it (a phone included), so a star is up to 34 px from its anchor.
 */
const VIEWPORTS = [
  [360, 640],
  [360, 800],
  [390, 844],
  [412, 915],
  [768, 1024],
  [1024, 768],
  [1440, 900],
] as const
const VISITORS: Visitor[] = [
  { status: "approved", username: "ana" },
  { status: "anonymous" },
  { status: "pending", username: "ana" },
  { status: "rejected", username: "ana" },
]
const DT = 0.1
const MINUTES = 40
const MAX_SHIFT = 34

type Shift = { x: number; y: number }
/** The label layer's shift with no hand on the sky, as create-sky-renderer.ts drives it. */
const idleShift = (t: number): Shift => {
  const [x, y] = driftPos(t * 0.6)
  return { x: Math.floor((x - 0.5) * 2 * params.parallax * 1.2 * 28), y: -Math.floor((y - 0.5) * 2 * params.parallax * 1.2 * 28) }
}
/** A star's 48 px target and its name (from 20 px off its centre, about 9.2 px a glyph), as facet-stars.tsx draws them. */
const drawnFacets = (width: number, height: number, shift: Shift): KeepOutRect[] =>
  FACETS.flatMap((f) => {
    const cx = f.x * width + shift.x
    const cy = (1 - f.y) * height + shift.y
    const w = f.name.length * 9.2
    const right = labelSide(f.x * width, estimateLabelWidth(f.name), width) === "right"
    return [
      { left: cx - 24, top: cy - 24, right: cx + 24, bottom: cy + 24 },
      { left: right ? cx + 20 : cx - 20 - w, top: cy - 9, right: right ? cx + 20 + w : cx - 20, bottom: cy + 9 },
    ]
  })

const params = resolveSkyParams()
const overlap = (a: KeepOutRect, b: KeepOutRect) => a.left < b.right - 1e-3 && a.right > b.left + 1e-3 && a.top < b.bottom - 1e-3 && a.bottom > b.top + 1e-3

function wander(width: number, height: number, each: (at: { x: number; y: number; reach: number; t: number }) => void, held?: (t: number) => boolean) {
  const motion = createOrbMotion({ seed: ORB_SEED, reduced: false })
  motion.setViewport(width, height, skyKeepOut(width, height, planetsOf({ width, height })))
  for (let i = 0; i < (MINUTES * 60) / DT; i++) {
    const frame = motion.step(DT, { held: held?.(i * DT) ?? false, active: true })
    each({ x: frame.x, y: frame.y, reach: orbReach(frame.lens, frame.zoom), t: i * DT })
  }
}

describe("the memory star's label along its path", () => {
  describe.each(VIEWPORTS)("%i x %i", (width, height) => {
    it.each(VISITORS)("is on screen and clear of every facet star and label ($status)", (visitor) => {
      const star = starCopy(visitor)
      const copies = tagCopies(star.label, star.short, width)
      let previous: OrbTagLayout | null = null
      let hidden = 0
      wander(width, height, ({ x, y, reach, t }) => {
        const shift = idleShift(t)
        const keepOut = tagKeepOut(width, height, shift, planetsOf({ width, height }))
        const tag = orbTagLayout({ x, y, reach, width, height, copies, keepOut, previous })
        previous = tag
        if (!tag) {
          hidden++
          return
        }
        const box = { left: x + tag.left, top: y + tag.top, right: x + tag.left + tag.width, bottom: y + tag.top + tag.height }
        if (drawnFacets(width, height, shift).some((r) => overlap(box, r))) throw new Error(`"${tag.text}" covers a facet with the orb at ${x.toFixed(0)},${y.toFixed(0)}`)
        if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) throw new Error(`off screen at ${x.toFixed(0)},${y.toFixed(0)}`)
      })
      expect(hidden).toBe(0)
    })

    it("never covers a facet while the orb is held and peeking, with the sky pulled to any corner (it may step aside)", () => {
      const copies = tagCopies(starCopy({ status: "anonymous" }).label, starCopy({ status: "anonymous" }).short, width)
      wander(
        width,
        height,
        ({ x, y, reach, t }) => {
          const corner = Math.floor(t / 10) % 4
          const shift = { x: corner % 2 ? MAX_SHIFT : -MAX_SHIFT, y: corner < 2 ? MAX_SHIFT : -MAX_SHIFT }
          const tag = orbTagLayout({ x, y, reach, width, height, copies, keepOut: tagKeepOut(width, height, shift, planetsOf({ width, height })) })
          if (!tag) return
          const box = { left: x + tag.left, top: y + tag.top, right: x + tag.left + tag.width, bottom: y + tag.top + tag.height }
          if (drawnFacets(width, height, shift).some((r) => overlap(box, r))) throw new Error(`covers a facet at ${x.toFixed(0)},${y.toFixed(0)}`)
        },
        (t) => t % 10 > 7,
      )
    })
  })

  it("keeps the short copy inside the accessible name, and still says it asks to sign in", () => {
    for (const visitor of VISITORS) {
      const { label, short } = starCopy(visitor)
      if (short) expect(label.toLowerCase()).toContain(short.toLowerCase())
    }
    expect(starCopy({ status: "anonymous" })).toMatchObject({ label: "Inicia sesión para ver los recuerdos", short: "Inicia sesión" })
    expect(starCopy({ status: "loading" })).toEqual(starCopy({ status: "anonymous" }))
  })
})

/** The same, all over the sky: the orb belongs to it, so a pan carries it along, into the corners and out of the view. */
describe.each([[360, 640], [390, 844], [1024, 768], [1440, 900]] as const)("the memory star in a panned sky at %i x %i", (width, height) => {
  const size = { width, height }
  const star = starCopy({ status: "anonymous" })
  const copies = tagCopies(star.label, star.short, width)
  const world = worldSize(size)
  // Near the resting view, all round the world and across its seams.
  const pans = [-3.3, -0.5, -0.3, -0.12, 0, 0.12, 0.3, 0.5].flatMap((x) => [-0.5, -0.2, -0.1, 0, 0.1, 0.2, 2.5].map((y) => ({ x: x * world.x, y: y * world.y })))
  const corners = cornerBoxes(width, height)

  it("never shows in a calm corner, and never shows less than whole where it rests", () => {
    const { clearance } = orbMetrics(width, height)
    wander(width, height, ({ x, y, reach: out, t }) => {
      if (Math.round(t * 10) % 7) return
      const lens = out - 5
      expect(orbClear({ x, y }, lens, clearance, corners)).toBe(1)
      for (const pan of pans) {
        const own = offsetOf({ x, y }, pan, size)
        const at = { x: x + own.x, y: y + own.y }
        if (orbClear(at, lens, clearance, corners) === 0) continue
        const near = corners.some((c) => Math.hypot(Math.max(c.left - at.x, 0, at.x - c.right), Math.max(c.top - at.y, 0, at.y - c.bottom)) < lens - 1e-6)
        if (near) throw new Error(`in a corner at ${at.x.toFixed(0)},${at.y.toFixed(0)}`)
      }
    })
  })

  it("keeps its label off the names where they are drawn, out of the corners and off the edge, and lets it go with the star", () => {
    const turned = (pan: Shift) => (id: string) => {
      const f = FACETS.find((o) => o.id === id)!
      return labelTurned({ restX: f.x * width, panX: offsetOfPlace(f, pan, size).x, labelWidth: estimateLabelWidth(f.name), width, turned: false })
    }
    wander(width, height, ({ x, y, reach: out, t }) => {
      if (Math.round(t * 10) % 11) return
      const lean = idleShift(t)
      for (const pan of pans) {
        const own = offsetOf({ x, y }, pan, size)
        const at = { x: x + own.x, y: y + own.y }
        const isTurned = turned(pan)
        const tag = orbTagLayout({ ...at, reach: out, width, height, copies, keepOut: tagKeepOut(width, height, lean, planetsOf(size), pan, isTurned) })
        if (!tag) continue
        const box = { left: at.x + tag.left, top: at.y + tag.top, right: at.x + tag.left + tag.width, bottom: at.y + tag.top + tag.height }
        const where = `${at.x.toFixed(0)},${at.y.toFixed(0)}`
        if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) throw new Error(`its star is out of the view at ${where}`)
        if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) throw new Error(`cut at ${where}`)
        if (corners.some((c) => overlap(box, c))) throw new Error(`in a corner at ${where}`)
        for (const f of FACETS) {
          const home = labelSide(f.x * width, estimateLabelWidth(f.name), width)
          const side = isTurned(f.id) ? (home === "left" ? "right" : "left") : home
          const star = offsetOfPlace(f, pan, size)
          if (overlap(box, labelBox(f, side, { x: star.x + lean.x, y: star.y + lean.y }, size))) throw new Error(`on ${f.id} at ${where}`)
        }
      }
    })
  })
})
