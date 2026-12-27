"use client"

import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "@/shared/lib/utils"
import { chooseShip, chosenShip, subscribeShip } from "../remembered"
import { DEFAULT_SHIP, SHIP_IDS, SHIPS, type ShipId } from "../ships/catalog"
import { showShips } from "./turntable"

/** A finger that travels this far across, and more across than down, asks for the next ship. */
const SWIPE_PX = 36
/** The arrow keys, and the ends of the group. */
const STEPS: Record<string, (i: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowDown: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  ArrowUp: (i) => i - 1,
  Home: () => 0,
  End: () => SHIP_IDS.length - 1,
}

export interface HangarProps {
  /** After the visitor chose another ship (already remembered): a gesture, so sound may start here. */
  onChoose?: (id: ShipId) => void
  /** Takes the focus to the chosen ship as it appears, so the arrows choose at once. It loads after the dialog opened. */
  takeFocus?: boolean
  className?: string
}

/** The ships to choose from: all of them in sight, the chosen one turning slowly, its name and character under them. */
export function Hangar({ onChoose, takeFocus = false, className }: HangarProps) {
  const chosen = useSyncExternalStore(subscribeShip, chosenShip, () => DEFAULT_SHIP)
  const group = useRef<HTMLDivElement>(null)
  const press = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)

  useEffect(() => {
    if (!group.current) return
    return showShips(group.current)
  }, [])

  useEffect(() => {
    if (takeFocus) group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
  }, [takeFocus])

  const choose = (index: number, focus = false) => {
    const id = SHIP_IDS[(index + SHIP_IDS.length) % SHIP_IDS.length]
    if (focus) group.current?.querySelector<HTMLElement>(`[data-ship="${id}"]`)?.focus()
    if (id === chosenShip()) return
    chooseShip(id)
    onChoose?.(id)
  }
  const current = () => SHIP_IDS.indexOf(chosenShip())

  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEPS[e.key]
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    // The sky and the ship listen for the arrows too.
    e.nativeEvent.stopImmediatePropagation()
    choose(step(current()), true)
  }
  const onPointerDown = (e: PointerEvent) => {
    swiped.current = false
    press.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null
  }
  const onPointerUp = (e: PointerEvent) => {
    const from = press.current
    press.current = null
    if (!from) return
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y]
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) {
      swiped.current = Math.hypot(dx, dy) >= SWIPE_PX
      return
    }
    swiped.current = true
    choose(current() + (dx < 0 ? 1 : -1))
  }

  return (
    <div className={cn("ship-hangar", className)}>
      <div
        ref={group}
        role="radiogroup"
        aria-label="Elegir nave"
        className="ship-hangar-row"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
      >
        {SHIP_IDS.map((id, i) => (
          <button
            key={id}
            type="button"
            role="radio"
            data-ship={id}
            aria-checked={id === chosen}
            aria-label={SHIPS[id].name}
            aria-describedby={id === chosen ? "ship-line" : undefined}
            tabIndex={id === chosen ? 0 : -1}
            className="ship-berth"
            onClick={() => {
              if (!swiped.current) choose(i)
              swiped.current = false
            }}
          >
            <canvas aria-hidden="true" />
            <span aria-hidden="true" className="t-label">{SHIPS[id].name}</span>
          </button>
        ))}
      </div>
      <p id="ship-line" className="ship-line">{SHIPS[chosen].line}</p>
    </div>
  )
}
