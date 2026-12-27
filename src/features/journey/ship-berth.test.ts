// @vitest-environment node
import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets"
import { estimateLabelWidth, labelSide } from "@/features/facets/label-side"
import { labelBox } from "@/features/facets/star-label"
import { ORB_SEED } from "@/features/orb/orb"
import { createOrbMotion } from "@/features/orb/orb-motion"
import { orbReach, orbTagLayout, tagCopies, type OrbTagLayout } from "@/features/orb/orb-tag"
import { explained } from "@/features/ship/aboard/boxes"
import { berthsFor, calmSpot, isClear, KEPT, type Box } from "@/features/ship/aboard/calm-spot"
import measured from "@/features/ship/aboard/measured-views.json"
import { resolveSkyParams } from "@/features/sky"
import { hintBox } from "./explore-hint"
import { planetBox, skyKeepOut, tagKeepOut } from "./sky-keep-out"
import { starCopy } from "./star-copy"

/** The ship is the only menu of the sky: with the real stars, names, memory star and planet, it always has its place. */
const VIEWS = [[1440, 900], [1024, 768], [390, 844], [360, 640]] as const
const params = resolveSkyParams("ember")
const planet = { x: params.planetX, y: params.planetY, radius: params.planetRadius }
const star = starCopy({ status: "anonymous" })

describe.each(VIEWS)("the ship's place at %i x %i", (width, height) => {
  const view = { width, height }
  const [full, tight] = berthsFor(view)

  it("is there at its normal size in the sky, wherever the memory star wanders and the sky leans, hint and all", () => {
    const motion = createOrbMotion({ seed: ORB_SEED, reduced: false })
    motion.setViewport(width, height, skyKeepOut(width, height, planet))
    let previous: OrbTagLayout | null = null
    let at: { x: number; y: number } = { x: width / 2, y: height }
    let moves = 0
    for (let t = 0; t < 20 * 60; t += 0.5) {
      const orb = motion.step(0.5, { held: false, active: true })
      const lean = { x: Math.round(34 * Math.sin(t / 9)), y: Math.round(34 * Math.cos(t / 13)) }
      const reach = orbReach(orb.lens, orb.zoom)
      const tag = orbTagLayout({ x: orb.x, y: orb.y, reach, ...view, copies: tagCopies(star.label, star.short, width), keepOut: tagKeepOut(width, height, lean, planet), previous })
      previous = tag
      const boxes: Box[] = [
        ...FACETS.flatMap((f) => {
          const [x, y] = [f.x * width + lean.x, (1 - f.y) * height + lean.y]
          return [{ left: x - 24, right: x + 24, top: y - 24, bottom: y + 24 }, labelBox(f, labelSide(f.x * width, estimateLabelWidth(f.name), width), lean, view)]
        }),
        { left: orb.x - reach, right: orb.x + reach, top: orb.y - reach, bottom: orb.y + reach },
        ...(tag ? [{ left: orb.x + tag.left, top: orb.y + tag.top, right: orb.x + tag.left + tag.width, bottom: orb.y + tag.top + tag.height }] : []),
        planetBox(planet, width, height, { x: 0, y: 0 }),
        ...(t < 30 ? [hintBox(width, height)] : []),
        ...(width >= 1024 ? [explained(view)] : []),
      ]
      if (isClear(at, boxes, full, view, KEPT)) continue
      const spot = calmSpot(view, boxes, full, at)
      if (!spot) throw new Error(`no place at ${t} s, memory star at ${orb.x.toFixed(0)},${orb.y.toFixed(0)}`)
      at = spot
      moves++
    }
    // Calm: it is not chased round the screen either.
    expect(moves).toBeLessThan(20)
  })

  const pages = measured[`${width}x${height}` as keyof typeof measured]
  it.each(Object.keys(pages) as (keyof typeof pages)[])("is there in the real %s, smaller before it is ever put away", (name) => {
    const boxes = pages[name].map(([left, top, right, bottom]) => ({ left, top, right, bottom }) as Box)
    const from = { x: width / 2, y: height / 2 }
    const normal = calmSpot(view, boxes, full, from)
    expect(normal ?? calmSpot(view, boxes, tight, from)).not.toBeNull()
    // Only a text that fills a phone leaves no room for it at its size.
    if (width >= 1024 || name === "place" || name === "memories") expect(normal).not.toBeNull()
  })
})
