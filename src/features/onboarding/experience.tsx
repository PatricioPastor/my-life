"use client"

import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import { SignInPanel, useVisitor, type Visitor } from "@/features/auth"
import { MagneticCursor } from "@/features/cursor"
import { PortalEntry, type PortalEntryProps } from "@/features/entry"
import type { Galaxy } from "@/features/facets/load-galaxy"
import { track } from "@/shared/analytics"
import type { Story } from "@/shared/content"
import { Onboarding } from "./onboarding"
import { useOnboarding } from "./use-onboarding"

// The heavy client tree (sky, cursor, shaders) is its own chunk, fetched and mounted behind the portal at once.
const LazyJourney = dynamic(() => import("@/features/journey").then((m) => m.Journey), { ssr: false })

/** After a click (or the auto-enter), the portal's warp runs this long before the sky takes over. */
export const CROSS_WARP_MS = 600
/** Then the portal fades and grows away over the sky, and leaves the DOM. The whole crossing stays within 1.5 s. */
export const CROSS_FADE_MS = 900
// How long the intro layer takes to fade once it is done, before it leaves the DOM.
const LEAVE_MS = 900

/** How the portal reads the visitor: unknown yet, nobody, or somebody who goes through without a click. */
function sessionOf(visitor: Visitor): PortalEntryProps["session"] {
  if (visitor.status === "loading") return "loading"
  return visitor.status === "anonymous" ? "none" : "known"
}

interface ExperienceProps extends Galaxy {
  story: Story
}

/**
 * "/": the portal first, the journey (the sky) already loading behind it, and the intro layered above both only when
 * asked for (`?intro`, or "Ver intro" in the sky). Crossing reuses the portal's warp and the sky's zoom.
 * What the stars list for anyone comes from the server and is passed through to the journey.
 */
export function Experience({ story, published, projects }: ExperienceProps) {
  const [intro, dispatch, replay] = useOnboarding()
  const { visitor, refresh } = useVisitor()
  const [introGone, setIntroGone] = useState(true)
  // "warp" from the click until the sky takes over, "open" once it has; the portal layer then fades out and goes.
  const [crossing, setCrossing] = useState<"no" | "warp" | "open">("no")
  const [journeyReady, setJourneyReady] = useState(false)
  const [portalGone, setPortalGone] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const introOn = intro.phase !== "done"
  const fading = crossing === "open" && journeyReady

  // The intro layer comes up at once when asked for, and fades before it leaves.
  if (introOn && introGone) setIntroGone(false)
  useEffect(() => {
    if (introOn) return
    const id = setTimeout(() => setIntroGone(true), LEAVE_MS)
    return () => clearTimeout(id)
  }, [introOn])

  useEffect(() => {
    if (crossing !== "warp") return
    const id = setTimeout(() => setCrossing("open"), CROSS_WARP_MS)
    return () => clearTimeout(id)
  }, [crossing])

  useEffect(() => {
    if (!fading) return
    const id = setTimeout(() => setPortalGone(true), CROSS_FADE_MS)
    return () => clearTimeout(id)
  }, [fading])

  const cross = () => {
    setPanelOpen(false)
    setCrossing((c) => (c === "no" ? "warp" : c))
  }

  const replayIntro = () => {
    track("intro_replayed")
    replay()
  }

  return (
    <>
      <LazyJourney
        published={published}
        projects={projects}
        crossed={crossing === "open"}
        explorable={portalGone && !introOn}
        onReady={() => setJourneyReady(true)}
        visitor={visitor}
        refreshVisitor={refresh}
        // Only offered on the sky, once the intro is gone, so it never sits (focusable, magnetic) under the layer.
        onReplayIntro={portalGone && !introOn ? replayIntro : undefined}
      />
      {!portalGone && (
        <div
          ref={(el) => {
            stageRef.current = el
            setStage(el)
          }}
          data-portal-layer
          data-panel={panelOpen ? "open" : undefined}
          className="portal-layer fixed inset-0 z-40"
          style={{
            opacity: fading ? 0 : 1,
            transform: `scale(${fading ? 1.5 : 1})`,
            pointerEvents: fading ? "none" : undefined,
          }}
        >
          {/* With ?intro the portal waits for the intro to end, then builds itself. */}
          {!introOn && (
            <PortalEntry
              session={sessionOf(visitor)}
              leaving={crossing !== "no"}
              onIncognito={() => {
                track("incognito_entered")
                cross()
              }}
              onSignIn={() => setPanelOpen(true)}
              onAutoEnter={cross}
            />
          )}
          <SignInPanel
            open={panelOpen}
            source="portal"
            container={stage}
            onClose={() => setPanelOpen(false)}
            // Any account goes through: the sky is open to everyone; the star tells a pending one to wait.
            onSignedIn={cross}
          />
          <MagneticCursor stageRef={stageRef} />
        </div>
      )}
      {!introGone && <Onboarding story={story} state={intro} dispatch={dispatch} />}
    </>
  )
}
