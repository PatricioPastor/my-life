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
import { SignInPanel, signOut, type SignInSource, type Visitor } from "@/features/auth"
import type { ContentFacet, PublishedSummary } from "@/features/content/entry"
import { hush } from "@/features/content/reader/now-playing"
import { ContextPanel, MagneticCursor, type CursorTarget } from "@/features/cursor"
import { MemoriesSpace } from "@/features/memories"
import { useReducedMotion } from "@/features/onboarding/reader/use-reduced-motion"
import { ORB_CURSOR_ID, ORB_PORTAL, Orb } from "@/features/orb"
import { AsciiTunnel } from "@/features/portal/ascii-tunnel"
import type { Project } from "@/features/projects"
import { HalftoneSky, onScreen, resolveSkyParams, type HalftoneSkyHandle, type Offset, type SkyPresetName } from "@/features/sky"
import { track } from "@/shared/analytics"
import { AccessNotice } from "./access-notice"
import { AccountControl } from "./account-control"
import { BackButton } from "./back-button"
import { createContentStore, entryKey, type EntryRef, type Reader } from "./content-store"
import { EntryLayer, preloadReader } from "./entry-layer"
import { ExploreHint, hintBox } from "./explore-hint"
import { OwnerLink } from "./owner-link"
import { ReplayIntroButton } from "./replay-intro-button"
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
import { accountWidth, controlBoxes, skyKeepOut, tagKeepOut } from "./sky-keep-out"
import { starCopy } from "./star-copy"
import { themeVars } from "./theme"
import { useSkyPan } from "./use-sky-pan"

const FACET_IDS = FACETS.map((f) => f.id)

const SHADOW = "[text-shadow:0_1px_10px_rgba(0,0,0,0.9)]"

const ANONYMOUS: Visitor = { status: "anonymous" }
const NOTHING_PUBLISHED = {}
const REST: Offset = { x: 0, y: 0 }

/** Whose content it is: only an approved account is anybody. Undefined while the session is unknown. */
const readerOf = (visitor: Visitor): Reader =>
  visitor.status === "loading" ? undefined : visitor.status === "approved" ? visitor.username : null

interface JourneyProps {
  preset?: SkyPresetName
  /**
   * `story` (the default) is the whole journey, behind the portal until the visitor crosses. `work` is the public galaxy:
   * it opens on the sky, lights only Proyectos, hangs no memory orb, has no account control and offers "Mi historia"
   * instead of the intro replay.
   */
  mode?: JourneyMode
  /** Plays the onboarding again over this journey. The control only shows when given, and never in the work. */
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
  /** Story only: who is visiting (the accounts port). It sets what the memory star and the account control offer. */
  visitor?: Visitor
  /** Story only: reads the session again (the star asks before telling a waiting account to wait). */
  refreshVisitor?: () => Promise<Visitor>
}

