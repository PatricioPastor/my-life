/**
 * The sky has no end: past one side of the world comes the other. Places in it are in screens, y up, from the bottom-left
 * corner of the view it rests on: that view is 0..1 on both axes (where the stars hang), and the world goes as far past
 * it on one side as on the other. A pan is how far the picture has been moved on the screen, in CSS px with y down; at rest
 * it is zero, and it has no limits: everything that hangs in the world is drawn at whichever of its copies is nearest to
 * the view.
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

/** How many screens the world is wide and tall; and either way on a side under 640 px, where a screen is a short trip. */
const ACROSS = 2.6
const DOWN = 2.2
const SHORT_SIDE = 2.6
const SHORT_SIDE_PX = 640

/** The size of the world in CSS px: whole ones, so a copy of a star is drawn exactly as the star. */
export const worldSize = ({ width, height }: Size): Offset => ({
  x: Math.round(width * (width < SHORT_SIDE_PX ? SHORT_SIDE : ACROSS)),
  y: Math.round(height * (height < SHORT_SIDE_PX ? SHORT_SIDE : DOWN)),
})

/** The copy of a coordinate that is nearest to another, in something that comes round every `period`. */
export const nearestCopy = (at: number, to: number, period: number): number => at + period * Math.round((to - at) / period) + 0

/** Where the resting view is, going the shortest way: the pan that takes the view there. */
export function homeOffset(offset: Offset, size: Size): Offset {
  const world = worldSize(size)
  return { x: nearestCopy(0, offset.x, world.x), y: nearestCopy(0, offset.y, world.y) }
}

/** A pan without its whole rounds of the world: at most half of it on each axis, and zero wherever the view is at rest. */
export function foldedOffset(offset: Offset, size: Size): Offset {
  const home = homeOffset(offset, size)
  return { x: offset.x - home.x + 0, y: offset.y - home.y + 0 }
}

/**
 * How far from its resting place something is drawn: the pan, and the rounds of the world that bring its nearest copy.
 * `at` is that resting place in CSS px, y down. Two things in one view may take different ones: the seam runs between them.
 */
export function offsetOf(at: Offset, offset: Offset, size: Size): Offset {
  const world = worldSize(size)
  return {
    x: nearestCopy(offset.x, size.width / 2 - at.x, world.x),
    y: nearestCopy(offset.y, size.height / 2 - at.y, world.y),
  }
}

const restOf = (at: SkyPlace, { width, height }: Size): Offset => ({ x: at.x * width, y: (1 - at.y) * height })

/** The same, for a place of the sky. */
export const offsetOfPlace = (at: SkyPlace, offset: Offset, size: Size): Offset => offsetOf(restOf(at, size), offset, size)

/** How far the view has gone from rest, in screens (y up), the shortest way: against the picture. */
export function viewOf(offset: Offset, size: Size): SkyPlace {
  const { x, y } = foldedOffset(offset, size)
  // Adding 0 turns a -0 into a plain 0.
  return { x: -x / size.width + 0, y: y / size.height + 0 }
}

/** Where a place of the sky is on the screen, in the same 0..1, y up space as the resting view. */
export function onScreen(at: SkyPlace, offset: Offset, size: Size): SkyPlace {
  const moved = offsetOfPlace(at, offset, size)
  return { x: at.x + moved.x / size.width, y: at.y - moved.y / size.height }
}

/** The least room (CSS px) a star brought into the view keeps: its target and the parallax, or the controls' rows. */
const ROOM = { left: 72, right: 72, top: 104, bottom: 124 }

/**
 * The pan that brings a place of the sky into the view, moving the least and the shortest way round. One that is as clear
 * of the edges as it is at rest is left alone, so at rest this never moves anything.
 */
export function revealOffset(at: SkyPlace, offset: Offset, size: Size): Offset {
  const rest = restOf(at, size)
  const moved = offsetOf(rest, offset, size)
  const axis = (from: number, by: number, before: number, after: number, side: number) =>
    Math.min(Math.max(by, Math.min(before - from, 0)), Math.max(side - after - from, 0))
  return {
    x: offset.x + axis(rest.x, moved.x, ROOM.left, ROOM.right, size.width) - moved.x,
    y: offset.y + axis(rest.y, moved.y, ROOM.top, ROOM.bottom, size.height) - moved.y,
  }
}

export const HIDDEN_REGION_IDS = [
  "far-left", "far-right", "top", "bottom", "top-left", "top-right", "bottom-left", "bottom-right",
] as const
export type HiddenRegionId = (typeof HIDDEN_REGION_IDS)[number]

/** A part of the sky that is off the screen at rest: its lower-left corner and its size, in screens (y up). */
export interface HiddenRegion extends SkyPlace {
  id: HiddenRegionId
  width: number
  height: number
}

/**
 * The empty parts of the sky, for things to be found there; nothing marks them. They are all of the world but the resting
 * view, and start past what the parallax can lean into it. The far ends of two of them meet where the world comes round.
 */
export function hiddenRegions(size: Size): HiddenRegion[] {
  const world = worldSize(size)
  // How far the world goes past each side of the resting view, and how much of that the parallax may show from there.
  const [far, high] = [(world.x / size.width - 1) / 2, (world.y / size.height - 1) / 2]
  const [gapX, gapY] = [MAX_PARALLAX_PX / size.width, MAX_PARALLAX_PX / size.height]
  const left = { x: -far, width: far - gapX }
  const middle = { x: 0, width: 1 }
  const right = { x: 1 + gapX, width: far - gapX }
  const above = { y: 1 + gapY, height: high - gapY }
  const level = { y: 0, height: 1 }
  const below = { y: -high, height: high - gapY }
  return [
    { id: "far-left", ...left, ...level },
    { id: "far-right", ...right, ...level },
    { id: "top", ...middle, ...above },
    { id: "bottom", ...middle, ...below },
    { id: "top-left", ...left, ...above },
    { id: "top-right", ...right, ...above },
    { id: "bottom-left", ...left, ...below },
    { id: "bottom-right", ...right, ...below },
  ]
}

/** The hidden regions the view shows at a pan, and how much of each (0..1). None at rest. */
export function regionsInView(offset: Offset, size: Size): { id: HiddenRegionId; share: number }[] {
  const world = worldSize(size)
  const view = viewOf(offset, size)
  const overlap = (from: number, length: number, seen: number, period: number) => {
    // Its nearest copy: a region and the view together are shorter than the world, so only one can show.
    const start = nearestCopy(from + length / 2, seen + 0.5, period) - length / 2
    return Math.max(Math.min(start + length, seen + 1) - Math.max(start, seen), 0) / length
  }
  return hiddenRegions(size)
    .map(({ id, x, y, width, height }) => ({
      id, share: overlap(x, width, view.x, world.x / size.width) * overlap(y, height, view.y, world.y / size.height),
    }))
    .filter(({ share }) => share > 1e-9)
    .map(({ id, share }) => ({ id, share: Math.min(Number(share.toFixed(6)), 1) }))
}
