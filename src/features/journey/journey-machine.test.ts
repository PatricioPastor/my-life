import { describe, expect, it } from "vitest"
import {
  initialJourneyState,
  initialJourneyStateFor,
  journeyReducer,
  focusIndexFor,
  originFor,
  journeyOriginFor,
  skyPausedFor,
  veilFor,
  zoomFor,
  type JourneyState,
} from "./journey-machine"

const UNO = { facet: "now", slug: "uno" } as const
const DOS = { facet: "writings", slug: "dos" } as const
const s = (patch: Partial<JourneyState>): JourneyState => ({ ...initialJourneyState, ...patch })

describe("journeyReducer", () => {
  it("starts behind the portal", () => {
    expect(initialJourneyState).toEqual({
      screen: "portal",
      facetId: undefined,
      trail: [],
      hoveredFacet: null,
    })
  })

  it("opens the sky from the portal only", () => {
    expect(journeyReducer(s({ screen: "portal" }), { type: "portalCrossed" }).screen).toBe("sky")
    const place = s({ screen: "place", facetId: "now" })
    expect(journeyReducer(place, { type: "portalCrossed" })).toBe(place)
  })

  it("opens a facet from the sky and clears the hover", () => {
    const next = journeyReducer(s({ screen: "sky", hoveredFacet: "now" }), { type: "facetOpened", facetId: "now" })
    expect(next).toMatchObject({ screen: "place", facetId: "now", hoveredFacet: null })
  })

  it("ignores a facet opened outside the sky", () => {
    const portal = s({ screen: "portal" })
    expect(journeyReducer(portal, { type: "facetOpened", facetId: "now" })).toBe(portal)
  })

  it("opens an entry from the place", () => {
    const next = journeyReducer(s({ screen: "place", facetId: "now" }), { type: "entryOpened", entry: UNO })
    expect(next).toMatchObject({ screen: "entry", facetId: "now", trail: [UNO] })
  })

  it("ignores an entry opened outside the place", () => {
    const sky = s({ screen: "sky" })
    expect(journeyReducer(sky, { type: "entryOpened", entry: UNO })).toBe(sky)
    expect(journeyReducer(sky, { type: "linkFollowed", entry: UNO })).toBe(sky)
  })

  it("follows a link into another star's entry and comes back through each, then to the star it started from", () => {
    let state = s({ screen: "entry", facetId: "now", trail: [UNO] })
    state = journeyReducer(state, { type: "linkFollowed", entry: DOS })
    state = journeyReducer(state, { type: "linkFollowed", entry: UNO })
    expect(state).toMatchObject({ screen: "entry", facetId: "now", trail: [UNO, DOS, UNO] })
    state = journeyReducer(journeyReducer(state, { type: "back" }), { type: "back" })
    expect(state).toMatchObject({ screen: "entry", trail: [UNO] })
    expect(journeyReducer(state, { type: "back" })).toMatchObject({ screen: "place", facetId: "now", trail: [] })
  })

  it("goes back entry to place, then place to sky", () => {
    const entry = s({ screen: "entry", facetId: "now" })
    const place = journeyReducer(entry, { type: "back" })
    expect(place.screen).toBe("place")
    expect(journeyReducer(place, { type: "back" }).screen).toBe("sky")
  })

  it("keeps the chosen facet when going back", () => {
    const back = journeyReducer(s({ screen: "place", facetId: "now" }), { type: "back" })
    expect(back.facetId).toBe("now")
  })

  it("does not go back from the sky or the portal", () => {
    const sky = s({ screen: "sky" })
    const portal = s({ screen: "portal" })
    expect(journeyReducer(sky, { type: "back" })).toBe(sky)
    expect(journeyReducer(portal, { type: "back" })).toBe(portal)
  })

  it("tracks the hovered facet", () => {
    expect(journeyReducer(s({ screen: "sky" }), { type: "hover", facetId: "now" }).hoveredFacet).toBe("now")
    expect(journeyReducer(s({ hoveredFacet: "now" }), { type: "hover", facetId: null }).hoveredFacet).toBeNull()
  })
})

