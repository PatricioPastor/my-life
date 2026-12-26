import type { PhaseDurations } from "./phrases"

/**
 * The intro, played only on request (`?intro` or "Ver intro"): `done` is where it rests, `idle` waits for its font,
 * then the two phrases, the CTA and the story. There is no greeting, no question and no hardware step.
 */
export type OnboardingPhase = "done" | "idle" | "life" | "different" | "cta" | "story"

export interface OnboardingState {
  phase: OnboardingPhase
  /** Timestamp (injected) at which the current phase began. */
  enteredAt: number
  /** Total time of each timed phase, from the letter timelines (injected, never hard-coded here). */
  durations: PhaseDurations
}

export type OnboardingEvent =
  | { type: "request" }
  | { type: "play"; now: number; durations: PhaseDurations }
  | { type: "tick"; now: number }
  | { type: "cta" }
  | { type: "continue" }
  | { type: "skip" }

export const initialOnboarding: OnboardingState = {
  phase: "done",
  enteredAt: 0,
  durations: { life: 0, different: 0 },
}

const TIMED_NEXT: Partial<Record<OnboardingPhase, OnboardingPhase>> = {
  life: "different",
  different: "cta",
}

function holdFor(s: OnboardingState): number {
  return s.phase === "life" || s.phase === "different" ? s.durations[s.phase] : 0
}

export function onboardingReducer(state: OnboardingState, event: OnboardingEvent): OnboardingState {
  switch (event.type) {
    case "request":
      return state.phase === "done" ? { ...state, phase: "idle" } : state
    case "play":
      return state.phase === "idle" ? { phase: "life", enteredAt: event.now, durations: event.durations } : state
    case "tick": {
      const next = TIMED_NEXT[state.phase]
      if (!next || event.now - state.enteredAt < holdFor(state)) return state
      return { ...state, phase: next, enteredAt: event.now }
    }
    case "cta":
      return state.phase === "cta" ? { ...state, phase: "story" } : state
    case "continue":
      return state.phase === "story" ? { ...state, phase: "done" } : state
    case "skip":
      return skipOffered(state) ? { ...state, phase: "done" } : state
  }
}

/** Milliseconds until the next timed step, or null when the phase waits for the visitor (or nothing plays). */
export function dueIn(state: OnboardingState, now: number): number | null {
  if (!(state.phase in TIMED_NEXT)) return null
  return Math.max(0, state.enteredAt + holdFor(state) - now)
}

/** "Saltar" is there from the first moment the intro is up (even before its font) until it is done. */
export function skipOffered(state: OnboardingState): boolean {
  return state.phase !== "done"
}
