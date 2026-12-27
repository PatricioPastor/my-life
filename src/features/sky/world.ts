/**
 * The sky is somewhat larger than the screen. Places in it are in screens, y up, from the bottom-left corner of the view
 * it rests on: that view is 0..1 on both axes (where the stars hang), and the rest of the sky goes a little below 0 and
 * above 1. A pan is how far the picture has been moved on the screen, in CSS px with y down; at rest it is zero.
 */
export interface Offset {
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}
/** A place in the sky, in screens, y up. */
export interface SkyPlace {
  x: number
  y: number
}

/** The most the parallax leans the sparkles and their names (create-sky-renderer.ts: 28 px, a depth of 1.2). */
export const MAX_PARALLAX_PX = 34

/** The sky goes this far past each edge of the screen: 1.35 screens in all. A stroll, not a trip: no star is ever lost. */
const REACH = 0.175
/**
 * On a side under 640 px that would be some 60 px, most of it already shown by the parallax: a drag would hardly move
 * and nothing could hide there. Such a side gets 1.6 screens, which is over 100 px each way on any phone.
 */
const SHORT_SIDE_REACH = 0.3
const SHORT_SIDE_PX = 640

const reachOf = (side: number) => Math.round(side * (side < SHORT_SIDE_PX ? SHORT_SIDE_REACH : REACH))

/** How far the picture can be moved from rest on each axis and either way, in CSS px. */
export const skyReach = (width: number, height: number): Offset => ({ x: reachOf(width), y: reachOf(height) })

/** How far the view has gone from rest, in screens (y up): against the picture. */
export function viewOf(offset: Offset, { width, height }: Size): SkyPlace {
  // Adding 0 turns a -0 into a plain 0.
  return { x: -offset.x / width + 0, y: offset.y / height + 0 }
}

/** Where a place of the sky is on the screen, in the same 0..1, y up space as the resting view. */
export function onScreen(at: SkyPlace, offset: Offset, size: Size): SkyPlace {
  const view = viewOf(offset, size)
  return { x: at.x - view.x, y: at.y - view.y }
}

/** The least room (CSS px) a star brought into the view keeps: its target and the parallax, or the controls' rows. */
const ROOM = { left: 72, right: 72, top: 104, bottom: 124 }

/**
 * The pan that brings a place of the resting view back into the view, moving the least. One that is as clear of the edges
 * as it is at rest is left alone, so at rest this never moves anything.
 */
export function revealOffset(at: SkyPlace, offset: Offset, { width, height }: Size): Offset {
  const axis = (rest: number, moved: number, before: number, after: number, side: number) =>
    Math.min(Math.max(moved, Math.min(before - rest, 0)), Math.max(side - after - rest, 0))
  return {
    x: axis(at.x * width, offset.x, ROOM.left, ROOM.right, width),
    y: axis((1 - at.y) * height, offset.y, ROOM.top, ROOM.bottom, height),
  }
}

export const HIDDEN_REGION_IDS = ["far-left", "far-right", "top", "bottom-left", "bottom-right"] as const
export type HiddenRegionId = (typeof HIDDEN_REGION_IDS)[number]

/** A part of the sky that is off the screen at rest: its lower-left corner and its size, in screens (y up). */
export interface HiddenRegion extends SkyPlace {
  id: HiddenRegionId
  width: number
  height: number
}

/**
 * The empty ends of the sky, for things to be found there later; nothing marks them. They start past what the parallax
 * can lean into the resting view. In the bottom ones the lowest 84 px sit behind the controls once the view is there.
 */
export function hiddenRegions({ width, height }: Size): HiddenRegion[] {
  const reach = skyReach(width, height)
  const [far, high] = [reach.x / width, reach.y / height]
  const [gapX, gapY] = [MAX_PARALLAX_PX / width, MAX_PARALLAX_PX / height]
  const corner = { y: -high, width: far + 0.25, height: high - gapY }
  return [
    { id: "far-left", x: -far, y: 0.15, width: far - gapX, height: 0.7 },
    { id: "far-right", x: 1 + gapX, y: 0.15, width: far - gapX, height: 0.7 },
    { id: "top", x: 0.2, y: 1 + gapY, width: 0.6, height: high - gapY },
    { id: "bottom-left", x: -far, ...corner },
    { id: "bottom-right", x: 0.75, ...corner },
  ]
}

/** The hidden regions the view shows at a pan, and how much of each (0..1). None at rest. */
export function regionsInView(offset: Offset, size: Size): { id: HiddenRegionId; share: number }[] {
  const view = viewOf(offset, size)
  const overlap = (from: number, length: number, seen: number) =>
    Math.max(Math.min(from + length, seen + 1) - Math.max(from, seen), 0) / length
  return hiddenRegions(size)
    .map(({ id, x, y, width, height }) => ({ id, share: overlap(x, width, view.x) * overlap(y, height, view.y) }))
    .filter(({ share }) => share > 1e-9)
    .map(({ id, share }) => ({ id, share: Math.min(Number(share.toFixed(6)), 1) }))
}
