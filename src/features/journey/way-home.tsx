"use client"

import { useEffect, useState, type MouseEvent } from "react"
import { BAR_BOTTOM, BAR_CONTROL } from "@/shared/lib/top-bar"

/** A sky without stars is a place too: the way back waits a moment before it is offered. */
export const WAY_HOME_AFTER_MS = 1100
/** The fade of `.way-home` in globals.css. */
const LEAVES_MS = 240

interface WayHomeProps {
  /** No star is in the view. */
  lost: boolean
  /** Back to where the visit began. `byKeyboard`: the button had the focus, and it is about to go. */
  onHome: (byKeyboard: boolean) => void
}

/** The one quiet word of an empty sky. It goes as soon as a star is in sight again. */
export function WayHome({ lost, onHome }: WayHomeProps) {
  const [phase, setPhase] = useState<"gone" | "shown" | "leaving">("gone")
  if (lost && phase === "leaving") setPhase("shown")
  if (!lost && phase === "shown") setPhase("leaving")

  useEffect(() => {
    if (phase === "gone" && lost) {
      const id = setTimeout(() => setPhase("shown"), WAY_HOME_AFTER_MS)
      return () => clearTimeout(id)
    }
    if (phase === "leaving") {
      const id = setTimeout(() => setPhase("gone"), LEAVES_MS)
      return () => clearTimeout(id)
    }
  }, [phase, lost])

  if (phase === "gone") return null
  return (
    <div data-leaving={phase === "leaving" || undefined} className={`way-home pointer-events-none absolute inset-x-0 flex justify-center ${BAR_BOTTOM}`}>
      <button
        type="button"
        data-magnetic="light"
        className={`${BAR_CONTROL} pointer-events-auto`}
        onClick={(e: MouseEvent) => onHome(e.detail === 0)}
      >
        <span className="name-ground">Volver al inicio</span>
      </button>
    </div>
  )
}
