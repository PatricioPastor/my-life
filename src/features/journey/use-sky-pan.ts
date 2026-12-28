import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { attachPan, createSkyPan, type HalftoneSkyHandle, type SkyPan } from "@/features/sky"

interface SkyPanOptions {
  /** Whether this sky can be moved at all, for as long as it lives. */
  explorable: boolean
  /** Whether it can be moved right now: on the sky, with nothing over it. */
  open: boolean
  reduced: boolean
  stageRef: RefObject<HTMLElement | null>
  /** The layer that zooms; while it does, the sky holds still. */
  zoomRef: RefObject<HTMLElement | null>
  sky: RefObject<HalftoneSkyHandle | null>
  /** The reticle is on something. */
  caught: RefObject<boolean>
  onExplore: () => void
}

/** The journey's pan of the sky: its size, when it is on, and its input. The sky and what hangs in it read the offset. */
export function useSkyPan({ explorable, open, reduced, stageRef, zoomRef, sky, caught, onExplore }: SkyPanOptions): SkyPan {
  const [pan] = useState(createSkyPan)
  // How many zooms are under way: one that turns back starts a new one before or after the old one ends.
  const zooms = useRef(0)
  const openRef = useRef(open)
  const onExploreRef = useRef(onExplore)
  useEffect(() => {
    onExploreRef.current = onExplore
  })

  useLayoutEffect(() => {
    openRef.current = open
    pan.setEnabled(explorable && open && zooms.current === 0)
  }, [pan, explorable, open])

  useEffect(() => pan.setReduced(reduced), [pan, reduced])

  useEffect(() => {
    const stage = stageRef.current
    const zoom = zoomRef.current
    if (!explorable || !stage || !zoom) return
    const measure = () => {
      const width = stage.clientWidth || window.innerWidth
      const height = stage.clientHeight || window.innerHeight
      const size = pan.size()
      if (width !== size.width || height !== size.height) pan.resize({ width, height })
    }
    measure()
    const resized = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
    resized?.observe(stage)

    const count = (by: 1 | -1) => (e: TransitionEvent) => {
      if (e.target !== zoom || e.propertyName !== "transform") return
      zooms.current = Math.max(zooms.current + by, 0)
      pan.setEnabled(openRef.current && zooms.current === 0)
    }
    const [starts, ends] = [count(1), count(-1)]
    zoom.addEventListener("transitionrun", starts)
    zoom.addEventListener("transitionend", ends)
    zoom.addEventListener("transitioncancel", ends)

    const unsubscribe = pan.subscribe(() => sky.current?.moved())
    const detach = attachPan({ stage, sky: zoom, pan, onExplore: () => onExploreRef.current(), caught: () => caught.current })
    return () => {
      detach()
      unsubscribe()
      resized?.disconnect()
      zoom.removeEventListener("transitionrun", starts)
      zoom.removeEventListener("transitionend", ends)
      zoom.removeEventListener("transitioncancel", ends)
      zooms.current = 0
    }
  }, [pan, explorable, stageRef, zoomRef, sky, caught])

  return pan
}
