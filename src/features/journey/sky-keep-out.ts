import { FACETS, facetKeepOut, type KeepOutRect } from "@/features/facets"
import { estimateLabelWidth, labelSide } from "@/features/facets/label-side"

interface Planet {
  /** 0..1 stage fractions, y up, as the sky shader reads them. */
  x: number
  y: number
  /** Fraction of the short side. */
  radius: number
}

// The name mark (top-10 left-12) and the replay control (bottom-7 left-9) as they sit on screen.
const NAME_MARK: KeepOutRect = { left: 0, top: 0, right: 210, bottom: 64 }
const CONTROLS_WIDTH = 170
const CONTROLS_HEIGHT = 84
// The account control (bottom right): "Cerrar sesión" after a username of up to 30 characters.
const ACCOUNT_WIDTH = 420

// A facet as facet-stars.tsx draws it: a 48px target, and its name from 20px off the star's centre on a 24px row.
const STAR_HALF_PX = 24
const LABEL_FROM_PX = 20
const LABEL_HALF_HEIGHT_PX = 12
// The label layer is read a frame late at most; it never moves this far in one.
const LAG_PX = 2

/** What does not move with the sky: the name mark, the controls at both bottom corners and the planet. */
function fixedBoxes(width: number, height: number, planet?: Planet): KeepOutRect[] {
  const boxes: KeepOutRect[] = [
    NAME_MARK,
    { left: 0, top: height - CONTROLS_HEIGHT, right: CONTROLS_WIDTH, bottom: height },
    { left: Math.max(0, width - ACCOUNT_WIDTH), top: height - CONTROLS_HEIGHT, right: width, bottom: height },
  ]
  if (planet) {
    const cx = planet.x * width
    const cy = (1 - planet.y) * height
    const r = planet.radius * Math.min(width, height)
    boxes.push({ left: cx - r, top: cy - r, right: cx + r, bottom: cy + r })
  }
  return boxes
}

/**
 * Everything the memory orb must keep clear of while it floats over the sky: the facet stars with their
 * labels, the name mark, the controls at both bottom corners and the planet. Boxes in CSS px, y down.
 */
export function skyKeepOut(width: number, height: number, planet?: Planet): KeepOutRect[] {
  return [...FACETS.map((f) => facetKeepOut(f, width, height)), ...fixedBoxes(width, height, planet)]
}

/**
 * Everything the orb's tag must not touch right now. Text on text is unreadable, so unlike the orb's berth (planned
 * ahead, from where the stars rest) this takes the stars and their names where they are drawn: `shift` is what the
 * label layer has moved by, up to 34px as the sky's lamp wanders, on a phone too.
 */
export function tagKeepOut(width: number, height: number, shift: { x: number; y: number }, planet?: Planet): KeepOutRect[] {
  const facets = FACETS.flatMap((f): KeepOutRect[] => {
    const cx = f.x * width + shift.x
    const cy = (1 - f.y) * height + shift.y
    const labelWidth = estimateLabelWidth(f.name)
    const right = labelSide(f.x * width, labelWidth, width) === "right"
    const star = STAR_HALF_PX + LAG_PX
    const half = LABEL_HALF_HEIGHT_PX + LAG_PX
    const far = LABEL_FROM_PX + labelWidth + LAG_PX
    return [
      { left: cx - star, top: cy - star, right: cx + star, bottom: cy + star },
      { left: right ? cx : cx - far, top: cy - half, right: right ? cx + far : cx, bottom: cy + half },
    ]
  })
  return [...facets, ...fixedBoxes(width, height, planet)]
}
