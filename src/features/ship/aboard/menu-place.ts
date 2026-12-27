import { useLayoutEffect, useRef, type RefObject } from "react"
import type { Point } from "../flight/flight"
import { createBoxReader, obstaclesIn } from "./boxes"
import { berthsFor, calmSpot, isClear, KEPT, type Berth } from "./calm-spot"
import type { ShipSky, ShipView } from "./pilot"

const LOOK_MS = 600

interface MenuPlaceOptions {
  /** There is no ship to ride on: it is on its way, or it is not coming. */
  on: boolean
  stage: HTMLElement | null
  mover: RefObject<HTMLElement | null>
  view: ShipView
  sky: ShipSky
  /** The middle of the ring, while it is open. */
  ring: Point | null
}

/**
 * Where the written menu is while there is no ship: the place the ship itself would take, so when it comes it only has to
 * take it over. Like the ship, it moves away from what arrives under it, and hides where there is no room.
 */
export function useMenuPlace({ on, stage, mover, view, sky, ring }: MenuPlaceOptions): RefObject<Point | null> {
  const place = useRef<Point | null>(null)
  const { id, covered } = view
  const now = useRef({ view, sky })
  useLayoutEffect(() => {
    now.current = { view, sky }
  })

  useLayoutEffect(() => {
    const el = mover.current
    if (!on || !stage || !el || covered) return
    const put = (at: Point) => {
      place.current = at
      el.style.setProperty("transform", `translate3d(${Math.round(at.x)}px, ${Math.round(at.y)}px, 0)`)
    }
    if (ring) return put(ring)
    const read = createBoxReader(stage)
    let berth: Berth | null = null
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      timer = setTimeout(look, LOOK_MS)
      if (document.hidden) return
      const space = { width: stage.clientWidth || window.innerWidth, height: stage.clientHeight || window.innerHeight }
      const boxes = obstaclesIn(now.current.view, now.current.sky, read, space)
      const berths = berthsFor(space)
      if (place.current && isClear(place.current, boxes, berth ?? berths[0], space, KEPT)) return
      const found = berths.map((b) => ({ b, at: calmSpot(space, boxes, b, { x: space.width / 2, y: space.height }) })).find(({ at }) => at)
      berth = found?.b ?? null
      // With no room it is only there for the keyboard, in the corner.
      el.toggleAttribute("data-away", !found)
      el.toggleAttribute("data-covered", !found)
      put(found?.at ?? { x: space.width - berths[0].radius - berths[0].edge, y: space.height - berths[0].radius - berths[0].edge })
    }
    look()
    return () => clearTimeout(timer)
  }, [on, stage, mover, id, covered, ring])

  return place
}
