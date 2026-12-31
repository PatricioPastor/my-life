import { FACETS, facetKeepOut, type Facet, type KeepOutRect } from "@/features/facets"
import { estimateLabelWidth, labelSide } from "@/features/facets/label-side"
import { LABEL_FROM_PX, LABEL_HALF_HEIGHT_PX, labelBox, otherSide } from "@/features/facets/star-label"
import type { KeepOut } from "@/features/rocks"
import { MAX_PARALLAX_PX, offsetOfPlace, type Offset } from "@/features/sky/world"

interface Planet {
  /** 0..1 stage fractions, y up, as the sky shader reads them. */
  x: number
  y: number
  /** Fraction of the short side. */
  radius: number
}

// The corners the memory star never wanders into: the ship rests there, and need not move out of its way.
const TOP_LEFT: KeepOutRect = { left: 0, top: 0, right: 210, bottom: 64 }
const BERTH_HEIGHT = 84
const LEFT_BERTH_WIDTH = 170
const RIGHT_BERTH_WIDTH = 420

// A facet's target as facet-stars.tsx draws it: 48px.
const STAR_HALF_PX = 24
// The label layer is read a frame late at most; it never moves this far in one.
const LAG_PX = 2

const REST: Offset = { x: 0, y: 0 }
/** Which names are on the other side of their star than where they rest (see star-label.ts). */
type Turned = (id: string) => boolean
const NONE_TURNED: Turned = () => false

const sideOf = (f: Facet, width: number, turned: Turned) => {
  const home = labelSide(f.x * width, estimateLabelWidth(f.name), width)
  return turned(f.id) ? otherSide(home) : home
}

/** The calm corners of the screen, which stay where they are when the sky moves. */
export function cornerBoxes(width: number, height: number): KeepOutRect[] {
  return [
    TOP_LEFT,
    { left: 0, top: height - BERTH_HEIGHT, right: LEFT_BERTH_WIDTH, bottom: height },
    { left: Math.max(0, width - RIGHT_BERTH_WIDTH), top: height - BERTH_HEIGHT, right: width, bottom: height },
  ]
}

/** The planet, which the sky draws and the page knows nothing of: at its copy nearest to the view, like everything here. */
export function planetBox({ x, y, radius }: Planet, width: number, height: number, pan: Offset): KeepOutRect {
  const at = offsetOfPlace({ x, y }, pan, { width, height })
  const cx = x * width + at.x
  const cy = (1 - y) * height + at.y
  const r = radius * Math.min(width, height)
  return { left: cx - r, top: cy - r, right: cx + r, bottom: cy + r }
}

/** The planet leans less than the stars do: it is farther (the depths of `shift` in shaders.ts, 0.8 and 1.2). */
const PLANET_LEANS = 0.8 / 1.2

/** The planet right where it is drawn, `lean` being that of the stars: what rings round it must be round it. */
export function planetDisc(planet: Planet, width: number, height: number, pan: Offset, lean: Offset): Offset & { radius: number } {
  const { left, right, top, bottom } = planetBox(planet, width, height, pan)
  return { x: (left + right) / 2 + lean.x * PLANET_LEANS, y: (top + bottom) / 2 + lean.y * PLANET_LEANS, radius: (right - left) / 2 }
}

/**
 * Everything the memory orb must keep clear of while it floats over the sky: the facet stars with their
 * labels, the calm corners and the planet. Boxes in CSS px, y down, on the screen: `pan` is how far the sky has been
 * moved, which takes the stars and the planet along and leaves the corners.
 */
export function skyKeepOut(width: number, height: number, planet?: Planet, pan = REST, turned = NONE_TURNED): KeepOutRect[] {
  const stars = FACETS.map((f) => {
    const box = facetKeepOut(f, width, height, sideOf(f, width, turned))
    const at = offsetOfPlace(f, pan, { width, height })
    return { left: box.left + at.x, top: box.top + at.y, right: box.right + at.x, bottom: box.bottom + at.y }
  })
  return [...stars, ...cornerBoxes(width, height), ...(planet ? [planetBox(planet, width, height, pan)] : [])]
}

const grown = ({ left, top, right, bottom }: KeepOutRect, by: number): KeepOut => ({
  left: left - by, top: top - by, right: right + by, bottom: bottom + by,
})

/**
 * What a rock never covers, of what does not move by itself. The stars with their names and the planet are where they
 * hang with the sky at rest, with room for all they can lean: a rock does not lean with them.
 */
export function rockKeepOut(width: number, height: number, planet?: Planet, turned = NONE_TURNED): KeepOut[] {
  const stars = FACETS.map((f) => {
    const name = labelBox(f, sideOf(f, width, turned), REST, { width, height })
    const [x, y] = [f.x * width, (1 - f.y) * height]
    const both = { left: Math.min(name.left, x - STAR_HALF_PX), right: Math.max(name.right, x + STAR_HALF_PX), top: y - STAR_HALF_PX, bottom: y + STAR_HALF_PX }
    return grown(both, MAX_PARALLAX_PX)
  })
  const corners = cornerBoxes(width, height).map((box) => ({ ...box, fixed: true }))
  return [...stars, ...corners, ...(planet ? [grown(planetBox(planet, width, height, REST), MAX_PARALLAX_PX * PLANET_LEANS)] : [])]
}

/**
 * Everything the orb's tag must not touch right now. Text on text is unreadable, so unlike the orb's berth (planned
 * ahead, from where the stars rest) this takes the stars and their names where they are drawn: `lean` is the parallax of
 * the label layer, up to 34px as the sky's lamp wanders, on a phone too, and `pan` how far the sky has been moved.
 */
export function tagKeepOut(
  width: number,
  height: number,
  lean: Offset,
  planet?: Planet,
  pan = REST,
  turned = NONE_TURNED,
): KeepOutRect[] {
  const facets = FACETS.flatMap((f): KeepOutRect[] => {
    const at = offsetOfPlace(f, pan, { width, height })
    const cx = f.x * width + at.x + lean.x
    const cy = (1 - f.y) * height + at.y + lean.y
    const right = sideOf(f, width, turned) === "right"
    const star = STAR_HALF_PX + LAG_PX
    const half = LABEL_HALF_HEIGHT_PX + LAG_PX
    const far = LABEL_FROM_PX + estimateLabelWidth(f.name) + LAG_PX
    return [
      { left: cx - star, top: cy - star, right: cx + star, bottom: cy + star },
      { left: right ? cx : cx - far, top: cy - half, right: right ? cx + far : cx, bottom: cy + half },
    ]
  })
  return [...facets, ...cornerBoxes(width, height), ...(planet ? [planetBox(planet, width, height, pan)] : [])]
}
