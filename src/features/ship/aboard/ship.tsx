"use client"

import { Dialog } from "radix-ui"
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type Ref } from "react"
import { flushSync } from "react-dom"
import { track } from "@/shared/analytics"
import { markSeen, seen } from "@/shared/lib/seen"
import { Cabin, type ShipAction } from "../cabin/cabin"
import type { Bay } from "../create-ship"
import { followsMouse, setFollowsMouse, setSoundOn, soundOn, subscribeFollowsMouse, subscribeSoundOn } from "../remembered"
import type { LabelSide, Pilot, ShipSky, ShipView } from "./pilot"
import { beneath, presses } from "./grab"
import { useMenuPlace } from "./menu-place"

/** Kept once the visitor knows the ship can be touched, and once they have flown it: another key when its controls change. */
export const MET_KEY = "ship-met"
export const FLOWN_KEY = "ship-flown-2"
/** The hint waits for the sky to be calm, and leaves by itself. */
const HINT_AFTER_MS = 2600
const HINT_STAYS_MS = 6000
const HINT_BOX = { width: 128, height: 18 }
const HELP_STAYS_MS = 9000
/** The second click of a double one lands on the cabin the first one opened: it still means to fly. */
const DOUBLE_MS = 500

const HINT = "Toca la nave"
/** What there is where the ship should be, by how its engine is. */
const BAY_SAYS = {
  waiting: { says: "Preparando la nave…", wrong: false },
  ready: null,
  failed: { says: "No se pudo cargar la nave. Vuelve a probar.", wrong: true },
}
const HELP = {
  fine: "Flechas o WASD para volar. Shift derrapa, Ctrl acelera, Espacio dispara, Enter entra, Esc la suelta.",
  coarse: "Arrastra y vuela, estira y acelera, toca y dispara.",
}

export interface ShipHandle {
  /** Opens the cabin, to show something that is said there. */
  openCabin: () => void
  /** Gives the controls back, if the visitor has them. */
  letGo: () => void
}

