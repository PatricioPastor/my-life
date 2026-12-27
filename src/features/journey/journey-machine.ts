import type { EntryRef } from "./content-store"

/**
 * `orbWarp` is the portal trip from the sky to the memories space, `memories` where it lands, and `orbReturn`
 * the (faster) trip back to the sky.
 */
export type Screen = "portal" | "sky" | "place" | "entry" | "orbWarp" | "memories" | "orbReturn"

/**
 * `story` is the whole journey behind the portal. `work` is the public galaxy at /trabajo: no portal, no memories, and only
 * Proyectos lit.
 */
export type JourneyMode = "story" | "work"

/** A point in 0..1 stage fractions, y up (the same space as the facet stars): of the sky, or of the screen it is on. */
export interface SkyPoint {
  x: number
  y: number
}

export interface JourneyState {
  screen: Screen
  facetId: string | undefined
  /** Where the memory orb was when it was opened; the sky dives toward it, like toward a facet star. */
  orbOrigin: SkyPoint | undefined
  /** Where the star opened last was on the screen, in a sky that had been moved. Undefined: where it rests. */
  facetOrigin?: SkyPoint
  /**
   * The entries being read: the one opened from its star's place, then each one a link inside led to. The last is on
   * screen, and going back uncovers the one before, exactly where it was left. Empty outside `entry`.
   */
  trail: readonly EntryRef[]
  hoveredFacet: string | null
}

export type JourneyEvent =
  | { type: "portalCrossed" }
  /** `at`: where its star was on the screen, when that is not where it rests. */
  | { type: "facetOpened"; facetId: string; at?: SkyPoint }
  | { type: "entryOpened"; entry: EntryRef }
  | { type: "linkFollowed"; entry: EntryRef }
  | ({ type: "orbOpened" } & SkyPoint)
  | { type: "orbArrived" }
  | { type: "orbReturned" }
  | { type: "back" }
  | { type: "hover"; facetId: string | null }

export const initialJourneyState: JourneyState = {
  screen: "portal",
  facetId: undefined,
  orbOrigin: undefined,
  trail: [],
  hoveredFacet: null,
}

/**
 * Where a journey starts. The story waits behind the portal, the work on the sky. An address that names an entry opens
 * straight on it, inside its star, so Back walks out through the list to the sky.
 */
export function initialJourneyStateFor(mode: JourneyMode, open?: { facetId: string; entry: EntryRef }): JourneyState {
  if (open) return { ...initialJourneyState, screen: "entry", facetId: open.facetId, trail: [open.entry] }
  return mode === "story" ? initialJourneyState : { ...initialJourneyState, screen: "sky" }
}

export function journeyReducer(state: JourneyState, event: JourneyEvent): JourneyState {
  switch (event.type) {
    case "portalCrossed":
      return state.screen === "portal" ? { ...state, screen: "sky" } : state
    case "facetOpened":
      return state.screen === "sky"
        ? { ...state, screen: "place", facetId: event.facetId, orbOrigin: undefined, facetOrigin: event.at, hoveredFacet: null }
        : state
    case "orbOpened":
      return state.screen === "sky"
        ? { ...state, screen: "orbWarp", orbOrigin: { x: event.x, y: event.y }, hoveredFacet: null }
        : state
    case "orbArrived":
      return state.screen === "orbWarp" ? { ...state, screen: "memories" } : state
    case "orbReturned":
      return state.screen === "orbReturn" ? { ...state, screen: "sky" } : state
    case "entryOpened":
      return state.screen === "place" ? { ...state, screen: "entry", trail: [event.entry] } : state
    case "linkFollowed":
      return state.screen === "entry" ? { ...state, trail: [...state.trail, event.entry] } : state
    case "back":
      if (state.screen === "entry") {
        return state.trail.length > 1 ? { ...state, trail: state.trail.slice(0, -1) } : { ...state, screen: "place", trail: [] }
      }
      // The memories space leaves through the portal; a facet's place goes straight back to the sky.
      if (state.screen === "memories") return { ...state, screen: "orbReturn" }
      if (state.screen === "place") return { ...state, screen: "sky" }
      return state
    case "hover":
      return { ...state, hoveredFacet: event.facetId }
  }
}

// Behind the portal the sky waits zoomed in; arriving eases it back to rest.
const ZOOM: Record<Screen, number> = {
  portal: 1.35, sky: 1, place: 1.45, entry: 2.1, orbWarp: 1.3, memories: 1.7, orbReturn: 1.3,
}
const VEIL: Record<Screen, number> = {
  portal: 0, sky: 0, place: 0.5, entry: 0.86, orbWarp: 0.3, memories: 0.72, orbReturn: 0.3,
}

/**
 * Whether the sky can idle (skip painting): behind the portal, and while the memories void fully covers it.
 * Under the orb's portals it keeps painting: the way in flies out of it, and the way back must find it already
 * painting when the tunnel fades, so it wakes the moment the way back starts.
 */
export const skyPausedFor = (screen: Screen): boolean => screen === "portal" || screen === "memories"

export const zoomFor = (screen: Screen): number => ZOOM[screen]
export const veilFor = (screen: Screen): number => VEIL[screen]

const clampPercent = (v: number) => Math.min(Math.max(Number(v.toFixed(2)), 0), 100)

/**
 * Zoom origin in %: the sky's centre until a star is chosen, then that star (y flipped to CSS). A star the keyboard opened
 * from out of the view is taken at the edge: growing about a point off the screen would pull the sky away from it.
 */
export function originFor(facet: { x: number; y: number } | undefined): { x: number; y: number } {
  if (!facet) return { x: 50, y: 50 }
  return { x: clampPercent(facet.x * 100), y: clampPercent((1 - facet.y) * 100) }
}

/** Where the sky dives: toward the orb after its portal (and back out of it), otherwise toward the facet last opened. */
export function journeyOriginFor(
  state: Pick<JourneyState, "orbOrigin" | "facetOrigin">,
  facet: { x: number; y: number } | undefined,
): { x: number; y: number } {
  return originFor(state.orbOrigin ?? state.facetOrigin ?? facet)
}

/** Which sky anchor to spotlight: the star the cursor captured, else the hovered or keyboard-focused one; -1 for none. */
export function focusIndexFor(
  screen: Screen,
  capturedId: string | null,
  hoveredId: string | null,
  facetIds: readonly string[],
): number {
  if (screen !== "sky") return -1
  return facetIds.indexOf(capturedId ?? hoveredId ?? "")
}
