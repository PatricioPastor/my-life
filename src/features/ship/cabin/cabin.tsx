"use client"

import Link from "next/link"
import { Dialog } from "radix-ui"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react"
import type { Bay } from "../create-ship"
import { AURA_IDS, AURAS, DEFAULT_AURA, type AuraId } from "../looks/auras"
import { DEFAULT_PAINT, PAINT_IDS, PAINTS, type PaintId } from "../looks/paints"
import { DEFAULT_TRAIL, TRAIL_IDS, TRAILS, type TrailId } from "../looks/trails"
import {
  chooseAura, choosePaint, chooseShip, chooseTrail, chosenAura, chosenPaint, chosenShip, chosenTrail, subscribeAura, subscribePaint, subscribeShip, subscribeTrail,
} from "../remembered"
import { DEFAULT_SHIP, SHIP_IDS, SHIPS, type ShipId } from "../ships/catalog"
import { bayIn } from "./bay"
import { Choices } from "./choices"
import { AuraMark, PaintMark, TrailMark } from "./marks"
import { GROUPS, groupOf, Tabs, useTabs, type Group } from "./tabs"

/** One thing to do from the ship. */
export interface ShipAction {
  id: string
  label: string
  /** A page to go to, instead of something to do here. */
  href?: string
  /** It answers right there, so the cabin stays open. */
  stays?: boolean
}

interface CabinProps {
  /** Who is here; null while the session is unknown. */
  who: string | null
  /** Something about the session that went wrong, in its place: it matters more than the name. */
  alert: string | null
  /** The session's action, right beside who is here. */
  session: ShipAction | null
  /** Everything else that is not flying. */
  rest: readonly ShipAction[]
  /** The rocks the visitor has broken, and the most in a row. Not said until there is one. */
  score?: { total: number; best: number }
  /** What there is where the ship should be, while it is not. */
  bay: { says: string; wrong: boolean } | null
  onPilot: () => void
  onPress: (action: ShipAction) => void
  /** Another look: already remembered, and a gesture, so sound may start here. */
  onShip: (id: ShipId) => void
  onPaint: (id: PaintId) => void
  onAura: (id: AuraId) => void
  onTrail: (id: TrailId) => void
  /** Where the ship is shown, in px of the element the cabin is in: told as it opens and whenever that moves. */
  onBay: (bay: Bay) => void
}

const SWIPE_PX = 36
const LINE_ID = "ship-line"
const LABELS = Object.fromEntries(GROUPS.map(({ of, label }) => [of, label])) as Record<Group, string>
const scoreOf = ({ total, best }: { total: number; best: number }) => `${total} ${total === 1 ? "roca" : "rocas"}, mejor racha ${best}`

/**
 * The ship's cabin: the ship itself, close and turning, and round it everything it can be. A dialog, with one thing to do
 * first (fly it), four groups to choose from that change it right there, and the quiet rest at its foot. Where they do not
 * fit in sight, one line says which of them is there.
 */
