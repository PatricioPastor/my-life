"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react"
import {
  contentFacetOf,
  FACETS,
  FacetPlace,
  FacetStars,
  facetAnchors,
  facetIdOf,
  findFacet,
  projectEntries,
  publishedEntries,
  WORK_FACETS,
  type FacetEntry,
  type StarLayer,
} from "@/features/facets"
import { nameReach } from "@/features/facets/star-label"
import { SignInPanel, signOut, type SignInSource, type Visitor } from "@/features/auth"
import type { ContentFacet, PublishedSummary } from "@/features/content/entry"
import { hush } from "@/features/content/reader/now-playing"
import { ContextPanel, MagneticCursor, type CursorTarget } from "@/features/cursor"
import { MemoriesSpace } from "@/features/memories"
import { useReducedMotion } from "@/features/onboarding/reader/use-reduced-motion"
import { ORB_CURSOR_ID, ORB_PORTAL, Orb, type OrbLayer, type OrbPlace } from "@/features/orb"
import { AsciiTunnel } from "@/features/portal/ascii-tunnel"
import type { Project } from "@/features/projects"
import type { KeepOut } from "@/features/rocks"
import { Ship, type Bell, type ShipAction, type ShipHandle, type ShipSky, type ShipTarget, type ShipView, type SkyHelm } from "@/features/ship"
import {
  HalftoneSky, offsetOf, offsetOfPlace, onScreen, planetsOf, resolveSkyParams, worldSize, type HalftoneSkyHandle, type Offset,
} from "@/features/sky"
import { revealOffset, type SkyPlace } from "@/features/sky/world"
import { track } from "@/shared/analytics"
import { BAR_CONTROL, BAR_LEFT, BAR_TOP } from "@/shared/lib/top-bar"
import { AccessNotice } from "./access-notice"
import { accountOf } from "./account-control"
import { BackButton } from "./back-button"
import { createContentStore, entryKey, type EntryRef, type Reader } from "./content-store"
import { EntryLayer, preloadReader } from "./entry-layer"
import { ExploreHint, hintAhead, hintBox } from "./explore-hint"
import { OwnerLink } from "./owner-link"
import { StoryLink } from "./story-link"
import {
  focusIndexFor,
  initialJourneyStateFor,
  journeyOriginFor,
  journeyReducer,
  skyPausedFor,
  veilFor,
  zoomFor,
  type JourneyMode,
  type SkyPoint,
} from "./journey-machine"
import { PARALLAX_REST, stepParallax, type ParallaxState } from "./parallax"
import {
  ORB_EXIT_MS,
  ORB_RETURN_EXIT_MS,
  ORB_RETURN_FADE_MS,
  ORB_RETURN_MS,
  ORB_RETURN_REDUCED_MS,
  ORB_WARP_MS,
} from "./portal-timing"
import { planetBox, planetDisc, rockKeepOut, skyKeepOut, tagKeepOut } from "./sky-keep-out"
import { starCopy } from "./star-copy"
import { themeVars } from "./theme"
import { useSkyPan } from "./use-sky-pan"
import { WayHome } from "./way-home"

const FACET_IDS = FACETS.map((f) => f.id)

const SHADOW = "[text-shadow:0_1px_10px_rgba(0,0,0,0.9)]"
/** Nothing hangs over the sky to step back from: what is not a star is in the ship. */
const NO_CONTROLS = () => []
/** How near a star the ship wakes it, and how near it is on it; a phone has less room between them. */
const STAR_REACH = { wide: { wake: 120, core: 34 }, narrow: { wake: 84, core: 28 } }
const NARROW_PX = 640
const REPLAY: ShipAction = { id: "intro", label: "Ver intro" }
const ORB_WAKE_PX = 62
/** What a shot has to reach of a star for it to ring. */
const STAR_BELL_PX = 22
/** The air a rock leaves round the memory star, which wanders, and round its tag. */
const ORB_AIR_PX = 28
const TAG_AIR_PX = 10

const ANONYMOUS: Visitor = { status: "anonymous" }
const NOTHING_PUBLISHED = {}
const REST: Offset = { x: 0, y: 0 }
/** How often it is seen whether the sky has got where it was going. */
const SKY_THERE_MS = 100

/** Whose content it is: only an approved account is anybody. Undefined while the session is unknown. */
const readerOf = (visitor: Visitor): Reader =>
  visitor.status === "loading" ? undefined : visitor.status === "approved" ? visitor.username : null