describe("initialJourneyStateFor", () => {
  it("starts the story behind the portal, exactly as before", () => {
    expect(initialJourneyStateFor("story")).toBe(initialJourneyState)
  })

  it("starts the work on the sky: there is no portal", () => {
    expect(initialJourneyStateFor("work")).toEqual({ ...initialJourneyState, screen: "sky" })
  })

  it("opens the entry an address names straight away, inside its star, in the work and in the story", () => {
    for (const mode of ["work", "story"] as const) {
      const state = initialJourneyStateFor(mode, { facetId: "writing", entry: DOS })
      expect(state).toEqual({ ...initialJourneyState, screen: "entry", facetId: "writing", trail: [DOS] })
      const place = journeyReducer(state, { type: "back" })
      expect(place).toMatchObject({ screen: "place", facetId: "writing" })
      expect(journeyReducer(place, { type: "back" }).screen).toBe("sky")
    }
  })
})

describe("memory orb journey", () => {
  const at = { x: 0.62, y: 0.4 }

  it("opens the portal from the sky and remembers where the orb was", () => {
    const next = journeyReducer(s({ screen: "sky", hoveredFacet: "now" }), { type: "orbOpened", ...at })
    expect(next).toMatchObject({ screen: "orbWarp", orbOrigin: at, hoveredFacet: null })
  })

  it("ignores the orb outside the sky", () => {
    for (const screen of ["portal", "place", "entry", "orbWarp", "memories", "orbReturn"] as const) {
      const state = s({ screen })
      expect(journeyReducer(state, { type: "orbOpened", ...at })).toBe(state)
    }
  })

  it("lands in the memories space only when the warp ends", () => {
    const warp = s({ screen: "orbWarp", orbOrigin: at })
    expect(journeyReducer(warp, { type: "orbArrived" })).toMatchObject({ screen: "memories", orbOrigin: at })
    const sky = s({ screen: "sky" })
    expect(journeyReducer(sky, { type: "orbArrived" })).toBe(sky)
  })

  it("goes sky, orb warp, memories, return warp and back to the sky", () => {
    let state = s({ screen: "sky" })
    state = journeyReducer(state, { type: "orbOpened", ...at })
    expect(state.screen).toBe("orbWarp")
    state = journeyReducer(state, { type: "orbArrived" })
    expect(state.screen).toBe("memories")
    state = journeyReducer(state, { type: "back" })
    expect(state.screen).toBe("orbReturn")
    state = journeyReducer(state, { type: "orbReturned" })
    expect(state.screen).toBe("sky")
  })

  it("flies back through the portal instead of cutting, and remembers where the orb was", () => {
    const back = journeyReducer(s({ screen: "memories", orbOrigin: at }), { type: "back" })
    expect(back).toMatchObject({ screen: "orbReturn", orbOrigin: at })
    expect(journeyReducer(back, { type: "orbReturned" })).toMatchObject({ screen: "sky", orbOrigin: at })
  })

  it("lands in the sky only when the return warp ends", () => {
    const sky = s({ screen: "sky" })
    expect(journeyReducer(sky, { type: "orbReturned" })).toBe(sky)
    for (const screen of ["portal", "place", "entry", "orbWarp", "memories"] as const) {
      const state = s({ screen })
      expect(journeyReducer(state, { type: "orbReturned" })).toBe(state)
    }
  })

  it("cannot be left again, nor opened into a facet or the orb, while the return warp runs", () => {
    const ret = s({ screen: "orbReturn", orbOrigin: at })
    expect(journeyReducer(ret, { type: "back" })).toBe(ret)
    expect(journeyReducer(ret, { type: "facetOpened", facetId: "now" })).toBe(ret)
    expect(journeyReducer(ret, { type: "orbOpened", ...at })).toBe(ret)
    expect(journeyReducer(ret, { type: "orbArrived" })).toBe(ret)
  })

  it("keeps the facet back control exactly as it was: place goes straight back to the sky", () => {
    expect(journeyReducer(s({ screen: "place", facetId: "now" }), { type: "back" }).screen).toBe("sky")
    expect(journeyReducer(s({ screen: "entry", facetId: "now" }), { type: "back" }).screen).toBe("place")
  })

  it("cannot be left through back while the portal is still opening", () => {
    const warp = s({ screen: "orbWarp", orbOrigin: at })
    expect(journeyReducer(warp, { type: "back" })).toBe(warp)
  })

  it("keeps the facet journey intact and forgets the orb when a facet opens", () => {
    const afterOrb = s({ screen: "sky", orbOrigin: at })
    const next = journeyReducer(afterOrb, { type: "facetOpened", facetId: "now" })
    expect(next).toMatchObject({ screen: "place", facetId: "now" })
    expect(next.orbOrigin).toBeUndefined()
  })

  it("dives toward the orb, then toward whichever place was opened last", () => {
    expect(journeyOriginFor(s({ screen: "orbWarp", orbOrigin: at }), undefined)).toEqual({ x: 62, y: 60 })
    expect(journeyOriginFor(s({ screen: "place", facetId: "now" }), { x: 0.39, y: 0.29 })).toEqual({ x: 39, y: 71 })
    expect(journeyOriginFor(s({ screen: "sky" }), undefined)).toEqual({ x: 50, y: 50 })
  })

  it("zooms and veils the portal and the memories space", () => {
    expect(zoomFor("orbWarp")).toBeGreaterThan(zoomFor("sky"))
    expect(zoomFor("memories")).toBeGreaterThan(zoomFor("orbWarp"))
    expect(veilFor("orbWarp")).toBeGreaterThan(0)
    expect(veilFor("memories")).toBeGreaterThan(veilFor("place"))
    expect(veilFor("memories")).toBeLessThan(1)
  })

  it("dives toward the orb on the way back too", () => {
    expect(journeyOriginFor(s({ screen: "orbReturn", orbOrigin: at }), undefined)).toEqual({ x: 62, y: 60 })
  })

  it("zooms and veils the return warp like the way in, between the memories and the sky", () => {
    expect(zoomFor("orbReturn")).toBeGreaterThan(zoomFor("sky"))
    expect(zoomFor("orbReturn")).toBeLessThan(zoomFor("memories"))
    expect(veilFor("orbReturn")).toBeGreaterThan(0)
    expect(veilFor("orbReturn")).toBeLessThan(veilFor("memories"))
  })

  it("never spotlights a facet star outside the sky", () => {
    const ids = ["stories", "writing", "projects", "now"]
    expect(focusIndexFor("orbWarp", "projects", "now", ids)).toBe(-1)
    expect(focusIndexFor("memories", "projects", "now", ids)).toBe(-1)
    expect(focusIndexFor("orbReturn", "projects", "now", ids)).toBe(-1)
  })

  it("never spotlights an anchor for the orb, while a captured facet star still gets its focus", () => {
    // The orb is not a facet: its cursor id maps to no anchor, so the sky's focus dim and star reveal never start for it.
    const ids = ["stories", "writing", "projects", "now"]
    expect(focusIndexFor("sky", "memory-orb", null, ids)).toBe(-1)
    expect(focusIndexFor("sky", "memory-orb", "now", ids)).toBe(-1)
    expect(focusIndexFor("sky", "projects", null, ids)).toBe(2)
  })
})

