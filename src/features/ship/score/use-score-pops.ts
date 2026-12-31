import { useCallback, useEffect, useRef, useState } from "react"
import type { RockEvent } from "@/features/rocks"
import { milestone } from "./score"
import { POP_MS, type Pop } from "./score-hud"
import { countRock } from "./score-store"

/** At once: two halves of a rock open one right after the other. */
const MOST = 4

/** Counts the rocks as they open, and says what has to be seen and heard of each. */
export function useScorePops() {
  const [pops, setPops] = useState<readonly Pop[]>([])
  const [says, setSays] = useState("")
  const ids = useRef(0)
  useEffect(() => {
    if (pops.length === 0) return
    const id = setTimeout(() => setPops((now) => now.slice(1)), POP_MS)
    return () => clearTimeout(id)
  }, [pops])

  /** A rock that splits is not open yet: each of its halves counts when it opens. */
  const onRock = useCallback(({ type, x, y, radius }: RockEvent) => {
    if (type !== "open") return
    const { score, record } = countRock()
    setSays(milestone(score, record))
    if (score.streak < 2) return
    const pop: Pop = { id: ids.current++, x, y, radius, streak: score.streak, record }
    setPops((now) => [...now.slice(1 - MOST), pop])
  }, [])
  return { pops, says, onRock }
}