export function Cabin({ who, alert, session, rest, score, bay, onPilot, onPress, onShip, onPaint, onAura, onTrail, onBay }: CabinProps) {
  const ship = useSyncExternalStore(subscribeShip, chosenShip, () => DEFAULT_SHIP)
  const paint = useSyncExternalStore(subscribePaint, chosenPaint, () => DEFAULT_PAINT)
  const aura = useSyncExternalStore(subscribeAura, chosenAura, () => DEFAULT_AURA)
  const trail = useSyncExternalStore(subscribeTrail, chosenTrail, () => DEFAULT_TRAIL)
  const tabs = useTabs()
  const [group, setGroup] = useState<Group>("models")
  const content = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const fly = useRef<HTMLButtonElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  const tell = useRef(onBay)
  useLayoutEffect(() => {
    tell.current = onBay
  })
  useLayoutEffect(() => {
    const [el, all] = [room.current, content.current]
    if (!el || !all) return
    const look = () => {
      const [r, from] = [el.getBoundingClientRect(), (all.offsetParent ?? all).getBoundingClientRect()]
      tell.current(bayIn({ left: r.left - from.left, right: r.right - from.left, top: r.top - from.top, bottom: r.bottom - from.top }))
    }
    look()
    const resized = typeof ResizeObserver === "function" ? new ResizeObserver(look) : null
    resized?.observe(el)
    window.addEventListener("resize", look)
    all.addEventListener("scroll", look, { passive: true })
    return () => {
      resized?.disconnect()
      window.removeEventListener("resize", look)
      all.removeEventListener("scroll", look)
    }
  }, [])

  // The shapes come with the ship's own code, never with the page. Without them the names are enough.
  useEffect(() => {
    let gone = false
    void import("./minis").then(({ drawMinis }) => !gone && content.current && drawMinis(content.current, paint)).catch(() => {})
    return () => {
      gone = true
    }
  }, [paint])

  const change = {
    ship(id: ShipId) {
      if (id === chosenShip()) return
      chooseShip(id)
      onShip(id)
    },
    paint(id: PaintId) {
      if (id === chosenPaint()) return
      choosePaint(id)
      onPaint(id)
    },
    aura(id: AuraId) {
      if (id === chosenAura()) return
      chooseAura(id)
      onAura(id)
    },
    trail(id: TrailId) {
      if (id === chosenTrail()) return
      chooseTrail(id)
      onTrail(id)
    },
  }
  const place = (of: Group) => ({ of, id: groupOf(of), label: LABELS[of], away: tabs && of !== group })
  // A swipe over the ship brings the next one.
  const onSwipe = (e: PointerEvent) => {
    const from = swipe.current
    swipe.current = null
    if (!from) return
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y]
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return
    const next = SHIP_IDS.indexOf(ship) + (dx < 0 ? 1 : -1)
    change.ship(SHIP_IDS[(next + SHIP_IDS.length) % SHIP_IDS.length])
  }

  return (
    <Dialog.Content
      ref={content}
      data-ship-cabin
      aria-modal="true"
      aria-describedby={undefined}
      className="cabin"
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        fly.current?.focus({ preventScroll: true })
      }}
      // Whoever closes it says where the keyboard goes.
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      <Dialog.Title className="sr-only">Nave</Dialog.Title>
      <div className="cabin-name">
        {/* Its name is said by the group; here it is the title of what is seen. */}
        <p aria-hidden="true" key={ship}>{SHIPS[ship].name}</p>
        <p id={LINE_ID}>{SHIPS[ship].line}</p>
      </div>
      <div
        ref={room}
        className="cabin-bay"
        onPointerDown={(e) => (swipe.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null)}
        onPointerUp={onSwipe}
        onPointerCancel={() => (swipe.current = null)}
      >
        {bay && <p role={bay.wrong ? "alert" : "status"}>{bay.says}</p>}
      </div>
      {tabs && <Tabs open={group} onOpen={setGroup} />}
      <Choices
        {...place("models")} ids={SHIP_IDS} chosen={ship} nameOf={(id) => SHIPS[id].name}
        markOf={(id) => <canvas data-mini={id} />} describedBy={LINE_ID} onChoose={change.ship}
      />
      <Choices {...place("paints")} ids={PAINT_IDS} chosen={paint} nameOf={(id) => PAINTS[id].name} markOf={(id) => <PaintMark id={id} />} onChoose={change.paint} />
      <Choices {...place("auras")} ids={AURA_IDS} chosen={aura} nameOf={(id) => AURAS[id].name} markOf={(id) => <AuraMark id={id} />} onChoose={change.aura} />
      <Choices
        {...place("trails")} ids={TRAIL_IDS} chosen={trail} nameOf={(id) => TRAILS[id].name} markOf={(id) => <TrailMark id={id} paint={paint} />} onChoose={change.trail}
      />
      <button ref={fly} type="button" data-magnetic="light" className="cabin-fly press" onClick={onPilot}>
        Pilotar
      </button>
      {score && score.total > 0 && <p className="cabin-score">{scoreOf(score)}</p>}
      <div role="group" aria-label="Sesión y opciones" className="cabin-quiet">
        <div className="cabin-session">
          <p id="ship-who">{alert ? <span role="alert">{alert}</span> : who}</p>
          {/* Signing out turns into signing in: the same button, so it keeps the keyboard. */}
          {session && (
            <button type="button" aria-describedby="ship-who" data-magnetic="light" className="cabin-item press" onClick={() => onPress(session)}>
              {session.label}
            </button>
          )}
        </div>
        <div className="cabin-options">
          {rest.map((action) =>
            action.href ? (
              <Link key={action.id} href={action.href} prefetch={false} data-magnetic="light" className="cabin-item press">
                {action.label}
              </Link>
            ) : (
              <button key={action.id} type="button" data-magnetic="light" className="cabin-item press" onClick={() => onPress(action)}>
                {action.label}
              </button>
            ),
          )}
        </div>
      </div>
      <Dialog.Close data-magnetic="light" className="cabin-item cabin-close press">
        Cerrar
      </Dialog.Close>
    </Dialog.Content>
  )
}