interface ShipProps {
  ref?: Ref<ShipHandle>
  stage: HTMLElement | null
  view: ShipView
  sky: ShipSky
  /** Who is here; null while the session is unknown. */
  who: string | null
  alert: string | null
  /** The way in or out of an account; null while the session is unknown. */
  session: ShipAction | null
  /** What this page adds to the ship's own options: one goes first, and the others last. */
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
 * The ship on the site: one real button that rides on it, the cabin it opens, and the visitor's flight. The engine
 * comes after the first view; until then, and without it, the button is a word where the ship would be, with everything
 * in it.
 */
export function Ship({ ref, stage, view, sky, who, alert, session, first, rest, onAction, reduced, slow, quiet, onNear, onFlying }: ShipProps) {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const discs = useRef<HTMLDivElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const mover = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pilot = useRef<Pilot | null>(null)
  const loading = useRef<Promise<Pilot | null> | null>(null)
  const [engine, setEngine] = useState<"waiting" | "ready" | "failed">("waiting")
  const [flying, setFlying] = useState(false)
  const [near, setNear] = useState<string | null>(null)
  /** The screen its cabin was opened in; null while it is closed. */
  const [cabin, setCabin] = useState<string | null>(null)
  const [hint, setHint] = useState<LabelSide | null>(null)
  const [help, setHelp] = useState<string | null>(null)
  /** They asked to fly and the engine is not here yet: what the answer looks at when it comes. */
  const asked = useRef(false)
  /** What went wrong has been said, in the cabin or where the visitor was. */
  const [told, setTold] = useState(false)
  /** The last press gave the controls back: the second of a double click is still that one. */
  const freed = useRef(false)
  const sound = useSyncExternalStore(subscribeSoundOn, soundOn, () => true)
  const mouse = useSyncExternalStore(subscribeFollowsMouse, followsMouse, () => false)
  const [hasMouse] = useState(() => !isCoarse())

  // Another screen, or something over this one, closes the cabin.
  if (cabin !== null && (cabin !== view.id || view.covered)) setCabin(null)
  const open = cabin !== null
  if (hint && (open || flying || view.covered)) setHint(null)
  if (told !== (alert !== null && (told || open))) setTold(!told)
  const telling = alert !== null && !told && !open && !view.covered

  const live = useRef({ view, sky, reduced, slow, onNear })
  useLayoutEffect(() => {
    live.current = { view, sky, reduced, slow, onNear }
  })
  /** Where the cabin shows the ship, while it is open. */
  const bay = useRef<Bay | null>(null)
  const place = useMenuPlace({ on: engine !== "ready", stage, mover, view, sky })

  const letGo = useCallback(() => {
    pilot.current?.release()
    setFlying(false)
    setHelp(null)
  }, [])
  useEffect(() => onFlying(flying), [flying, onFlying])

  /** Brings the engine, once; after a failure, again. */
  const load = useCallback((): Promise<Pilot | null> => {
    setEngine((now) => (now === "failed" ? "waiting" : now))
    loading.current ??= import("./launch")
      .then(({ launch }) => {
        if (!stage || !host.current || !discs.current || !mover.current) return null
        const now = live.current
        pilot.current = launch({
          stage, host: host.current, discs: discs.current, stick: stick.current ?? undefined, mover: mover.current, view: now.view, reduced: now.reduced, slow: now.slow,
          sky: {
            pan: now.sky.pan, targets: () => live.current.sky.targets(), drawn: (space) => live.current.sky.drawn(space),
            bells: () => live.current.sky.bells(), part: (from, to, seconds) => live.current.sky.part(from, to, seconds), rang: (bell) => live.current.sky.rang(bell),
            zoomed: (at) => live.current.sky.zoomed(at), far: () => live.current.sky.far(), keepOut: () => live.current.sky.keepOut(),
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
        if (bay.current) pilot.current.cabin(bay.current)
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

  // ---- the cabin --------------------------------------------------------------------------------------------

  const openedAt = useRef(0)
  const openCabin = () => {
    if (flying || view.covered) return
    openedAt.current = performance.now()
    setCabin(view.id)
    markSeen(MET_KEY)
    // Its place is in there: what has not come yet, or did not arrive, is asked for at once.
    if (!pilot.current) void load()
  }
  useImperativeHandle(ref, () => ({ openCabin: () => !open && openCabin(), letGo }))
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) {
      wasOpen.current = true
      return
    }
    if (!wasOpen.current) return
    wasOpen.current = false
    asked.current = false
    bay.current = null
    pilot.current?.cabin(null)
    // What had the keyboard went with the cabin: the ship has it.
    if (!document.activeElement || document.activeElement === document.body) button.current?.focus({ preventScroll: true })
  }, [open])

  const board = async () => {
    // From the visitor's own press: that is when a browser lets sound start.
    let ship = pilot.current
    if (!ship) {
      asked.current = true
      ship = await load()
      // They closed the cabin or went somewhere else meanwhile: it is not what they want any more.
      if (!asked.current) return
      asked.current = false
      if (!ship) return
    }
    // Before the cabin closes: it takes off from there.
    const taken = ship.take()
    setCabin(null)
    if (!taken) return
    setFlying(true)
    markSeen(MET_KEY)
    track("ship_boarded")
    if (!seen(FLOWN_KEY)) {
      markSeen(FLOWN_KEY)
      setHelp(isCoarse() ? HELP.coarse : HELP.fine)
    }
  }
  const options: ShipAction[] = [
    ...(first ? [first] : []),
    { id: "sound", label: sound ? "Sonido: sí" : "Sonido: no", stays: true },
    ...(hasMouse ? [{ id: "mouse", label: mouse ? "Seguir el mouse: sí" : "Seguir el mouse: no", stays: true }] : []),
    ...rest,
  ]
  const onPress = ({ id, stays }: ShipAction) => {
    // The cabin closes, and the keyboard is back on the ship, before the action takes it anywhere.
    if (!stays) flushSync(() => setCabin(null))
    if (id === "sound") setSoundOn(!sound)
    else if (id === "mouse") setFollowsMouse(!mouse)
    else onAction(id)
  }
  const onClickCapture = (e: MouseEvent) => {
    if (!open || e.detail !== 2 || performance.now() - openedAt.current > DOUBLE_MS) return
    e.preventDefault()
    e.stopPropagation()
    void board()
  }

  // ---- once in a browser's life -----------------------------------------------------------------------------

  const waiting = engine === "ready" && view.kind === "sky" && !covered && !quiet && !open && !flying && hint === null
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
    <div
      ref={root}
      data-ship-ui
      data-engine={engine}
      data-open={open || undefined}
      inert={covered}
      onClickCapture={onClickCapture}
      className="pointer-events-none absolute inset-0 z-30 clip-overflow"
    >
      {/* Under the ship, and over everything else: a press on it is a press outside the cabin. */}
      <div aria-hidden="true" className="cabin-ground" />
      {/* The discs it goes in and comes out through: under it, and over the page. */}
      <div ref={discs} aria-hidden="true" className="absolute inset-0" />
      <div ref={host} aria-hidden="true" className="ship-host absolute inset-0" />
      {/* Where a finger steers from: a ring where it landed and a dot under it. */}
      <div ref={stick} aria-hidden="true" className="ship-stick">
        <i />
      </div>
      <Dialog.Root open={open} onOpenChange={(next) => !next && setCabin(null)}>
        {open && (
          <Cabin
            who={who}
            alert={alert}
            session={session}
            rest={options}
            bay={BAY_SAYS[engine]}
            onPilot={() => void board()}
            onPress={onPress}
            onShip={(id) => pilot.current?.setShip(id)}
            onPaint={(id) => pilot.current?.setPaint(id)}
            onAura={(id) => pilot.current?.setAura(id)}
            onTrail={(id) => pilot.current?.setTrail(id)}
            onBay={(at) => {
              bay.current = at
              pilot.current?.cabin(at)
            }}
          />
        )}
      </Dialog.Root>
      <div ref={mover} className="ship-mover">
        <button
          ref={button}
          type="button"
          aria-label={flying ? "Soltar la nave" : engine === "waiting" ? "Menú de la nave" : "Nave"}
          aria-haspopup={flying ? undefined : "dialog"}
          aria-expanded={flying ? undefined : open}
          data-magnetic={flying || open ? undefined : "light"}
          // While its name is written where it will be, the reticle does not say it again.
          data-cursor-label={engine === "ready" ? "Nave" : undefined}
          data-cursor-bare={engine === "ready" ? "" : undefined}
          data-drags-sky={flying || open ? undefined : ""}
          className="ship-button"
          onClick={({ detail, clientX, clientY }) => {
            // A finger on what the ship is over meant that: it was there first.
            const under = detail > 0 && !flying && !open ? beneath(document, clientX, clientY) : null
            if (under) {
              if (presses(under)) under.click()
              return
            }
            if (detail > 1 && freed.current) return
            freed.current = flying
            if (flying) letGo()
            else openCabin()
          }}
          onDoubleClick={({ detail }) => {
            if (flying || (detail > 1 && freed.current)) return
            // The cabin is where it is said that the ship is on its way, and where it can be called off.
            if (!pilot.current && !open) openCabin()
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
    </div>
  )
}
