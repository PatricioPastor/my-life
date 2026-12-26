"use client"

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import {
  FACETS,
  FacetPlace,
  FacetStars,
  facetAnchors,
  facetsWithProjects,
  findFacet,
  workFacets,
  type FacetEntry,
} from "@/features/facets"
import { SignInPanel, signOut, type SignInSource, type Visitor } from "@/features/auth"
import { ContextPanel, MagneticCursor, type CursorTarget } from "@/features/cursor"
import { MemoriesSpace } from "@/features/memories"
import { useReducedMotion } from "@/features/onboarding/reader/use-reduced-motion"
import { ORB_CURSOR_ID, ORB_PORTAL, Orb } from "@/features/orb"
import { AsciiTunnel } from "@/features/portal/ascii-tunnel"
import type { Project } from "@/features/projects"
import { CaseStudy, READER_PAGES, Reader, pagesOf } from "@/features/reader"
import { HalftoneSky, resolveSkyParams, type HalftoneSkyHandle, type SkyPresetName } from "@/features/sky"
import { track } from "@/shared/analytics"
import { AccessNotice } from "./access-notice"
import { AccountControl } from "./account-control"
import { BackButton } from "./back-button"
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
import { skyKeepOut, tagKeepOut } from "./sky-keep-out"
import { starCopy } from "./star-copy"
import { themeVars } from "./theme"

const FACET_IDS = FACETS.map((f) => f.id)

const SHADOW = "[text-shadow:0_1px_10px_rgba(0,0,0,0.9)]"

const ANONYMOUS: Visitor = { status: "anonymous" }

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
  /** The case studies behind Proyectos, loaded on the server. */
  projects: readonly Project[]
  /** Work only: the slug of a case study to open straight away (a deep link). An unknown one opens the sky. */
  openProject?: string
  /** Story only: the visitor went through the portal; the sky eases out of its zoom and comes alive. */
  crossed?: boolean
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
  projects,
  openProject,
  crossed = false,
  onReady,
  visitor = ANONYMOUS,
  refreshVisitor,
}: JourneyProps) {
  const work = mode === "work"
  // Where the journey lands: behind the portal, the sky, or (a deep link) straight on one case study.
  const [landing] = useState(() => initialJourneyStateFor(mode, projects.findIndex((p) => p.meta.slug === openProject)))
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
  const layerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLElement>(null)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [cursorTarget, setCursorTarget] = useState<CursorTarget | null>(null)

  const params = useMemo(() => resolveSkyParams(preset), [preset])
  const planet = useMemo(
    () => (params.planet ? { x: params.planetX, y: params.planetY, radius: params.planetRadius } : undefined),
    [params],
  )
  const keepOut = useCallback((width: number, height: number) => skyKeepOut(width, height, planet), [planet])
  const { screen } = journey
  // Derived once per set of case studies, not on every render, so the stars and the place keep the same facets.
  const facets = useMemo(() => {
    const fed = facetsWithProjects(projects)
    return work ? workFacets(fed) : fed
  }, [projects, work])
  const anchors = useMemo(() => facetAnchors(facets), [facets])
  const facet = findFacet(journey.facetId, facets)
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

  // Stable, so the sky's render loop never re-subscribes; it moves the label layer without React state.
  const onLayerShift = useCallback((x: number, y: number) => {
    const layer = layerRef.current
    const p = parallaxRef.current
    const now = performance.now()
    const dt = p.at === 0 ? 0 : Math.min((now - p.at) / 1000, 0.1)
    p.at = now
    p.state = stepParallax(p.state, { x, y }, capturedRef.current, dt)
    if (layer) layer.style.transform = `translate(${p.state.x}px, ${p.state.y}px)`
  }, [])

  // Where the facets and their names are right now, for the memory star's tag to stay off them.
  const starTagKeepOut = useCallback(
    (width: number, height: number) => tagKeepOut(width, height, parallaxRef.current.state, planet),
    [planet],
  )

  // A deep link lands on a case study without the two clicks that report one, so it reports them itself, the same way,
  // once per landing; later visits to an entry are clicks and report themselves.
  useEffect(() => {
    if (landing.screen !== "entry" || landing.facetId !== "projects") return
    track("facet_opened", { facet: landing.facetId })
    track("entry_opened", { facet: landing.facetId, index: landing.entryIndex })
  }, [landing])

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
    dispatch({ type: "orbOpened", ...at })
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
  const shown = facet ?? facets[0]
  // Undefined only while a facet with no entries is open (Proyectos with no case study); then no entry can be.
  const entry: FacetEntry | undefined = shown.entries[journey.entryIndex] ?? shown.entries[0]
  const pages = entry?.blocks ? pagesOf(entry.blocks) : undefined
  const pageCount = pages?.length ?? READER_PAGES.length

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
        className="sky absolute inset-0"
        style={{ transform: `scale(${zoomFor(screen)})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
      >
        <HalftoneSky
          ref={skyRef}
          preset={preset}
          anchors={anchors}
          hidden={skyPausedFor(screen)}
          allowSparkles={screen === "sky"}
          onLayerShift={onLayerShift}
          onUnavailable={() => setSkyFailed(true)}
          onReady={onReady}
        >
          {screen === "sky" && (
            <FacetStars
              facets={facets}
              hovered={journey.hoveredFacet}
              sky={skyRef}
              layerRef={layerRef}
              onHover={(id) => dispatch({ type: "hover", facetId: id })}
              onOpen={(f) => {
                track("facet_opened", { facet: f.id })
                dispatch({ type: "facetOpened", facetId: f.id })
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
        <div className="absolute inset-0">
          <BackButton label="Universo" hint="Volver al universo" onClick={() => dispatch({ type: "back" })} />
          <FacetPlace
            facet={facet}
            onOpenEntry={(index) => {
              track("entry_opened", { facet: facet.id, index })
              dispatch({ type: "entryOpened", index })
            }}
          />
        </div>
      )}

      {screen === "entry" && facet && entry && (
        <div className="absolute inset-0">
          {/* Lifted over the case study's panel, which spans the screen and scrolls its text under the way back on a
              phone; first in the DOM, so it stays first in the tab order. */}
          <div className="relative z-10">
            <BackButton label={facet.name} hint={`Volver a ${facet.name}`} onClick={() => dispatch({ type: "back" })} />
          </div>
          {/* A case study reads as one text with its stack beside it; the placeholder entries keep the paged reader. */}
          {facet.id === "projects" ? (
            <CaseStudy
              meta={entry.meta}
              title={entry.title}
              summary={entry.summary}
              logo={entry.logo}
              stack={entry.stack ?? []}
              blocks={entry.blocks ?? []}
            />
          ) : (
            <div className="pointer-events-none absolute inset-0 flex justify-center overflow-y-auto overscroll-contain px-6 [@media(max-height:520px)]:pt-[76px]">
              <Reader
                meta={entry.meta}
                title={entry.title}
                logo={entry.logo}
                pages={pages}
                page={journey.page}
                onPrev={() => dispatch({ type: "prevPage" })}
                onNext={() => dispatch({ type: "nextPage", pageCount })}
              />
            </div>
          )}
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
