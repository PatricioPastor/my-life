import { letterTimeline, type LetterTimeline } from "./letter-timeline"

export type PhraseKind = "life" | "different"
export type PhaseDurations = Record<PhraseKind, number>

export const LIFE_PHRASE = "esta, es mi vida"
export const DIFFERENT_PHRASE = "pero narrada de una forma diferente"

/** Every phrase lasts exactly this long: enter + hold + exit (the last one has no exit, then the CTA). The hold is derived from it. */
export const CYCLE_MS = 3200

export function phraseTimeline(kind: PhraseKind, text: string): LetterTimeline {
  // The last phrase stays for the CTA; the first makes way for it.
  return letterTimeline(text, text, { cycleMs: CYCLE_MS, exit: kind === "life" })
}

/** Phase durations of the timed steps, straight from the timelines (nothing hard-coded to a single number). */
export function phaseDurations(): PhaseDurations {
  return {
    life: phraseTimeline("life", LIFE_PHRASE).totalMs,
    different: phraseTimeline("different", DIFFERENT_PHRASE).totalMs,
  }
}