export function Journey({
  preset = "ember",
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
  const orbLayerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLElement>(null)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [cursorTarget, setCursorTarget] = useState<CursorTarget | null>(null)

  const params = useMemo(() => resolveSkyParams(preset), [preset])
  const planet = useMemo(
    () => (params.planet ? { x: params.planetX, y: params.planetY, radius: params.planetRadius } : undefined),
    [params],
  )
  const keepOut = useCallback(
    (width: number, height: number, pan?: Offset) =>
      skyKeepOut(width, height, planet, pan, (id) => starsRef.current?.turned(id) ?? false),
    [planet],
  )
  const { screen } = journey
  // The stars never change with what they hold: the sky and their names are drawn once.
  const facets = work ? WORK_FACETS : FACETS
  const anchors = useMemo(() => facetAnchors(facets), [facets])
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

  // The sky is somewhat larger than the screen, and the visitor may move it: with a hand, the trackpad or the arrows.
  const canExplore = !work
  const exploring = canExplore && explorable && screen === "sky" && panel === null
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
    onExplore: () => {
      if (measured.current) return
      measured.current = true
      setExplored(true)
      track("sky_explored")
    },
  })
  const hintShown = useRef(false)
  const onHintShown = useCallback((shown: boolean) => {
    hintShown.current = shown
  }, [])

  // Stable, so the sky's render loop never re-subscribes; it moves what hangs in the sky without React state, on the
  // same frame and by the same whole pixels as the picture.
  const drawnPan = useRef(REST)
  const placeLayers = useCallback(() => {
    const moved = drawnPan.current
    starsRef.current?.place(parallaxRef.current.state, canExplore ? moved : undefined, pan.size())
    const orbLayer = orbLayerRef.current
    const transform = moved.x === 0 && moved.y === 0 ? "" : `translate(${moved.x}px, ${moved.y}px)`
    if (orbLayer && orbLayer.style.transform !== transform) orbLayer.style.transform = transform
  }, [pan, canExplore])
  const onLayerShift = useCallback((x: number, y: number, moved: Offset) => {
    const p = parallaxRef.current
    const now = performance.now()
    const dt = p.at === 0 ? 0 : Math.min((now - p.at) / 1000, 0.1)
    p.at = now
    p.state = stepParallax(p.state, { x, y }, capturedRef.current, dt)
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
      const boxes = tagKeepOut(width, height, { x: state.x + at.x, y: state.y + at.y }, planet, at, (id) => starsRef.current?.turned(id) ?? false)
      if (hintShown.current) boxes.push(hintBox(width, height))
      return boxes
    },
    [planet, pan],
  )
  const account = accountWidth(visitor)
  const controls = useCallback((width: number, height: number) => controlBoxes(width, height, account), [account])
  const orbView = useMemo(
    () => (canExplore ? { offset: pan.offset, subscribe: pan.subscribe, controls, onReach: pan.reveal } : undefined),
    [canExplore, pan, controls],
  )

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
  const editing = reading && (listed(reading)?.id ?? loaded(reading)?.id)

  return (
    <main
      ref={(el) => {
        stageRef.current = el
        setStage(el)
      }}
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
          preset={preset}
          anchors={anchors}
          hidden={skyPausedFor(screen)}
          allowSparkles={screen === "sky"}
          pan={canExplore ? pan.offset : undefined}
          onLayerShift={onLayerShift}
          onUnavailable={() => setSkyFailed(true)}
          onReady={onReady}
        >
          {screen === "sky" && (
            <FacetStars
              facets={facets}
              hovered={journey.hoveredFacet}
              sky={skyRef}
              layerRef={starsRef}
              covers={controls}
              onReach={pan.reveal}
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
              held={cursorTarget?.id === ORB_CURSOR_ID || screen === "orbWarp"}
              parked={screen === "orbReturn"}
              sky={skyRef}
              keepOut={keepOut}
              tagKeepOut={starTagKeepOut}
              view={orbView}
              layerRef={orbLayerRef}
              fallbackGlow={skyFailed}
              onSummon={() => track("memory_orb_summoned")}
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

      {screen === "sky" && (
        <h1
          className={`rise pointer-events-none absolute top-[max(2.5rem,calc(env(safe-area-inset-top)+0.75rem))] left-12 m-0 text-xs font-normal tracking-[0.12em] text-ink-muted ${SHADOW}`}
        >
          patriciopastor
        </h1>
      )}

      {screen === "place" && facet && (
        <div className="absolute inset-0 isolate">
          <BackButton label="Universo" hint="Volver al universo" onClick={() => dispatch({ type: "back" })} />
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
              <BackButton label={fromTitle ?? "Volver"} hint="Volver a donde estabas" onClick={back} />
            ) : (
              <BackButton label={facet.name} hint={`Volver a ${facet.name}`} onClick={back} />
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
            <>
              <BackButton label="Universo" hint="Volver al universo" onClick={() => dispatch({ type: "back" })} />
              <AccountControl visitor={visitor} onSignIn={() => openPanel("memories")} onSignOut={onSignOut} signOutFailed={signOutFailed} />
            </>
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

      {!work && onReplayIntro && screen === "sky" && <ReplayIntroButton onClick={onReplayIntro} />}
      {!work && screen === "sky" && (
        <AccountControl visitor={visitor} onSignIn={() => openPanel("sky")} onSignOut={onSignOut} signOutFailed={signOutFailed} />
      )}
      {exploring && !notice && <ExploreHint explored={explored} onShown={onHintShown} />}
      {!work && screen === "sky" && notice && (
        <AccessNotice reason={notice.reason} username={notice.username} onClose={() => setNotice(null)} />
      )}
      {work && screen === "sky" && <StoryLink />}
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
