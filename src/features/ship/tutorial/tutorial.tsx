import { useEffect, useRef, useState } from "react"
import type { Box } from "../aboard/calm-spot"
import type { Point } from "../flight/flight"
import { edgeMark } from "./edge-mark"
import type { HandsNow } from "./hands"
import { KeyCaps } from "./key-caps"
import type { Lesson } from "./lesson"
import { asks, howFar, WELL } from "./words"

/** What was done is answered for this long. */
const WELL_MS = 950
/** A step nobody passes offers to be left. */
const LATE_MS = 20_000
const ENDS_MS = 8500
const LOOK_MS = 250

interface TutorialProps {
  lesson: Lesson
  /** The ship is flown over the sky and nothing else has the visitor's attention. Otherwise it waits, where it was. */
  shown: boolean
  hands: HandsNow
  /** Which of these places has nothing under it; -1 is none. */
  clearOf: (places: readonly Box[]) => number
  nearestRock: () => (Point & { radius: number }) | null
  /** Where the ship is. */
  ship: () => Readonly<Point> | null
  /** This step is over: on to the next one. */
  onNext: () => void
  /** The visitor leaves it, or has seen its end. */
  onDone: () => void
}

/**
 * How the ship is flown, one thing at a time, each passed by doing it. A small note at one end of the screen: every press
 * goes through it but those of its own buttons, and it goes to the other end when something is under it.
 */
export function Tutorial({ lesson, shown, hands, clearOf, nearestRock, ship, onNext, onDone }: TutorialProps) {
  const { at, well } = lesson
  const panel = useRef<HTMLDivElement>(null)
  const leave = useRef<HTMLButtonElement>(null)
  const [side, setSide] = useState<"bottom" | "top">("bottom")
  /** The step that has been asked for long enough. */
  const [late, setLate] = useState<Lesson["at"] | null>(null)

  const tell = useRef({ onNext, onDone })
  useEffect(() => {
    tell.current = { onNext, onDone }
  })
  useEffect(() => {
    // Done and out of sight, as when it went into a star: there is nobody to answer to.
    if (!well && !shown) return
    const [does, after] = well ? (["onNext", shown ? WELL_MS : 0] as const) : at === "end" ? (["onDone", ENDS_MS] as const) : ([null, LATE_MS] as const)
    const id = setTimeout(() => (does ? tell.current[does]() : setLate(at)), after)
    return () => clearTimeout(id)
  }, [at, well, shown])

  useEffect(() => {
    if (!shown) return
    const id = setInterval(() => {
      const el = panel.current
      if (!el) return
      const { left, right, top, bottom } = el.getBoundingClientRect()
      const height = el.parentElement?.clientHeight || window.innerHeight
      // The same distance from the other end.
      if (clearOf([{ left, right, top, bottom }, { left, right, top: height - bottom, bottom: height - top }]) === 1) {
        setSide((now) => (now === "bottom" ? "top" : "bottom"))
      }
    }, LOOK_MS)
    return () => clearInterval(id)
  }, [shown, clearOf])

  if (!shown) return null
  return (
    <>
      {at === "shoot" && !well && <RockMark nearestRock={nearestRock} ship={ship} />}
      <div ref={panel} data-lesson data-side={side} data-well={well ? "" : undefined} className="lesson">
        {at !== "end" && hands.by === "keys" && <KeyCaps step={at} held={hands.held} />}
        <p className="lesson-says">{well && at !== "end" ? WELL[at] : asks(lesson, hands.by)}</p>
        <div className="lesson-foot">
          {at !== "end" && <span>{howFar(lesson)}</span>}
          {late === at && !well && (
            <button
              type="button"
              data-magnetic="light"
              className="lesson-button press"
              onClick={(e) => {
                // It goes with this step: the keyboard stays in here.
                if (e.currentTarget === document.activeElement) leave.current?.focus({ preventScroll: true })
                onNext()
              }}
            >
              Siguiente
            </button>
          )}
          <button ref={leave} type="button" data-magnetic="light" className="lesson-button press" onClick={onDone}>
            {at === "end" ? "Listo" : "Saltar"}
          </button>
        </div>
      </div>
    </>
  )
}

/** A small arrow at the edge of the screen, toward the nearest rock, while that one is out of sight. */
function RockMark({ nearestRock, ship }: Pick<TutorialProps, "nearestRock" | "ship">) {
  const mark = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = requestAnimationFrame(function follow() {
      raf = requestAnimationFrame(follow)
      const el = mark.current
      if (!el) return
      const space = { width: el.parentElement?.clientWidth || window.innerWidth, height: el.parentElement?.clientHeight || window.innerHeight }
      const rock = nearestRock()
      const at = rock && edgeMark(rock, ship() ?? { x: space.width / 2, y: space.height / 2 }, space)
      el.toggleAttribute("data-on", at !== null)
      if (at) el.style.transform = `translate3d(${Math.round(at.x)}px, ${Math.round(at.y)}px, 0) rotate(${at.angle + 0}rad)`
    })
    return () => cancelAnimationFrame(raf)
  }, [nearestRock, ship])
  return (
    <div ref={mark} aria-hidden="true" className="lesson-mark">
      <svg width="16" height="16" viewBox="0 0 8 8" fill="currentColor">
        <path d="M1 0h2v2h2v1h2v2h-2v1h-2v2h-2z" />
      </svg>
    </div>
  )
}