describe("derived values", () => {
  it("zooms per screen", () => {
    expect(zoomFor("portal")).toBe(1.35)
    expect(zoomFor("sky")).toBe(1)
    expect(zoomFor("place")).toBe(1.45)
    expect(zoomFor("entry")).toBe(2.1)
  })

  it("dives toward the chosen facet, flipping y", () => {
    expect(originFor(undefined)).toEqual({ x: 50, y: 50 })
    expect(originFor({ x: 0.21, y: 0.68 })).toEqual({ x: 21, y: 32 })
  })

  it("veils the place and entry screens", () => {
    expect(veilFor("portal")).toBe(0)
    expect(veilFor("sky")).toBe(0)
    expect(veilFor("place")).toBe(0.5)
    expect(veilFor("entry")).toBe(0.86)
  })

  it("focuses the star the cursor captured, else the one hovered or keyboard-focused, only on the sky", () => {
    const ids = ["stories", "writing", "projects", "now"]
    expect(focusIndexFor("sky", "projects", null, ids)).toBe(2)
    expect(focusIndexFor("sky", null, "now", ids)).toBe(3)
    expect(focusIndexFor("sky", "writing", "now", ids)).toBe(1)
    expect(focusIndexFor("sky", null, null, ids)).toBe(-1)
    expect(focusIndexFor("sky", "nope", null, ids)).toBe(-1)
    expect(focusIndexFor("place", "projects", "now", ids)).toBe(-1)
    expect(focusIndexFor("portal", "projects", null, ids)).toBe(-1)
  })
})

