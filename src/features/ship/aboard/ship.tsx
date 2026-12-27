"use client"

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from "react"
import { track } from "@/shared/analytics"
import { markSeen, seen } from "@/shared/lib/seen"
import type { Point } from "../flight/flight"
import { followsMouse, setFollowsMouse, setSoundOn, soundOn, subscribeFollowsMouse, subscribeSoundOn } from "../remembered"
import { HangarPanel } from "./hangar-panel"
import type { LabelSide, Pilot, ShipSky, ShipView } from "./pilot"
import { useMenuPlace } from "./menu-place"
import { Ring, type ShipAction } from "./ring"
import { arrange, insetsOf, NO_INSETS, ringPlace, ringSize, type RingSize } from "./ring-layout"

/** Kept once the visitor knows the ship can be touched, and once they have flown it. */
export const MET_KEY = "ship-met"
export const FLOWN_KEY = "ship-flown"
/** The hint waits for the sky to be calm, and leaves by itself. */
const HINT_AFTER_MS = 2600
const HINT_STAYS_MS = 6000
const HINT_BOX = { width: 128, height: 18 }
const HELP_STAYS_MS = 9000

const HINT = "Toca la nave"
const HELP = {
  fine: "Flechas o WASD para volar. Espacio dispara, Enter entra, Esc la suelta.",
  coarse: "Mantén el dedo para guiarla. Un toque en el cielo dispara, y en la nave la suelta.",
}

export interface ShipHandle {
  /** Opens the ring, to show something that is said there. */
  openRing: () => void
}

interface ShipProps {
  ref?: Ref<ShipHandle>
  stage: HTMLElement | null
  view: ShipView
  sky: ShipSky
  /** Who is here; null while the session is unknown. */
  who: string | null
  alert: string | null
  /** What this page adds to the ship's own actions: one goes first, and the others last. */
  first?: ShipAction
  rest: readonly ShipAction[]
  /** One of the page's was pressed. */
  onAction: (id: string) => void
  reduced: boolean
  /** The page had to lower itself to keep its pace. */
  slow: boolean
  /** Another hint is up: one at a time. */
  quiet: boolean
  onNear: (id: string | null) => void
  onFlying: (flying: boolean) => void
}

/** After the first view, when the browser has nothing better to do. Returns the way to forget it. */
function whenIdle(then: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(then, { timeout: 2500 })
    return () => window.cancelIdleCallback(id)
  }
  const id = setTimeout(then, 300)
  return () => clearTimeout(id)
}
const isCoarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches

/**
 * The ship on the site: one real button that rides on it, the ring of actions around it, and the visitor's flight. The
 * engine comes after the first view; until then, and without it, the button is a word where the ship would be, with every
 * action in it.
 */
