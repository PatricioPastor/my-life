"use client"

import { useRef, useState, type ActionDispatch } from "react"
import { MagneticCursor } from "@/features/cursor"
import { track } from "@/shared/analytics"
import type { Story } from "@/shared/content"
import { PhraseLine } from "./phrase-line"
import { DIFFERENT_PHRASE, LIFE_PHRASE, type PhraseKind } from "./phrases"
import { StoryView } from "./story-view"
import { skipOffered, type OnboardingEvent, type OnboardingPhase, type OnboardingState } from "./onboarding-machine"

interface OnboardingProps {
  story: Story
  state: OnboardingState
  dispatch: ActionDispatch<[OnboardingEvent]>
}

const LINES: readonly { kind: PhraseKind; text: string }[] = [
  { kind: "life", text: LIFE_PHRASE },
  { kind: "different", text: DIFFERENT_PHRASE },
]

/** Which of the lines is on stage for a phase (-1 while none is). */
function activeLine(phase: OnboardingPhase): number {
  switch (phase) {
    case "life":
      return 0
    case "different":
    case "cta":
      return 1
    default:
      return -1
  }
}

/** The intro: two phrases, the CTA that opens the story, and the story. "Saltar" is there throughout. */
export function Onboarding({ story, state, dispatch }: OnboardingProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [ctaRect, setCtaRect] = useState<DOMRect | null>(null)
  const { phase } = state
  const CTA_LABEL = story.meta.title
  const active = activeLine(phase)
  const ctaOn = phase === "cta"
  const leaving = phase === "done"

  return (
    <div ref={rootRef} className="ob ui" data-blocks-shortcuts data-phase={phase} data-leaving={leaving ? "true" : "false"}>
      <div className="ob-stage">
        <div className="ob-lines" aria-live="polite">
          {LINES.map(({ kind, text }, i) => (
            <PhraseLine key={kind} kind={kind} text={text} active={i === active} />
          ))}
        </div>
        <div className="relative flex w-full justify-center">
          <button
            type="button"
            className="ob-cta t-label press"
            data-on={ctaOn}
            data-magnetic={ctaOn ? "light" : undefined}
            data-cursor-label={CTA_LABEL}
            tabIndex={ctaOn ? 0 : -1}
            aria-hidden={!ctaOn}
            onClick={(e) => {
              setCtaRect(e.currentTarget.getBoundingClientRect())
              dispatch({ type: "cta" })
            }}
          >
            {CTA_LABEL}
          </button>
        </div>
      </div>

      {phase === "story" && (
        <StoryView
          story={story}
          from={ctaRect}
          onContinue={() => {
            track("onboarding_completed")
            dispatch({ type: "continue" })
          }}
        />
      )}

      {skipOffered(state) && (
        <button
          type="button"
          className="ob-skip t-label press"
          data-magnetic="light"
          data-cursor-label="Saltar"
          onClick={() => {
            track("onboarding_skipped")
            dispatch({ type: "skip" })
          }}
        >
          Saltar
        </button>
      )}
      <MagneticCursor stageRef={rootRef} />
    </div>
  )
}