interface JourneyProps {
  /**
   * `story` (the default) is the whole journey, behind the portal until the visitor crosses. `work` is the public galaxy:
   * it opens on the sky, lights only Proyectos, hangs no memory orb, has no ship and offers "Mi historia" instead.
   */
  mode?: JourneyMode
  /** Plays the onboarding again over this journey. The ship only offers it when given, on the sky. */
  onReplayIntro?: () => void
  /**
   * The public entries of each star, without their text, from the server: null (or absent) for one it could not read,
   * which is then asked for when its star is opened. What only some may read is never here.
   */
  published?: Partial<Record<ContentFacet, readonly PublishedSummary[] | null>>
  /** The Markdown case studies behind Proyectos, for the addresses nothing published has. */
  projects: readonly Project[]
  /** Work only: the slug of a case study to open straight away (a deep link). An unknown one opens the sky. */
  openProject?: string
  /** Story only: the entry its address names, opened straight away, with no portal. */
  openEntry?: EntryRef
  /** Story only: the visitor went through the portal; the sky eases out of its zoom and comes alive. */
  crossed?: boolean
  /** Story only: nothing covers the sky from outside (the portal, the intro), so the visitor may move it around. */
  explorable?: boolean
  /**
   * Called once, when the journey is mounted and its sky has something to show (a first frame, or its fallback): the page
   * waits for it before letting the portal go.
   */
  onReady?: () => void
  /** Story only: who is visiting (the accounts port). It sets what the memory star and the ship offer. */
  visitor?: Visitor
  /** Story only: reads the session again (the star asks before telling a waiting account to wait). */
  refreshVisitor?: () => Promise<Visitor>
}

