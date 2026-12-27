"use client"

import { useEffect, useState } from "react"

/** Kept once the hint has been seen, or was never needed. */
export const EXPLORED_KEY = "sky-explored"
const COMES_AFTER_MS = 1400
const STAYS_MS = 6500
/** The fade of `.explore-hint` in globals.css. */
const LEAVES_MS = 240

const known = () => {
  try {
    return localStorage.getItem(EXPLORED_KEY) !== null
  } catch {
    return false
  }
}
const remember = () => {
  try {
    localStorage.setItem(EXPLORED_KEY, "1")
  } catch {
    // Storage blocked: it may show again another day.
  }
}

interface ExploreHintProps {
  /** The visitor has moved the sky. */
  explored: boolean
  onShown?: (shown: boolean) => void
}

/** The only word about the sky being larger than the screen: once in a browser's life, for a few seconds. */
export function ExploreHint({ explored, onShown }: ExploreHintProps) {
  const [phase, setPhase] = useState<"waiting" | "shown" | "leaving" | "gone">("waiting")
  if (explored && phase === "waiting") setPhase("gone")
  if (explored && phase === "shown") setPhase("leaving")

  useEffect(() => {
    if (explored) remember()
  }, [explored])

  useEffect(() => {
    if (phase === "waiting") {
      const id = setTimeout(() => setPhase(known() ? "gone" : "shown"), COMES_AFTER_MS)
      return () => clearTimeout(id)
    }
    if (phase === "shown") {
      remember()
      const id = setTimeout(() => setPhase("leaving"), STAYS_MS)
      return () => clearTimeout(id)
    }
    if (phase === "leaving") {
      const id = setTimeout(() => setPhase("gone"), LEAVES_MS)
      return () => clearTimeout(id)
    }
  }, [phase])

  const up = phase === "shown" || phase === "leaving"
  useEffect(() => {
    if (!up) return
    onShown?.(true)
    return () => onShown?.(false)
  }, [up, onShown])

  if (!up) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(max(1.75rem,calc(env(safe-area-inset-bottom)+0.5rem))+3.75rem)] flex justify-center md:bottom-[calc(max(1.75rem,calc(env(safe-area-inset-bottom)+0.5rem))+1.125rem)]">
      <p
        data-leaving={phase === "leaving" || undefined}
        className="explore-hint m-0 text-xs leading-none tracking-[0.08em] text-ink-muted [text-shadow:0_1px_10px_rgba(0,0,0,0.9)]"
      >
        Arrastra para explorar
      </p>
    </div>
  )
}

/** The box the hint takes, on any screen: a little taller than its line, which sits lower from 768 px wide on. */
export const hintBox = (width: number, height: number) => ({
  left: width / 2 - 125,
  right: width / 2 + 125,
  top: height - 116,
  bottom: height - 36,
})