export function Ship({ ref, stage, view, sky, who, alert, first, rest, onAction, reduced, slow, quiet, onNear, onFlying }: ShipProps) {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const mover = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pilot = useRef<Pilot | null>(null)
  const loading = useRef<Promise<Pilot | null> | null>(null)
  const [engine, setEngine] = useState<"waiting" | "ready" | "failed">("waiting")
  const [flying, setFlying] = useState(false)
  const [near, setNear] = useState<string | null>(null)
  const [ring, setRing] = useState<{ at: Point; view: string } | null>(null)
  const [hangar, setHangar] = useState(false)
  const [hint, setHint] = useState<LabelSide | null>(null)
  const [help, setHelp] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  /** The visitor asked to fly and the engine is not here yet. The ref is what the answer looks at when it comes. */
  const [preparing, setPreparing] = useState(false)
  const asked = useRef(false)
  /** What went wrong has been said, in the ring or where the visitor was. */
  const [told, setTold] = useState(false)
  /** The last press gave the controls back: the second of a double click is still that one. */
  const freed = useRef(false)
  const sound = useSyncExternalStore(subscribeSoundOn, soundOn, () => true)
  const mouse = useSyncExternalStore(subscribeFollowsMouse, followsMouse, () => false)
  const [hasMouse] = useState(() => !isCoarse())

  // Another screen, or something over this one, closes the ring.
  if (ring && (ring.view !== view.id || view.covered)) setRing(null)
  if (hint && (ring || flying || view.covered)) setHint(null)
  if (preparing && !ring) setPreparing(false)
  if (told !== (alert !== null && (told || ring !== null))) setTold(!told)
  const telling = alert !== null && !told && !ring && !view.covered

  const live = useRef({ view, sky, reduced, slow, onNear, ring: null as RingSize | null })
  const place = useMenuPlace({ on: engine !== "ready", stage, mover, view, sky, ring: ring?.at ?? null })

  const letGo = useCallback(() => {
    pilot.current?.release()
    setFlying(false)
    setHelp(null)
  }, [])
  useEffect(() => onFlying(flying), [flying, onFlying])

  /** Brings the engine, once; after a failure, again. */
  const load = useCallback((): Promise<Pilot | null> => {
    loading.current ??= import("./launch")
      .then(({ launch }) => {
        if (!stage || !host.current || !mover.current) return null
        const now = live.current
        pilot.current = launch({
          stage, host: host.current, mover: mover.current, view: now.view, reduced: now.reduced, slow: now.slow,
          sky: {
            pan: now.sky.pan, targets: () => live.current.sky.targets(), drawn: (space) => live.current.sky.drawn(space),
            bells: () => live.current.sky.bells(), part: (from, to, seconds) => live.current.sky.part(from, to, seconds), rang: (bell) => live.current.sky.rang(bell),
          },
          followsMouse,
          onNear: (id, name) => {
            setNear(name)
            live.current.onNear(id)
          },
          onEntered: (kind) => track("ship_entered", { kind }),
          onLetGo: letGo,
          start: place.current,
        })
        if (now.ring) pilot.current.ring(now.ring)
        setEngine("ready")
        return pilot.current
      })
      .catch(() => {
        // It did not arrive, or this browser cannot draw it.
        loading.current = null
        setEngine("failed")
        return null
      })
    return loading.current
  }, [stage, letGo, place])

  const { covered } = view
  useEffect(() => {
    if (!stage || covered || loading.current) return
    return whenIdle(() => void load())
  }, [stage, covered, load])
  useEffect(
    () => () => {
      pilot.current?.dispose()
      pilot.current = null
      loading.current = null
    },
    [stage],
  )
  useEffect(() => pilot.current?.setView(view), [view])
  useEffect(() => pilot.current?.setReduced(reduced), [reduced])
  useEffect(() => pilot.current?.setSlow(slow), [slow])

  // What had the keyboard when something covered the screen has it again after.
  const kept = useRef(false)
  useLayoutEffect(() => {
    if (covered) kept.current = root.current?.contains(document.activeElement) ?? false
    else if (kept.current) {
      kept.current = false
      if (!document.activeElement || document.activeElement === document.body) button.current?.focus({ preventScroll: true })
    }
  }, [covered])

  // ---- the ring ---------------------------------------------------------------------------------------------

  const closeRing = useCallback((focus: boolean) => {
    if (focus) button.current?.focus({ preventScroll: true })
    pilot.current?.ring(null)
    setRing(null)
    setLost(false)
  }, [])
  const board = async () => {
    // From the visitor's own press: that is when a browser lets sound start.
    let ship = pilot.current
    if (!ship) {
      asked.current = true
      setLost(false)
      setPreparing(true)
      ship = await load()
      // They closed the ring or went somewhere else meanwhile: it is not what they want any more.
      if (!asked.current) return
      asked.current = false
      setPreparing(false)
      if (!ship) return setLost(true)
    }
    closeRing(true)
    if (!ship.take()) return
    setFlying(true)
    markSeen(MET_KEY)
    track("ship_boarded")
    if (!seen(FLOWN_KEY)) {
      markSeen(FLOWN_KEY)
      setHelp(isCoarse() ? HELP.coarse : HELP.fine)
    }
  }
  const actions: ShipAction[] = [
    { id: "pilot", label: "Pilotar", stays: true },
    ...(first ? [first] : []),
    { id: "hangar", label: "Cambiar nave" },
    { id: "sound", label: sound ? "Sonido: sí" : "Sonido: no", stays: true },
    ...(hasMouse ? [{ id: "mouse", label: mouse ? "Seguir el mouse: sí" : "Seguir el mouse: no", stays: true }] : []),
    ...rest,
  ]
  const onPress = ({ id, stays }: ShipAction) => {
    // The ring closes, and the keyboard is back on the ship, before the action takes it anywhere.
    if (!stays) closeRing(true)
    if (id === "pilot") void board()
    else if (id === "hangar") setHangar(true)
    else if (id === "sound") setSoundOn(!sound)
    else if (id === "mouse") setFollowsMouse(!mouse)
    else onAction(id)
  }
  const rows = arrange(actions)
  const space = () => ({ width: stage?.clientWidth || window.innerWidth, height: stage?.clientHeight || window.innerHeight })
  const [room, setRoom] = useState({ width: 0, insets: NO_INSETS })
  const size = ringSize(room.width, rows, room.insets)
  useLayoutEffect(() => {
    live.current = { view, sky, reduced, slow, onNear, ring: ring && size }
  })

  const openRing = () => {
    if (flying || view.covered) return
    const { width, height } = space()
    const insets = root.current ? insetsOf(root.current) : NO_INSETS
    const wanted = ringSize(width, rows, insets)
    setRoom({ width, insets })
    setRing({ at: pilot.current?.ring(wanted) ?? ringPlace(place.current ?? { x: width, y: height }, wanted, { width, height }), view: view.id })
    markSeen(MET_KEY)
  }
  useImperativeHandle(ref, () => ({ openRing: () => !ring && openRing() }))

  const open = ring !== null
  useLayoutEffect(() => {
    if (!open) asked.current = false
  }, [open])
  useEffect(() => {
    if (!open) return
    const onResize = () => closeRing(false)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [open, closeRing])

  // ---- once in a browser's life -----------------------------------------------------------------------------

  const waiting = engine === "ready" && view.kind === "sky" && !covered && !quiet && !open && !flying && !hangar && hint === null
  useEffect(() => {
    if (!waiting || seen(MET_KEY)) return
    let id = setTimeout(function show() {
      const side = pilot.current?.labelSide(HINT_BOX.width, HINT_BOX.height) ?? null
      if (side) {
        markSeen(MET_KEY)
        setHint(side)
      } else id = setTimeout(show, 700)
    }, HINT_AFTER_MS)
    return () => clearTimeout(id)
  }, [waiting])
  useEffect(() => {
    if (!hint) return
    const id = setTimeout(() => setHint(null), HINT_STAYS_MS)
    return () => clearTimeout(id)
  }, [hint])
  useEffect(() => {
    if (!help) return
    const id = setTimeout(() => setHelp(null), HELP_STAYS_MS)
    return () => clearTimeout(id)
  }, [help])
  useEffect(() => {
    if (!telling) return
    const id = setTimeout(() => setTold(true), HELP_STAYS_MS)
    return () => clearTimeout(id)
  }, [telling])

  return (
    <div ref={root} data-ship-ui data-engine={engine} inert={covered} className="pointer-events-none absolute inset-0 z-30 clip-overflow">
      {/* Under the ship, and over everything else: what is behind the ring is quieter while it is open. */}
      {ring && (
        <div
          aria-hidden="true"
          className="ship-ring-ground"
          style={{ left: ring.at.x - size.width / 2, top: ring.at.y - size.centre, width: size.width, height: size.height }}
        />
      )}
      <div ref={host} aria-hidden="true" className="ship-host absolute inset-0" />
      {ring && (
        <Ring
          at={ring.at}
          size={size}
          rows={rows}
          who={who}
          alert={lost ? "No se pudo cargar la nave. Vuelve a probar." : alert}
          status={preparing ? "Preparando la nave…" : null}
          onPress={onPress}
          onClose={closeRing}
        />
      )}
      <div ref={mover} className="ship-mover">
        <button
          ref={button}
          type="button"
          aria-label={flying ? "Soltar la nave" : engine === "waiting" ? "Menú de la nave" : "Nave"}
          aria-haspopup={flying ? undefined : "menu"}
          aria-expanded={flying ? undefined : open}
          data-magnetic={flying || open ? undefined : "light"}
          // While its name is written where it will be, the reticle does not say it again.
          data-cursor-label={engine === "ready" ? "Nave" : undefined}
          data-cursor-bare={engine === "ready" ? "" : undefined}
          className="ship-button"
          onClick={({ detail }) => {
            if (detail > 1 && freed.current) return
            freed.current = flying
            if (flying) letGo()
            else if (open) closeRing(false)
            else openRing()
          }}
          onDoubleClick={({ detail }) => {
            if (flying || (detail > 1 && freed.current)) return
            // The ring is where it is said that the ship is on its way, and where it can be called off.
            if (!pilot.current && !open) openRing()
            void board()
          }}
        >
          <span className="ship-word">{engine === "failed" ? "Nave" : "Menú"}</span>
        </button>
        {hint && (
          <p data-side={hint} className="ship-hint">
            {HINT}
          </p>
        )}
      </div>
      {telling ? (
        <p role="alert" className="ship-help">
          {alert} {flying ? "Suelta la nave y vuelve a probar." : "Toca la nave para volver a probar."}
        </p>
      ) : (
        help && <p className="ship-help">{help}</p>
      )}
      <p aria-live="polite" className="sr-only">
        {flying ? (near ? `${near}. Quédate ahí o pulsa Enter para entrar.` : (help ?? "Tienes los mandos. Esc suelta la nave.")) : ""}
      </p>
      <HangarPanel
        open={hangar}
        container={stage}
        onClose={() => setHangar(false)}
        onClosed={() => button.current?.focus({ preventScroll: true })}
        onChoose={(id) => pilot.current?.setShip(id)}
      />
    </div>
  )
}
