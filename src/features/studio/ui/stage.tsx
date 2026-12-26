"use client"

import { createContext, use, useCallback, useRef, useState, type ReactNode } from "react"
import { MagneticCursor } from "@/features/cursor"
import "./studio.css"

/** Where the dialogs mount: inside the stage, so the reticle stays above them. */
const StageContext = createContext<HTMLElement | null>(null)
export const useStage = () => use(StageContext)

/** The ground of every page of the studio: the site's void, ink and cursor. */
export function Stage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement | null>(null)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const hold = useCallback((element: HTMLElement | null) => {
    ref.current = element
    setStage(element)
  }, [])
  return (
    <main ref={hold} className="studio ui">
      <StageContext value={stage}>{children}</StageContext>
      <MagneticCursor stageRef={ref} />
    </main>
  )
}
