import type { Offset, Size } from "@/features/sky"
import type { Facet } from "./content"
import type { KeepOutRect } from "./facet-keep-out"
import { estimateLabelWidth, labelSide, roomFor, type LabelSide } from "./label-side"

/** A name as facet-stars.tsx draws it: from 20 px off its star's centre, on a row of 24 px. */
export const LABEL_FROM_PX = 20
export const LABEL_HALF_HEIGHT_PX = 12

/** Once on the other side, a name needs this much more room to have lost it: a trembling hand never flips it back and forth. */
const HOLD_PX = 12
/** Over how many px a name fades as the edge comes up to it. */
const FADE_PX = 12

export const otherSide = (side: LabelSide): LabelSide => (side === "left" ? "right" : "left")

interface Turn {
  /** Where the star rests, and how far the sky has been moved, in CSS px across. */
  restX: number
  panX: number
  labelWidth: number
  width: number
  /** Whether it is on its other side now. */
  turned: boolean
}

/**
 * Whether a name belongs on the other side of its star than where it rests, because the pan left it no room there. At
 * rest the answer is always no, whatever way the sky came back.
 */
export function labelTurned({ restX, panX, labelWidth, width, turned }: Turn): boolean {
  if (panX === 0) return false
  const home = labelSide(restX, labelWidth, width)
  const x = restX + panX
  const need = roomFor(labelWidth)
  const room = home === "right" ? width - x : x
  const other = width - room
  if (turned) return room < need && other > room
  return room < need - HOLD_PX && other > room + HOLD_PX
}

/** The box a star's name takes on the screen, once its layer has been moved by `shift` (the parallax and the pan). */
export function labelBox(facet: Pick<Facet, "x" | "y" | "name">, side: LabelSide, shift: Offset, { width, height }: Size): KeepOutRect {
  const x = facet.x * width + shift.x
  const y = (1 - facet.y) * height + shift.y
  const far = LABEL_FROM_PX + estimateLabelWidth(facet.name)
  return {
    left: side === "right" ? x + LABEL_FROM_PX : x - far,
    right: side === "right" ? x + far : x - LABEL_FROM_PX,
    top: y - LABEL_HALF_HEIGHT_PX,
    bottom: y + LABEL_HALF_HEIGHT_PX,
  }
}

/** How far a name goes to each side of its star, for the sky to make room for it. */
export function nameReach(facet: Pick<Facet, "x" | "name">, width: number, turned: boolean): { left: number; right: number } {
  const far = LABEL_FROM_PX + estimateLabelWidth(facet.name)
  const home = labelSide(facet.x * width, estimateLabelWidth(facet.name), width)
  return (turned ? otherSide(home) : home) === "right" ? { left: 0, right: far } : { left: far, right: 0 }
}

/** How much of a name shows, 0 to 1. It goes with its star: gone by the time the edge of the screen would cut it. */
export function labelShown(box: KeepOutRect, { width, height }: Size): number {
  const room = Math.min(box.left, box.top, width - box.right, height - box.bottom)
  return Math.min(Math.max(room / FADE_PX, 0), 1)
}
