"use client"

import Link from "next/link"
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import type { Point } from "../flight/flight"
import { ACTION_LINE, NAME_LINE, type RingRows, type RingSize } from "./ring-layout"

/** One thing to do from the ship. */
export interface ShipAction {
  id: string
  label: string
  /** A page to go to, instead of something to do here. */
  href?: string
  /** It answers right there, so the ring stays open. */
  stays?: boolean
}

interface RingProps {
  /** Where the ship is, or is going to be. */
  at: Point
  size: RingSize
  rows: RingRows<ShipAction>
  /** Who is here; null while the session is unknown. */
  who: string | null
  /** Something that went wrong, in the same line: it matters more than the name. */
  alert: string | null
  /** Something under way, in that line too. */
  status: string | null
  onPress: (action: ShipAction) => void
  /** Closes it; with `focus`, the ship's button gets the keyboard back. */
  onClose: (focus: boolean) => void
}

const STEPS: Record<string, (i: number, count: number) => number> = {
  ArrowDown: (i) => i + 1,
  ArrowRight: (i) => i + 1,
  ArrowUp: (i) => i - 1,
  ArrowLeft: (i) => i - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
}

/**
 * What can be done from the ship, around it: who is here over it, what to do first right under it in the signal colour,
 * and the rest in even pairs on both sides. A menu: the arrows move through it, Escape and a press outside close it.
 */
export function Ring({ at, size, rows, who, alert, status, onPress, onClose }: RingProps) {
  const menu = useRef<HTMLDivElement>(null)
  /** Which one has the keyboard, counting from the first. */
  const focused = useRef(0)
  const itemsOf = () => [...menu.current!.querySelectorAll<HTMLElement>("[role=menuitem]")]

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true })
  }, [])
  // An action may change into another (signing out, into signing in): the one that takes its place takes the keyboard.
  useLayoutEffect(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    const items = itemsOf()
    items[Math.min(focused.current, items.length - 1)]?.focus({ preventScroll: true })
  })

  useEffect(() => {
    const onOutside = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-ship-ui]")) onClose(false)
    }
    window.addEventListener("pointerdown", onOutside, { capture: true })
    return () => window.removeEventListener("pointerdown", onOutside, { capture: true })
  }, [onClose])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault()
      e.stopPropagation()
      onClose(true)
      return
    }
    const step = STEPS[e.key]
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    e.stopPropagation()
    const items = itemsOf()
    const next = step(items.indexOf(document.activeElement as HTMLElement), items.length)
    items[(next + items.length) % items.length]?.focus({ preventScroll: true })
  }

  const item = (action: ShipAction, side: string, style?: CSSProperties) => (
    <Item key={action.id} action={action} side={side} style={style} onPress={() => onPress(action)} />
  )
  const top = NAME_LINE + (size.ship.height - rows.rows.length * ACTION_LINE) / 2
  const line = (from: number): CSSProperties => ({ top: from, height: ACTION_LINE })

  return (
    <div
      className="ship-ring"
      style={{ left: at.x - size.width / 2, top: at.y - size.centre, width: size.width, height: size.height, "--ship-room": `${size.ship.width}px` } as CSSProperties}
    >
      <p id="ship-who" className="ship-ring-who" style={{ height: NAME_LINE }}>
        {alert ? <span role="alert">{alert}</span> : status ? <span role="status">{status}</span> : who}
      </p>
      <div ref={menu} role="menu" aria-label="Nave" aria-describedby="ship-who" onKeyDown={onKeyDown} onFocus={(e) => (focused.current = itemsOf().indexOf(e.target))}>
        {item(rows.main, "main", line(NAME_LINE + size.ship.height))}
        {rows.rows.map(([left, right], i) => [item(left, "left", line(top + i * ACTION_LINE)), item(right, "right", line(top + i * ACTION_LINE))])}
        {rows.foot && item(rows.foot, "foot", line(NAME_LINE + size.ship.height + ACTION_LINE))}
      </div>
    </div>
  )
}

interface ItemProps {
  action: ShipAction
  side: string
  style?: CSSProperties
  onPress: () => void
}

function Item({ action: { label, href }, side, style, onPress }: ItemProps): ReactNode {
  const common = { role: "menuitem", tabIndex: -1, "data-side": side, "data-magnetic": "light", className: "ship-ring-item press", style }
  if (href) {
    return (
      <Link href={href} prefetch={false} {...common}>
        {label}
      </Link>
    )
  }
  return (
    <button type="button" onClick={onPress} {...common}>
      {label}
    </button>
  )
}