export function Journey({
  mode = "story",
  onReplayIntro,
  published = NOTHING_PUBLISHED,
  projects,
  openProject,
  openEntry,
  crossed = false,
  explorable = true,
  onReady,
  visitor = ANONYMOUS,
  refreshVisitor,
}: JourneyProps) {
  const work = mode === "work"
  // Where the journey lands: behind the portal, the sky, or (an entry's own address) straight on it.
  const [landing] = useState(() => {
    if (!work) return initialJourneyStateFor(mode, openEntry && { facetId: facetIdOf(openEntry.facet), entry: openEntry })
    const known = projectEntries(published.projects ?? [], projects).some((p) => p.slug === openProject)
    return initialJourneyStateFor(mode, openProject && known ? { facetId: "projects", entry: { facet: "projects", slug: openProject } } : undefined)
  })
  const [journey, dispatch] = useReducer(journeyReducer, landing)
  // The sign-in panel, and where it was opened from; null while closed.
  const [panel, setPanel] = useState<SignInSource | null>(null)
  // Why the memories stayed closed after the star was pressed, shown as a small notice over the sky.
  const [notice, setNotice] = useState<{ reason: "pending" | "rejected"; username: string } | null>(null)
  const [signOutFailed, setSignOutFailed] = useState(false)
  // The failure belongs to the session it happened in.
  if (signOutFailed && visitor.status === "anonymous") setSignOutFailed(false)
  // Bumped to load the memories again once the visitor signs in from inside them.
  const [memoriesKey, setMemoriesKey] = useState(0)
  const orbAt = useRef<SkyPoint>({ x: 0.5, y: 0.5 })
  // The tunnel lingers over what it opened onto while it fades: the memories space on the way in, the sky on the way back.
  const [portalLinger, setPortalLinger] = useState<"out" | "back" | null>(null)
  const reduced = useReducedMotion()
  const [skyFailed, setSkyFailed] = useState(false)
  const portalExit = useRef<ReturnType<typeof setTimeout>>(undefined)
  const skyRef = useRef<HalftoneSkyHandle>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const starsRef = useRef<StarLayer>(null)
  const orbLayerRef = useRef<OrbLayer>(null)
  const stageRef = useRef<HTMLElement>(null)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [cursorTarget, setCursorTarget] = useState<CursorTarget | null>(null)
  const shipRef = useRef<ShipHandle>(null)
  // Who moves the sky. In the story it is the ship, as soon as that is there.
  const [helm, setHelm] = useState<SkyHelm>("soon")
  const flying = helm === "ship"
  const [orbNear, setOrbNear] = useState(false)
  const shipNear = useRef(false)
  const orbPlace = useRef<OrbPlace | null>(null)
  /** Where the rocks float: the ship brings them. */
  const farRef = useRef<HTMLDivElement>(null)
  // The sky had to lower itself: the ship, which matters less, does too.
  const [slow, setSlow] = useState(false)

  const params = useMemo(() => resolveSkyParams(), [])
  const keepOut = useCallback(
    (width: number, height: number, pan?: Offset) =>
      skyKeepOut(width, height, planetsOf({ width, height }), pan, (id) => starsRef.current?.turned(id) ?? false),
    [],
  )
  const { screen } = journey
  // The stars never change with what they hold: the sky and their names are drawn once.
  const facets = work ? WORK_FACETS : FACETS
  const anchors = useMemo(() => facetAnchors(facets), [facets])
  // The gas makes room for each name, on whichever side of its star it is.
  const names = useCallback(
    () => facets.map((f) => nameReach(f, window.innerWidth, starsRef.current?.turned(f.id) ?? false)),
    [facets],
  )
  const facet = findFacet(journey.facetId, facets)

  // What this visitor was given while here. A star asks when it is opened, never while the portal or the sky runs.
  const reader = readerOf(visitor)
  const [store] = useState(createContentStore)
  const readContent = () => store.read(reader)
  const content = useSyncExternalStore(store.subscribe, readContent, readContent)
  /** What a star lists for this visitor: what they were given, or else what came with the page. */
  const listOf = (of: ContentFacet): FacetEntry[] => {
    const summaries = content.lists[of]?.entries ?? published[of] ?? []
    return of === "projects" ? projectEntries(summaries, projects) : publishedEntries(summaries)
  }
  const listed = (ref: EntryRef) => listOf(ref.facet).find((e) => e.slug === ref.slug)
  const loaded = (ref: EntryRef) => {
    const state = content.entries[entryKey(ref)]
    return state?.state === "ready" ? state.entry : undefined
  }

  const place = facet && contentFacetOf(facet.id)
  const opened = screen === "place" ? place : undefined
  // The page has every public entry. An approved visitor may have more, and a star the page could not read, anything.
  const asks = opened !== undefined && (typeof reader === "string" || !published[opened])
  useEffect(() => {
    if (opened) preloadReader(opened === "projects")
    if (opened && asks) void store.askList(reader, opened)
  }, [opened, asks, reader, store])

  const reading = journey.trail.at(-1)
  const readingFacet = reading?.facet
  const readingSlug = reading?.slug
  // A Markdown case study came whole with the page.
  const complete = reading !== undefined && listed(reading)?.body !== undefined
  useEffect(() => {
    if (readingFacet && readingSlug && !complete) void store.askEntry(reader, { facet: readingFacet, slug: readingSlug })
  }, [readingFacet, readingSlug, complete, reader, store])

  // Async answers (a session read) act only if the visitor is still where they asked from.
  const screenRef = useRef(screen)
  useEffect(() => {
    screenRef.current = screen
  })

  // A star the reticle has captured must not drift out from under the pointer, so the parallax
  // freezes while something is captured (which includes the press itself). On release the layer
  // eases back onto the live shift instead of jumping.
  const capturedRef = useRef(false)
  const parallaxRef = useRef<{ state: ParallaxState; at: number }>({ state: PARALLAX_REST, at: 0 })
  const onCapture = useCallback((target: CursorTarget | null) => {
    capturedRef.current = target !== null
    setCursorTarget(target)
  }, [])

  // The sky goes on past the screen without end, and the visitor may move it: from an edge, with a hand, the trackpad or the arrows.
  const canExplore = !work
  const exploring = canExplore && explorable && screen === "sky" && panel === null && !flying
  const [explored, setExplored] = useState(false)
  // Told by every event of a gesture, some before the last one has rendered.
  const measured = useRef(false)
  const pan = useSkyPan({
    explorable: canExplore,
    open: exploring,
    reduced,
    stageRef,
    zoomRef,
    sky: skyRef,
    caught: capturedRef,
    onExplore: () => {
      if (measured.current) return
      measured.current = true
      setExplored(true)
      track("sky_explored")
    },
  })
  const hintShown = useRef(false)
  const [hintUp, setHintUp] = useState(false)
  const onHintShown = useCallback((shown: boolean) => {
    hintShown.current = shown
    setHintUp(shown)
  }, [])

  // Whether any star is in the view: with none, one quiet word offers the way back.
  const [lost, setLost] = useState(false)
  const lostRef = useRef(false)
  const lookForStars = useCallback(() => {
    if (!canExplore) return
    const [size, offset, orb] = [pan.size(), pan.offset(), orbPlace.current]
    const inView = (x: number, y: number) => x > 0 && x < 1 && y > 0 && y < 1
    const none = !(
      FACETS.some((f) => {
        const at = onScreen(f, offset, size)
        return inView(at.x, at.y)
      }) || (orb !== null && orb.shown > 0 && inView(orb.x / size.width, orb.y / size.height))
    )
    if (none === lostRef.current) return
    lostRef.current = none
    setLost(none)
  }, [pan, canExplore])
  // A way the sky goes by itself: the ship steps back for it, and is the visitor's again once the sky is there.
  const errand = useRef<(() => void) | null>(null)
  const [going, setGoing] = useState(false)
  const flyingNow = useRef(false)
  useLayoutEffect(() => {
    flyingNow.current = flying
  })
  const go = useCallback((way: () => void) => {
    if (!flyingNow.current) return way()
    errand.current = way
    setGoing(true)
    shipRef.current?.rest()
  }, [])
  useEffect(() => {
    if (!going || !exploring) return
    errand.current?.()
    errand.current = null
    const id = setInterval(() => {
      if (!pan.moving()) setGoing(false)
    }, SKY_THERE_MS)
    return () => clearInterval(id)
  }, [going, exploring, pan])
  const onHome = (byKeyboard: boolean) => {
    go(pan.home)
    // The button is about to go: the keyboard goes on from the first star.
    if (byKeyboard) stageRef.current?.querySelector<HTMLElement>("[data-stars] button")?.focus({ preventScroll: true })
  }
  /** The keyboard is on something of the sky: it is brought into the view, if it is out of it. */
  const onReach = useCallback((at: SkyPlace) => {
    const [now, there] = [pan.offset(), revealOffset(at, pan.offset(), pan.size())]
    if (Math.hypot(there.x - now.x, there.y - now.y) >= 1) go(() => pan.reveal(at))
  }, [pan, go])

  // Stable, so the sky's render loop never re-subscribes; it moves what hangs in the sky without React state, on the
  // same frame and by the same whole pixels as the picture.
  const drawnPan = useRef(REST)
  const placeLayers = useCallback(() => {
    const moved = drawnPan.current
    starsRef.current?.place(parallaxRef.current.state, canExplore ? moved : undefined, pan.size())
    orbLayerRef.current?.place(moved)
    lookForStars()
  }, [pan, canExplore, lookForStars])
  const onLayerShift = useCallback((x: number, y: number, moved: Offset) => {
    const p = parallaxRef.current
    const now = performance.now()
    const dt = p.at === 0 ? 0 : Math.min((now - p.at) / 1000, 0.1)
    p.at = now
    p.state = stepParallax(p.state, { x, y }, capturedRef.current || shipNear.current, dt)
    drawnPan.current = moved
    placeLayers()
  }, [placeLayers])
  // Back on the sky the stars are new elements: they start where the sky already is, not where it rests.
  useLayoutEffect(() => {
    if (canExplore && screen === "sky") placeLayers()
  }, [canExplore, screen, placeLayers])

  // Where the facets and their names are right now, for the memory star's tag to stay off them.
  const starTagKeepOut = useCallback(
    (width: number, height: number) => {
      const { state } = parallaxRef.current
      const at = pan.offset()
      const boxes = tagKeepOut(width, height, state, planetsOf({ width, height }), at, (id) => starsRef.current?.turned(id) ?? false)
      if (hintShown.current) boxes.push(hintBox(width, height))
      return boxes
    },
    [pan],
  )
  const orbView = useMemo(
    () => (canExplore
        ? {
            offset: pan.offset, world: () => worldSize(pan.size()), offsetOf: (at: Offset) => offsetOf(at, pan.offset(), pan.size()),
            subscribe: pan.subscribe, controls: NO_CONTROLS, onReach,
          }
        : undefined),
    [canExplore, pan, onReach],
  )

  // The ship flies over every screen of the story, once the visitor is in the sky: whoever came to read one entry by its
  // address has none until they go out of it.
  const [inSky, setInSky] = useState(false)
  if (!work && screen === "sky" && !inSky) setInSky(true)
  const shipView = useMemo<ShipView>(() => {
    const covered = !explorable || screen === "portal" || screen === "orbWarp" || screen === "orbReturn"
    switch (screen) {
      case "place":
        return { id: `place ${journey.facetId}`, kind: "place", star: journey.facetId, covered }
      case "entry":
        return { id: `entry ${journey.trail.map(entryKey).join(" ")}`, kind: "entry", star: journey.facetId, covered }
      case "memories":
      case "orbReturn":
        return { id: screen, kind: "memories", star: ORB_CURSOR_ID, covered }
      case "orbWarp":
        return { id: screen, kind: "sky", star: ORB_CURSOR_ID, covered }
      default:
        return { id: screen, kind: "sky", covered }
    }
  }, [screen, explorable, journey.facetId, journey.trail])
  const shipSky = useMemo<ShipSky>(() => {
    const targets = () => {
      const { width, height } = pan.size()
      const { state } = parallaxRef.current
      const reach = width < NARROW_PX ? STAR_REACH.narrow : STAR_REACH.wide
      const point = (x: number, y: number) => ({ left: x, right: x, top: y, bottom: y })
      const stars: ShipTarget[] = FACETS.map((f) => {
        const moved = offsetOfPlace(f, pan.offset(), pan.size())
        return { id: f.id, kind: "star", box: point(f.x * width + state.x + moved.x, (1 - f.y) * height + state.y + moved.y), ...reach }
      })
      const orb = orbPlace.current
      if (orb && orb.shown > 0) {
        stars.push({ id: ORB_CURSOR_ID, kind: "memories", box: point(orb.x, orb.y), wake: orb.lens + ORB_WAKE_PX, core: Math.max(orb.lens * 0.8, 28) })
      }
      return stars
    }
    /** The memory star and, where it has one, its tag, taken back to where they are with the sky at rest: they move with it. */
    const orbBoxes = () => {
      const orb = orbPlace.current
      if (!orb || orb.shown === 0) return []
      const moved = pan.offset()
      const [x, y, around] = [orb.x - moved.x, orb.y - moved.y, orb.lens + ORB_AIR_PX]
      const boxes: KeepOut[] = [{ left: x - around, top: y - around, right: x + around, bottom: y + around }]
      // Its place in the orb's own box, which no zoom of the sky changes.
      const tag = stageRef.current?.querySelector<HTMLElement>("[data-orb-tag]")
      if (!tag?.offsetWidth) return boxes
      const [left, top] = [x + tag.offsetLeft - TAG_AIR_PX, y + tag.offsetTop - TAG_AIR_PX]
      boxes.push({ left, top, right: left + tag.offsetWidth + 2 * TAG_AIR_PX, bottom: top + tag.offsetHeight + 2 * TAG_AIR_PX })
      return boxes
    }
    return {
      pan,
      targets,
      far: () => farRef.current,
      keepOut: () => {
        const { width, height } = pan.size()
        const boxes = [...rockKeepOut(width, height, planetsOf({ width, height }), (id) => starsRef.current?.turned(id) ?? false), ...orbBoxes()]
        // The hint, before it comes too, and the way home, which is written in the same place.
        if (hintShown.current || hintAhead() || lostRef.current) boxes.push({ ...hintBox(width, height), fixed: true })
        return boxes
      },
      bells: () => {
        const bells: Bell[] = targets().map(({ id, kind, box, core }) => ({ id, x: box.left, y: box.top, radius: kind === "star" ? STAR_BELL_PX : core }))
        const { width, height } = pan.size()
        for (const planet of planetsOf(pan.size())) bells.push({ id: planet.id, ...planetDisc(planet, width, height, pan.offset(), parallaxRef.current.state) })
        return bells
      },
      part: (from, to, seconds) => skyRef.current?.part(from, to, seconds) ?? [],
      rang: (bell) => skyRef.current?.ring(bell),
      zoomed: (at) => {
        const [zoom, stage] = [zoomRef.current?.getBoundingClientRect(), stageRef.current?.getBoundingClientRect()]
        if (!zoom?.width || !stage?.width) return at
        const scale = zoom.width / stage.width
        return { x: zoom.left - stage.left + at.x * scale, y: zoom.top - stage.top + at.y * scale }
      },
      drawn: ({ width, height }) => [
        ...planetsOf({ width, height }).map((planet) => planetBox(planet, width, height, pan.offset())),
        // Where the hint is about to be: the ship does not settle there to leave a moment later.
        ...(hintAhead() ? [hintBox(width, height)] : []),
      ],
    }
  }, [pan])
  // A star the ship is near lights up as under a pointer, and holds still for it.
  const onShipNear = useCallback((id: string | null) => {
    shipNear.current = id !== null
    setOrbNear(id === ORB_CURSOR_ID)
    dispatch({ type: "hover", facetId: id === ORB_CURSOR_ID ? null : id })
  }, [])
  const onOrbPlace = useCallback((at: OrbPlace | null) => {
    orbPlace.current = at
  }, [])

  // A deep link lands on a case study without the two clicks that report one, so it reports them itself, the same way,
  // once per landing; later visits to an entry are clicks and report themselves.
  const [landed] = useState(() => {
    const entry = landing.trail[0]
    return entry && { facet: facetIdOf(entry.facet), index: listOf(entry.facet).findIndex((e) => e.slug === entry.slug) }
  })
  useEffect(() => {
    if (!landed) return
    track("facet_opened", { facet: landed.facet })
    // Not in the public list: opened by someone who may, and nothing of it is measured.
    if (landed.index >= 0) track("entry_opened", landed)
  }, [landed])

  // Crossed: the sky eases out of its zoom, with a ripple from the middle, where the portal was.
  useEffect(() => {
    if (!crossed || screenRef.current !== "portal") return
    dispatch({ type: "portalCrossed" })
    skyRef.current?.pulse(0.5, 0.5)
  }, [crossed])

  // The orb opened: fly the tunnel (tinted with the orb's colors) to the memories space, then let it go.
  useEffect(() => {
    if (screen !== "orbWarp") return
    const warp = setTimeout(() => {
      dispatch({ type: "orbArrived" })
      setPortalLinger("out")
      clearTimeout(portalExit.current)
      portalExit.current = setTimeout(() => setPortalLinger(null), ORB_EXIT_MS)
    }, ORB_WARP_MS)
    return () => clearTimeout(warp)
  }, [screen])

  // The way back: the same tunnel at about half the trip, opening over the memories and fading into the sky, which
  // is already painting. Under reduced motion there is no tunnel: the memories just fade out over the sky.
  useEffect(() => {
    if (screen !== "orbReturn") return
    const back = setTimeout(
      () => {
        dispatch({ type: "orbReturned" })
        if (reduced) return
        setPortalLinger("back")
        clearTimeout(portalExit.current)
        portalExit.current = setTimeout(() => setPortalLinger(null), ORB_RETURN_EXIT_MS)
      },
      reduced ? ORB_RETURN_REDUCED_MS : ORB_RETURN_MS,
    )
    return () => clearTimeout(back)
  }, [screen, reduced])
  useEffect(() => () => clearTimeout(portalExit.current), [])

  // The captured star (cursor) or the hovered/keyboard-focused one lights up in the sky.
  const focusIndex = focusIndexFor(screen, cursorTarget?.id ?? null, journey.hoveredFacet, FACET_IDS)
  useEffect(() => {
    skyRef.current?.focus(focusIndex >= 0 ? focusIndex : null)
  }, [focusIndex])

  const openPanel = (source: SignInSource) => {
    setNotice(null)
    setPanel(source)
  }

  const enterMemories = (at: SkyPoint) => {
    if (screenRef.current !== "sky") return
    track("memory_orb_opened")
    skyRef.current?.pulse(at.x, at.y)
    dispatch({ type: "orbOpened", ...onScreen(at, pan.offset(), pan.size()) })
  }

  // What the star does for a visitor whose session is known: in, the panel, or why it stays closed.
  const actOnStar = (who: Visitor, at: SkyPoint) => {
    if (screenRef.current !== "sky") return
    if (who.status === "approved") enterMemories(at)
    else if (who.status === "pending" || who.status === "rejected") setNotice({ reason: who.status, username: who.username })
    else if (who.status === "anonymous") openPanel("star")
  }

  const onStar = (at: SkyPoint) => {
    orbAt.current = at
    setNotice(null)
    if (visitor.status === "approved") enterMemories(at)
    else if (visitor.status === "anonymous") openPanel("star")
    // Unknown yet: wait for the answer. Waiting or turned down: ask again first, the owner may have approved meanwhile.
    else void (refreshVisitor?.() ?? Promise.resolve(visitor)).then((who) => actOnStar(who, at))
  }

  const onSignedIn = (who: Visitor) => {
    const source = panel
    setPanel(null)
    if (source === "star") actOnStar(who, orbAt.current)
    else if (source === "memories") {
      if (who.status === "approved") setMemoriesKey((k) => k + 1)
      else {
        dispatch({ type: "back" })
        if (who.status === "pending" || who.status === "rejected") setNotice({ reason: who.status, username: who.username })
      }
    }
  }

  const onSignOut = () => {
    setNotice(null)
    setSignOutFailed(false)
    void signOut().then((done) => {
      if (!done) {
        setSignOutFailed(true)
        // It is said in the cabin, which may have been closed meanwhile.
        shipRef.current?.openCabin()
        return
      }
      // The memories are for an approved account: signing out inside them goes back to the sky.
      if (screenRef.current === "memories") dispatch({ type: "back" })
    })
  }

  const star = starCopy(visitor)
  const origin = journeyOriginFor(journey, facet)
  // The work hangs no orb, so its portal never opens and the memories are never mounted or asked for.
  const orbShown = !work && (screen === "sky" || screen === "orbWarp" || screen === "memories" || screen === "orbReturn")
  const tunnelUp = screen === "orbWarp" || (screen === "orbReturn" && !reduced)
  const tunnelBack = screen === "orbReturn" || portalLinger === "back"
  const isOwner = visitor.status === "approved" && visitor.isOwner === true

  // Over the sky there is nothing to read, so nothing to select (globals.css).
  const still = screen !== "place" && screen !== "entry" && screen !== "memories"

  const back = () => {
    hush()
    dispatch({ type: "back" })
  }
  const follow = (entry: EntryRef) => {
    hush()
    const index = listOf(entry.facet).findIndex((e) => e.slug === entry.slug)
    if (index >= 0) track("entry_opened", { facet: facetIdOf(entry.facet), index })
    dispatch({ type: "linkFollowed", entry })
  }

  const entries = opened ? listOf(opened) : []
  const list = opened && content.lists[opened]
  // Someone with an account is told that something may be missing; anyone else has all that the page has.
  const failed = list?.state === "failed" && (entries.length === 0 || typeof reader === "string")
  const placeState = failed ? "failed" : list?.state === "loading" || (asks && !list) ? "loading" : "ready"
  // Reading: the way back leads to the entry the link was in, or to the star.
  const from = journey.trail.at(-2)
  const fromTitle = from && (listed(from)?.title ?? loaded(from)?.title)
  const account = accountOf(visitor, signOutFailed)
  // Signing out keeps the cabin open: it is where the answer is seen.
  const session: ShipAction | null = account.action && { id: account.action.does, label: account.action.label, stays: account.action.does === "signOut" }
  // In a star's place the bar has it already.
  const shipActions: ShipAction[] = isOwner && screen !== "place" ? [{ id: "write", label: "Escribir", href: "/estudio" }] : []
  const onShipAction = (id: string) => {
    if (id === "intro") onReplayIntro?.()
    else if (id === "signIn") openPanel(screen === "memories" ? "memories" : "sky")
    else if (id === "signOut") onSignOut()
  }
  const editing = reading && (listed(reading)?.id ?? loaded(reading)?.id)

  return (
    <main
      ref={(el) => {
        stageRef.current = el
        setStage(el)
      }}
      data-still={still || undefined}
      className="ui relative h-svh w-full clip-overflow bg-void font-sans text-ink"
      style={themeVars(params)}
    >
      <div
        ref={zoomRef}
        data-explorable={exploring || undefined}
        className="sky absolute inset-0"
        style={{ transform: `scale(${zoomFor(screen)})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
      >
        <HalftoneSky
          ref={skyRef}
          anchors={anchors}
          names={names}
          hidden={skyPausedFor(screen)}
          allowSparkles={screen === "sky"}
          pan={canExplore ? pan.offset : undefined}
          onLayerShift={onLayerShift}
          onQuality={(level) => setSlow(level > 0)}
          onUnavailable={() => setSkyFailed(true)}
          onReady={onReady}
        >
          {/* First, so every star and every name is painted over it. */}
          {!work && <div ref={farRef} aria-hidden="true" className="rocks pointer-events-none absolute inset-0 clip-overflow" />}
          {screen === "sky" && (
            <FacetStars
              facets={facets}
              hovered={journey.hoveredFacet}
              sky={skyRef}
              layerRef={starsRef}
              onReach={onReach}
              onHover={(id) => dispatch({ type: "hover", facetId: id })}
              onOpen={(f) => {
                track("facet_opened", { facet: f.id })
                dispatch({ type: "facetOpened", facetId: f.id, at: onScreen(f, pan.offset(), pan.size()) })
              }}
            />
          )}
          {orbShown && (
            <Orb
              active={screen !== "memories"}
              interactive={screen === "sky"}
              held={cursorTarget?.id === ORB_CURSOR_ID || orbNear || screen === "orbWarp"}
              parked={screen === "orbReturn"}
              sky={skyRef}
              keepOut={keepOut}
              tagKeepOut={starTagKeepOut}
              view={orbView}
              layerRef={orbLayerRef}
              fallbackGlow={skyFailed}
              onSummon={() => track("memory_orb_summoned")}
              onPlace={onOrbPlace}
              label={star.label}
              shortLabel={star.short}
              context={star.context}
              locked={star.locked}
              onOpen={onStar}
            />
          )}
        </HalftoneSky>
      </div>

      <div
        className="veil pointer-events-none absolute inset-0 bg-void"
        style={{ opacity: veilFor(screen) }}
      />

      {/* The page always has its heading; over the sky of "/" nothing is written in the corners. */}
      {screen === "sky" && !work && <h1 className="sr-only">patriciopastor</h1>}
      {screen === "sky" && work && (
        <h1 className={`rise pointer-events-none absolute m-0 font-normal ${BAR_TOP} ${BAR_LEFT} ${BAR_CONTROL} ${SHADOW}`}>
          <span className="name-ground">patriciopastor</span>
        </h1>
      )}

      {screen === "place" && facet && (
        <div className="absolute inset-0 isolate">
          <BackButton label="Universo" hint="Volver al universo" onClick={() => dispatch({ type: "back" })} portal={flying} />
          {isOwner && <OwnerLink href="/estudio">Escribir</OwnerLink>}
          <FacetPlace
            facet={facet}
            entries={entries}
            state={placeState}
            onRetry={() => void store.askList(reader, contentFacetOf(facet.id))}
            onOpenEntry={(index) => {
              track("entry_opened", { facet: facet.id, index })
              dispatch({ type: "entryOpened", entry: { facet: contentFacetOf(facet.id), slug: entries[index]!.slug } })
            }}
          />
        </div>
      )}

      {screen === "entry" && facet && (
        <div className="absolute inset-0">
          {/* Lifted over the entry's panel, which spans the screen and scrolls its text under the way back; first in the
              DOM, so it stays first in the tab order. */}
          <div className="relative z-10">
            {from ? (
              <BackButton label={fromTitle ?? "Volver"} hint="Volver a donde estabas" onClick={back} portal={flying} />
            ) : (
              <BackButton label={facet.name} hint={`Volver a ${facet.name}`} onClick={back} portal={flying} />
            )}
            {isOwner && editing && <OwnerLink href={`/estudio/${editing}`}>Editar</OwnerLink>}
          </div>
          {/* The entries a link was followed from stay as they were left, under the one on screen. */}
          {journey.trail.map((entry, i) => (
            <EntryLayer
              key={`${i} ${entryKey(entry)}`}
              entry={entry}
              listed={listed(entry)}
              state={content.entries[entryKey(entry)]}
              covered={i < journey.trail.length - 1}
              onFollow={follow}
              onRetry={() => void store.askEntry(reader, entry)}
            />
          ))}
        </div>
      )}

      {(screen === "memories" || screen === "orbReturn") && (
        <div
          data-memories-layer
          className="absolute inset-0"
          style={{
            // Reduced motion: no tunnel on the way back, so the memories fade out over the sky instead of being cut.
            opacity: reduced && screen === "orbReturn" ? 0 : 1,
            transition: reduced ? `opacity ${ORB_RETURN_REDUCED_MS}ms ease` : undefined,
          }}
        >
          {/* The place paints its own opaque void, so the way back sits above it. */}
          <MemoriesSpace key={memoriesKey} accent={ORB_PORTAL.rings[1]} onSignIn={() => openPanel("memories")} />
          {screen === "memories" && (
            <BackButton label="Universo" hint="Volver al universo" onClick={() => dispatch({ type: "back" })} portal={flying} />
          )}
        </div>
      )}

      {(tunnelUp || portalLinger) && (
        <div
          data-portal
          aria-hidden="true"
          className="portal-layer pointer-events-none absolute inset-0"
          style={{
            opacity: tunnelUp ? 1 : 0,
            transform: `scale(${tunnelUp ? 1 : 1.5})`,
            transformOrigin: `${origin.x}% ${origin.y}%`,
            // The way back lets go faster, and finishes fading before the layer is removed.
            ...(tunnelBack
              ? {
                  transition: `opacity ${ORB_RETURN_FADE_MS}ms cubic-bezier(0.23, 1, 0.32, 1), transform ${ORB_RETURN_EXIT_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`,
                }
              : null),
          }}
        >
          <div
            className={tunnelBack ? "portal-in portal-in-back absolute inset-0" : "portal-in absolute inset-0"}
            style={{ transformOrigin: `${origin.x}% ${origin.y}%` }}
          >
            <AsciiTunnel state="granted" palette={ORB_PORTAL} />
          </div>
        </div>
      )}

      {exploring && helm === "hand" && !going && !notice && <ExploreHint explored={explored} onShown={onHintShown} />}
      {!work && explorable && screen === "sky" && panel === null && !notice && <WayHome lost={lost} onHome={onHome} />}
      {!work && screen === "sky" && notice && (
        <AccessNotice reason={notice.reason} username={notice.username} onClose={() => setNotice(null)} />
      )}
      {work && screen === "sky" && <StoryLink />}
      {/* Last in the tab order, after what the screen is for. */}
      {inSky && (
        <Ship
          ref={shipRef}
          stage={stage}
          view={shipView}
          sky={shipSky}
          who={account.who}
          alert={account.alert}
          session={session}
          first={screen === "sky" && onReplayIntro ? REPLAY : undefined}
          rest={shipActions}
          onAction={onShipAction}
          reduced={reduced}
          slow={slow}
          quiet={hintUp || lost || notice !== null || panel !== null}
          held={notice !== null || panel !== null || going}
          onNear={onShipNear}
          onHelm={setHelm}
        />
      )}
      <MagneticCursor stageRef={stageRef} onCapture={onCapture} />
      <ContextPanel target={cursorTarget} />
      {!work && (
        <SignInPanel
          open={panel !== null}
          source={panel ?? "sky"}
          container={stage}
          onClose={() => setPanel(null)}
          onSignedIn={onSignedIn}
        />
      )}
    </main>
  )
}