describe("skyPausedFor", () => {
  it("idles the sky behind the portal and while the memories void covers it", () => {
    expect(skyPausedFor("portal")).toBe(true)
    expect(skyPausedFor("memories")).toBe(true)
  })

  it("keeps it painting everywhere it can be seen, including under both of the orb's portals", () => {
    for (const screen of ["sky", "place", "entry", "orbWarp", "orbReturn"] as const) expect(skyPausedFor(screen)).toBe(false)
  })

  it("is already painting when the return tunnel reveals it: it wakes the moment the way back starts", () => {
    expect(skyPausedFor("memories")).toBe(true)
    expect(skyPausedFor(journeyReducer(s({ screen: "memories" }), { type: "back" }).screen)).toBe(false)
  })
})

describe("the zoom of a panned sky", () => {
  const sky = s({ screen: "sky" })
  const facet = { x: 0.75, y: 0.45 }

  it("dives into a star where it was on the screen, and keeps that point until the way back is done", () => {
    let state = journeyReducer(sky, { type: "facetOpened", facetId: "projects", at: { x: 0.65, y: 0.5 } })
    expect(journeyOriginFor(state, facet)).toEqual({ x: 65, y: 50 })
    state = journeyReducer(state, { type: "entryOpened", entry: UNO })
    state = journeyReducer(journeyReducer(state, { type: "back" }), { type: "back" })
    expect(state.screen).toBe("sky")
    expect(journeyOriginFor(state, facet)).toEqual({ x: 65, y: 50 })
  })

  it("dives into the star's own place when it was opened from its address, or without a pan", () => {
    expect(journeyOriginFor(journeyReducer(sky, { type: "facetOpened", facetId: "projects" }), facet)).toEqual({ x: 75, y: 55 })
    const landed = initialJourneyStateFor("story", { facetId: "projects", entry: UNO })
    expect(journeyOriginFor(landed, facet)).toEqual({ x: 75, y: 55 })
  })

  it("forgets the last star's point for the memory star's, and the other way round", () => {
    let state = journeyReducer(sky, { type: "facetOpened", facetId: "projects", at: { x: 0.65, y: 0.5 } })
    state = journeyReducer(state, { type: "back" })
    state = journeyReducer(state, { type: "orbOpened", x: 0.2, y: 0.9 })
    expect(journeyOriginFor(state, facet).x).toBe(20)
    state = { ...state, screen: "sky" }
    state = journeyReducer(state, { type: "facetOpened", facetId: "projects", at: { x: 0.65, y: 0.5 } })
    expect(journeyOriginFor(state, facet).x).toBe(65)
  })

  it("never zooms about a point off the screen, which would open a gap at the edge", () => {
    expect(originFor({ x: -0.08, y: 1.2 })).toEqual({ x: 0, y: 0 })
    expect(originFor({ x: 1.1, y: -0.1 })).toEqual({ x: 100, y: 100 })
  })
})
