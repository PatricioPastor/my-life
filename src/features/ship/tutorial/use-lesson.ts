import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { markSeen, seen } from "@/shared/lib/seen"
import type { ShipFrame } from "../create-ship"
import type { Helm } from "../flight/flight"
import { createDeeds } from "./deeds"
import { FIRST_LESSON, next, pass, type Lesson, type Step } from "./lesson"

/** Kept once the tutorial has ended or was skipped: another key when it has something new to teach. */
export const TUTORIAL_KEY = "ship-tutorial"
/** After a pause the flight is watched from there on. */
const LONGEST_S = 0.1

/** The tutorial of this device: when it comes, what has been done of it, and when it is over. */
export function useLesson(shown: boolean) {
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [deeds] = useState(createDeeds)
  const live = useRef<Lesson | null>(null)
  const seenAt = useRef(0)
  useLayoutEffect(() => {
    live.current = shown ? lesson : null
  })
  const ended = lesson?.at === "end"
  useEffect(() => {
    if (ended) markSeen(TUTORIAL_KEY)
  }, [ended])

  const did = useCallback((step: Step) => setLesson((now) => now && pass(now, step)), [])
  /** A frame of the flight. */
  const flew = useCallback(
    (ship: Readonly<ShipFrame>, helm: Helm | null) => {
      const [now, asked] = [performance.now(), live.current]
      const dt = Math.min((now - seenAt.current) / 1000, LONGEST_S)
      seenAt.current = now
      if (asked && asked.at !== "end" && !asked.well && deeds.saw(asked.at, ship, helm, dt)) did(asked.at)
    },
    [deeds, did],
  )
  return {
    lesson,
    did,
    flew,
    /** The ship is flown: it comes if it never has, goes on where it was, or begins again if they ask. Whether it does. */
    begin: (again: boolean): boolean => {
      if (!again && (lesson || seen(TUTORIAL_KEY))) return lesson !== null
      setLesson(FIRST_LESSON)
      return true
    },
    goOn: () => setLesson((now) => now && next(now)),
    end: () => {
      markSeen(TUTORIAL_KEY)
      setLesson(null)
    },
  }
}
