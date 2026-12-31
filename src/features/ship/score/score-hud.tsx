import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"
import type { Box } from "../aboard/calm-spot"
import { windowOf } from "./score"
import { score, serverScore, subscribeScore } from "./score-store"

/** A rock that has just opened with a streak behind it: where, and how long the streak is. */
export interface Pop {
  id: number
  x: number
  y: number
  radius: number
  streak: number
  /** It is the first time that it goes past the best one. */
  record: boolean
}
/** How long one is up, a little more than its animation (globals.css, `.score-pop`). */
export const POP_MS = 1100

const LOOK_MS = 250
/** The streaks at which its light changes, and the one from which it grows no more. */
const HEATS = [4, 7, 10] as const
const MOST = 10
const SPARKS = ["+", "*", "x", "."] as const
/** What the word needs to each side of its middle and over it, alone and with a new best under it, and how far from the rock it is (px). */
const ASIDE = 56
const ASIDE_RECORD = 92
const AWAY = 18
const HALF_LINE = 24

interface ScoreHudProps {
  /** The ship is flown over the sky, with nothing else going on. */
  shown: boolean
  pops: readonly Pop[]
  /** What is worth reading out. */
  says: string
  /** Which of these places has nothing under it; -1 is none. */
  clearOf: (places: readonly Box[]) => number
}

/** The rocks this device has opened, the streak while there is one, and what each rock says as it opens. For the eyes only. */
export function ScoreHud({ shown, pops, says, clearOf }: ScoreHudProps) {
  const { total, streak, last } = useSyncExternalStore(subscribeScore, score, serverScore)
  const hud = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLElement>(null)
  /** Something else is where it is. */
  const [back, setBack] = useState(false)
  /** When the last rock of a streak that was not kept opened. */
  const [over, setOver] = useState(0)
  const up = shown && total > 0

  useEffect(() => {
    if (streak < 2) return
    const id = setTimeout(() => setOver(last), Math.max(last + windowOf(streak) - Date.now(), 0))
    return () => clearTimeout(id)
  }, [streak, last])
  // The line runs out from wherever it is by now: the page may have loaded in the middle of it.
  useLayoutEffect(() => {
    const line = time.current
    if (!line) return
    line.style.animationDuration = `${windowOf(streak)}ms`
    line.style.animationDelay = `${0 - Math.max(Date.now() - last, 0)}ms`
  }, [up, streak, last])
  useEffect(() => {
    if (!up) return
    const id = setInterval(() => {
      const el = hud.current
      if (!el) return
      const { left, top, right, bottom } = el.getBoundingClientRect()
      setBack(clearOf([{ left, top, right, bottom }]) < 0)
    }, LOOK_MS)
    return () => clearInterval(id)
  }, [up, clearOf])

  return (
    <>
      {up && (
        <div ref={hud} aria-hidden="true" data-back={back ? "" : undefined} className="score">
          <span>{total === 1 ? "1 roca" : `${total} rocas`}</span>
          {streak >= 2 && (
            <span className="score-streak" data-over={over === last ? "" : undefined}>
              x{streak}
              <i key={last} ref={time} className="score-left" />
            </span>
          )}
        </div>
      )}
      {shown && pops.length > 0 && (
        <div aria-hidden="true" className="score-pops">
          {pops.map((pop) => (
            <Burst key={pop.id} {...pop} clearOf={clearOf} />
          ))}
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {says}
      </p>
    </>
  )
}

function Burst({ x, y, radius, streak, record, clearOf }: Pop & Pick<ScoreHudProps, "clearOf">) {
  const at = useRef<HTMLDivElement>(null)
  // Over the rock, or under it if a name or the ship is there; on it, where no name ever is, if they are both taken.
  useLayoutEffect(() => {
    const el = at.current
    if (!el) return
    const aside = record ? ASIDE_RECORD : ASIDE
    const middle = Math.min(Math.max(x, aside), (el.parentElement?.clientWidth || window.innerWidth) - aside)
    const tops = [y - radius - AWAY, y + radius + AWAY]
    const free = clearOf(tops.map((top) => ({ left: middle - aside, right: middle + aside, top: top - HALF_LINE, bottom: top + HALF_LINE })))
    el.style.left = `${middle}px`
    el.style.top = `${Math.max(tops[free] ?? y, ASIDE)}px`
  }, [x, y, radius, record, clearOf])
  const strong = Math.min(streak, MOST)
  const sparks = 3 + strong
  return (
    <div
      ref={at}
      className="score-pop"
      data-heat={HEATS.filter((from) => streak >= from).length}
      style={{ fontSize: 14 + 3 * strong }}
    >
      <b>x{streak}</b>
      {record && <span>Nueva mejor racha</span>}
      {Array.from({ length: sparks }, (_, i) => (
        <i key={i} style={{ "--turn": `${(i / sparks).toFixed(3)}turn` } as CSSProperties}>
          {SPARKS[i % SPARKS.length]}
        </i>
      ))}
    </div>
  )
}
