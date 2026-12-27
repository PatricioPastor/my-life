import type { Visitor } from "@/features/auth"
import { FACETS, facetKeepOut, type Facet, type KeepOutRect } from "@/features/facets"
import { estimateLabelWidth, labelSide } from "@/features/facets/label-side"
import { LABEL_FROM_PX, LABEL_HALF_HEIGHT_PX, otherSide } from "@/features/facets/star-label"
import type { Offset } from "@/features/sky"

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

/** How wide the account control is for this visitor, near enough: 12px Silkscreen, and the username in 14px Spectral. */
export function accountWidth(visitor: Visitor): number {
  if (visitor.status === "anonymous" || visitor.status === "loading") return 180
  return Math.min(190 + visitor.username.length * 8, ACCOUNT_WIDTH)
}

/** What stays on the screen when the sky moves: the name mark and the controls at both bottom corners. */
export function controlBoxes(width: number, height: number, account = ACCOUNT_WIDTH): KeepOutRect[] {
  return [
    NAME_MARK,
    { left: 0, top: height - CONTROLS_HEIGHT, right: CONTROLS_WIDTH, bottom: height },
    { left: Math.max(0, width - account), top: height - CONTROLS_HEIGHT, right: width, bottom: height },
  ]
}

function planetBox({ x, y, radius }: Planet, width: number, height: number, pan: Offset): KeepOutRect {
  const cx = x * width + pan.x
  const cy = (1 - y) * height + pan.y
  const r = radius * Math.min(width, height)
  return { left: cx - r, top: cy - r, right: cx + r, bottom: cy + r }
}

/**
 * Everything the memory orb must keep clear of while it floats over the sky: the facet stars with their
 * labels, the name mark, the controls at both bottom corners and the planet. Boxes in CSS px, y down, on the screen:
 * `pan` is how far the sky has been moved, which takes the stars and the planet along and leaves the controls.
 */
export function skyKeepOut(width: number, height: number, planet?: Planet, pan = REST, turned = NONE_TURNED): KeepOutRect[] {
  const stars = FACETS.map((f) => {
    const box = facetKeepOut(f, width, height, sideOf(f, width, turned))
    return { left: box.left + pan.x, top: box.top + pan.y, right: box.right + pan.x, bottom: box.bottom + pan.y }
  })
  return [...stars, ...controlBoxes(width, height), ...(planet ? [planetBox(planet, width, height, pan)] : [])]
}

/**
 * Everything the orb's tag must not touch right now. Text on text is unreadable, so unlike the orb's berth (planned
 * ahead, from where the stars rest) this takes the stars and their names where they are drawn: `shift` is what the
 * label layer has moved by: up to 34px as the sky's lamp wanders, on a phone too, and the pan, which is also given apart.
 */
export function tagKeepOut(
  width: number,
  height: number,
  shift: Offset,
  planet?: Planet,
  pan = REST,
  turned = NONE_TURNED,
): KeepOutRect[] {
  const facets = FACETS.flatMap((f): KeepOutRect[] => {
    const cx = f.x * width + shift.x
    const cy = (1 - f.y) * height + shift.y
    const right = sideOf(f, width, turned) === "right"
    const star = STAR_HALF_PX + LAG_PX
    const half = LABEL_HALF_HEIGHT_PX + LAG_PX
    const far = LABEL_FROM_PX + estimateLabelWidth(f.name) + LAG_PX
    return [
      { left: cx - star, top: cy - star, right: cx + star, bottom: cy + star },
      { left: right ? cx : cx - far, top: cy - half, right: right ? cx + far : cx, bottom: cy + half },
    ]
  })
  return [...facets, ...controlBoxes(width, height), ...(planet ? [planetBox(planet, width, height, pan)] : [])]
}
