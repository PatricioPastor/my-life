"use client"

import { useCallback, useEffect, useReducer } from "react"
import { FONT_WAIT_MS, fontReadyOrTimeout, loadGambarino } from "./font"
import { forcedIntro } from "./forced-intro"
import { dueIn, initialOnboarding, onboardingReducer } from "./onboarding-machine"
import { phaseDurations } from "./phrases"

/**
 * Drives the intro machine. It rests done (the page opens on the portal) unless the query asks for it (`?intro`), and
 * `replay` asks for it again. Asked for, it waits (up to a cap) for Gambarino, so the first phrase never swaps faces
 * mid-fade, then schedules its timed steps. Nothing about it is remembered.
 */
export function useOnboarding() {
  const [state, dispatch] = useReducer(onboardingReducer, initialOnboarding)
  const { phase } = state

  // Read after mount, so the static page always renders the portal first.
  useEffect(() => {
    if (forcedIntro(window.location.search)) dispatch({ type: "request" })
  }, [])

  useEffect(() => {
    if (phase !== "idle") return
    let cancelled = false
    void fontReadyOrTimeout(loadGambarino, FONT_WAIT_MS).then(() => {
      if (!cancelled) dispatch({ type: "play", now: performance.now(), durations: phaseDurations() })
    })
    return () => {
      cancelled = true
    }
  }, [phase])

  useEffect(() => {
    const armedAt = performance.now()
    const wait = dueIn(state, armedAt)
    if (wait === null) return
    // Timers can fire a hair early; never let that stall the phase.
    const id = setTimeout(() => dispatch({ type: "tick", now: Math.max(performance.now(), armedAt + wait) }), wait)
    return () => clearTimeout(id)
  }, [state])

  const replay = useCallback(() => dispatch({ type: "request" }), [])

  return [state, dispatch, replay] as const
}
