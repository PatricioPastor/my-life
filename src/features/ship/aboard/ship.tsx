"use client"

import { Dialog } from "radix-ui"
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type Ref } from "react"
import { flushSync } from "react-dom"
import type { RockEvent } from "@/features/rocks"
import { track } from "@/shared/analytics"
import { focusedByKeyboard } from "@/shared/lib/focus-visible"
import { markSeen, seen } from "@/shared/lib/seen"
import { shortcutsBlocked } from "@/shared/lib/shortcuts"
import { Cabin, type ShipAction } from "../cabin/cabin"
import type { Bay, ShipFrame } from "../create-ship"
import { followsMouse, setFollowsMouse, setSoundOn, soundOn, subscribeFollowsMouse, subscribeSoundOn } from "../remembered"
import { ScoreHud } from "../score/score-hud"
import { useScorePops } from "../score/use-score-pops"
import { createHands } from "../tutorial/hands"
import { Tutorial } from "../tutorial/tutorial"
import { useLesson } from "../tutorial/use-lesson"
import { lessonSays } from "../tutorial/words"
import { mustAsk, setMustAsk } from "./boarding"
import { createGesture } from "./gesture"
import type { Box } from "./calm-spot"
import type { LabelSide, Pilot, ShipSky, ShipView } from "./pilot"
import { score, serverScore, subscribeScore } from "../score/score-store"
import { beneath, presses } from "./grab"
import { useMenuPlace } from "./menu-place"

/** Kept once the visitor knows the ship can be touched. */
export const MET_KEY = "ship-met"
/** The hint waits for the sky to be calm, and leaves by itself. */
const HINT_AFTER_MS = 2600
const HINT_STAYS_MS = 6000
const HINT_BOX = { width: 128, height: 18 }
const ALERT_STAYS_MS = 9000
/** Room for the ship's name beside it, how often its side is looked at again, and how long the focus keeps it in flight. */
const NAME_BOX = { width: 160, height: 36 }
const NAME_LOOK_MS = 400
const NAME_STAYS_MS = 2400
/** While the ship cannot be given to the visitor yet, how often that is seen to again. */
const GIVE_MS = 250
/** The second click of a double one lands on the cabin the first one opened: it still means to fly. */
const DOUBLE_MS = 500

const HINT = "Toca la nave"
/** What there is where the ship should be, by how its engine is. */
const BAY_SAYS = {
  waiting: { says: "Preparando la nave…", wrong: false },
  ready: null,
  failed: { says: "No se pudo cargar la nave. Vuelve a probar.", wrong: true },
}
const GREETING = "Tienes los mandos. Esc suelta la nave."

/** Who moves the sky: the ship the visitor flies, the one that is about to be theirs or rests for a moment, or their hand. */
export type SkyHelm = "ship" | "soon" | "hand"

export interface ShipHandle {
  /** Opens the cabin, to show something that is said there. */
  openCabin: () => void
  /** The ship steps back for a moment, and is the visitor's again as soon as nothing holds it. */
  rest: () => void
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
  /** Something else has the visitor's attention, or the sky: a ship they did not ask for waits. */
  held: boolean
  onNear: (id: string | null) => void
  onHelm: (helm: SkyHelm) => void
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
 * The ship on the site: one real button that rides on it, the cabin it opens, and the visitor's flight, which begins by
 * itself in the sky. The engine comes after the first view; until then, and without it, the button is a word where the
 * ship would be, with everything in it.
 */
export function Ship({ ref, stage, view, sky, who, alert, session, first, rest, onAction, reduced, slow, quiet, held, onNear, onHelm }: ShipProps) {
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
  /** Its name, written beside it while someone points at it or the keyboard is on it. */
  const [named, setNamed] = useState<{ side: LabelSide; by: "mouse" | "focus" } | null>(null)
  /** The visitor let go of it, or opened its cabin: it is theirs again only if they ask. */
  const [asks, setAsks] = useState(mustAsk)
  /** They pressed Pilotar for the flight they are on. */
  const chosen = useRef(false)
  /** The ship itself is going into something, so it goes on flying in there. */
  const goesIn = useRef(false)
  const greeted = useRef(false)
  const [greeting, setGreeting] = useState("")
  /** They asked to fly and the engine is not here yet: what the answer looks at when it comes. */
  const asked = useRef(false)
  /** What went wrong has been said, in the cabin or where the visitor was. */
  const [told, setTold] = useState(false)
  /** The last press gave the controls back: the second of a double click is still that one. */
  const freed = useRef(false)
  const sound = useSyncExternalStore(subscribeSoundOn, soundOn, () => true)
  const scored = useSyncExternalStore(subscribeScore, score, serverScore)
  const mouse = useSyncExternalStore(subscribeFollowsMouse, followsMouse, () => false)
  const [hasMouse] = useState(() => !isCoarse())
  const [gesture] = useState(createGesture)
  const [hands] = useState(() => createHands(isCoarse() ? "touch" : "keys"))

  // Another screen, or something over this one, closes the cabin.
  if (cabin !== null && (cabin !== view.id || view.covered)) setCabin(null)
  const open = cabin !== null
  if (hint && (open || flying || view.covered)) setHint(null)
  if (told !== (alert !== null && (told || open))) setTold(!told)
  const telling = alert !== null && !told && !open && !view.covered
  if (named && (open || view.covered)) setNamed(null)
  /** Flown over the sky, with nothing else going on: only then is there anything to teach, or to count. */
  const playing = flying && view.kind === "sky" && !view.covered && !held && !telling
  const { lesson, did, flew, begin, goOn, end } = useLesson(playing)
  const { pops, says, onRock } = useScorePops()
  const handsNow = useSyncExternalStore(hands.subscribe, hands.now, hands.now)

  /** Where the cabin shows the ship, while it is open. */
  const bay = useRef<Bay | null>(null)
  const place = useMenuPlace({ on: engine !== "ready", stage, mover, view, sky })

  const stepBack = () => {
    pilot.current?.release()
    setFlying(false)
    setGreeting("")
  }
  const ask = (now: boolean) => {
    setMustAsk(now)
    setAsks(now)
  }
  const letGo = () => {
    stepBack()
    chosen.current = false
    ask(true)
  }
  const skip = () => {
    // What had the keyboard goes with it: the ship has it.
    if (document.activeElement?.closest("[data-lesson]")) button.current?.focus({ preventScroll: true })
    end()
  }
  const helm: SkyHelm = flying ? "ship" : asks || engine === "failed" ? "hand" : "soon"
  useEffect(() => onHelm(helm), [helm, onHelm])

  // Before anyone flies the ship: whoever does keeps the keys it uses.
  useEffect(() => {
    const both = [gesture.listen(), hands.listen()]
    return () => both.forEach((stop) => stop())
  }, [gesture, hands])

  const lastFrame = useRef<Readonly<ShipFrame> | null>(null)
  const live = useRef({ view, sky, reduced, slow, flying, onNear, escape: letGo })
  useLayoutEffect(() => {
    live.current = { view, sky, reduced, slow, flying, onNear, escape: playing && lesson ? skip : letGo }
  })
  const clearOf = useCallback((places: readonly Box[]) => pilot.current?.clearOf(places) ?? 0, [])
  const nearestRock = useCallback(() => pilot.current?.nearestRock() ?? null, [])
  const shipAt = useCallback(() => lastFrame.current, [])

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
          gesture,
          onNear: (id, name) => {
            setNear(name)
            if (name) setGreeting("")
            live.current.onNear(id)
          },
          onEntered: (kind) => {
            goesIn.current = true
            track("ship_entered", { kind })
            if (kind === "star" || kind === "memories") did("enter")
          },
          onLetGo: () => live.current.escape(),
          onFlight: (frame, helm) => {
            lastFrame.current = frame
            flew(frame, helm)
          },
          onRock: (event: RockEvent) => {
            onRock(event)
            if (event.type !== "crack") did("shoot")
          },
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
  }, [stage, place, gesture, did, flew, onRock])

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
  const was = useRef(view)
  useEffect(() => {
    const [from, { flying }] = [was.current, live.current]
    was.current = view
    if (view.id !== from.id) {
      const inside = view.kind !== "sky" && !view.covered
      if (inside && from.kind === "sky") did("enter")
      // Opened by hand, it is read as ever: a ship nobody asked for does not take the page's keys and scroll with it.
      if (flying && !chosen.current && !goesIn.current && (inside || (view.kind === "sky" && view.covered))) stepBack()
      if (!view.covered) goesIn.current = false
    }
    pilot.current?.setView(view)
  }, [view, did])
  // What it went into stayed closed, and asked for something instead.
  useEffect(() => {
    if (held) goesIn.current = false
  }, [held])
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
    ask(true)
    setCabin(view.id)
    markSeen(MET_KEY)
    // Its place is in there: what has not come yet, or did not arrive, is asked for at once.
    if (!pilot.current) void load()
  }
  useImperativeHandle(ref, () => ({ openCabin: () => !open && openCabin(), rest: stepBack }))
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

  /** The controls are the visitor's. */
  const taken = (again: boolean, says: string) => {
    setFlying(true)
    setNamed(null)
    greeted.current = true
    // The tutorial has more to say than that.
    setGreeting(begin(again) && view.kind === "sky" ? "" : says)
  }
  const board = async (again = false) => {
    // From the visitor's own press: that is when a browser lets sound start.
    gesture.mark()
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
    const took = ship.take()
    setCabin(null)
    if (!took) return
    chosen.current = true
    ask(false)
    taken(again, GREETING)
    markSeen(MET_KEY)
    track("ship_boarded")
  }
  /** Theirs without asking, as soon as they are in the sky and doing nothing else. False: not yet. */
  const give = (): boolean => {
    if (shortcutsBlocked(document) || hands.now().busy || stage?.dataset.panning || !pilot.current?.take(true)) return false
    chosen.current = false
    taken(false, greeted.current ? "" : GREETING)
    return true
  }
  const giving = useRef(give)
  useLayoutEffect(() => {
    giving.current = give
  })
  const due = engine === "ready" && !asks && !flying && !open && !held && view.kind === "sky" && !covered
  useEffect(() => {
    if (!due) return
    let id = setTimeout(function look() {
      if (!giving.current()) id = setTimeout(look, GIVE_MS)
    }, 0)
    return () => clearTimeout(id)
  }, [due])
  const options: ShipAction[] = [
    ...(first ? [first] : []),
    ...(view.kind === "sky" ? [{ id: "tutorial", label: "Repetir tutorial" }] : []),
    { id: "sound", label: sound ? "Sonido: sí" : "Sonido: no", stays: true },
    ...(hasMouse ? [{ id: "mouse", label: mouse ? "Seguir el mouse: sí" : "Seguir el mouse: no", stays: true }] : []),
    ...rest,
  ]
  const onPress = ({ id, stays }: ShipAction) => {
    // It is flown for it: like Pilotar, the cabin stays until the ship is there.
    if (id === "tutorial") return void board(true)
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
    if (!telling) return
    const id = setTimeout(() => setTold(true), ALERT_STAYS_MS)
    return () => clearTimeout(id)
  }, [telling])

  // ---- its name, beside it ----------------------------------------------------------------------------------

  const nameIt = (by: "mouse" | "focus") => {
    const side = engine === "ready" && pilot.current?.labelSide(NAME_BOX.width, NAME_BOX.height, true)
    if (side) setNamed({ side, by })
  }
  const isNamed = named !== null
  useEffect(() => {
    if (!isNamed) return
    // It moves, and so do the names round it.
    const id = setInterval(() => {
      const side = pilot.current?.labelSide(NAME_BOX.width, NAME_BOX.height, true)
      if (side) setNamed((now) => (now && now.side !== side ? { ...now, side } : now))
    }, NAME_LOOK_MS)
    return () => clearInterval(id)
  }, [isNamed])
  const fades = flying && named?.by === "focus"
  useEffect(() => {
    if (!fades) return
    const id = setTimeout(() => setNamed(null), NAME_STAYS_MS)
    return () => clearTimeout(id)
  }, [fades])
  const name = flying ? "Soltar la nave" : engine === "ready" ? "Abrir la nave" : engine === "waiting" ? "Menú de la nave" : "Nave"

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
            score={scored}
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
      <ScoreHud shown={playing} pops={pops} says={says} clearOf={clearOf} />
      {lesson && (
        <Tutorial
          lesson={lesson} shown={playing} hands={handsNow} clearOf={clearOf} nearestRock={nearestRock} ship={shipAt}
          onNext={goOn} onDone={skip}
        />
      )}
      <div ref={mover} className="ship-mover">
        <button
          ref={button}
          type="button"
          aria-label={name}
          aria-haspopup={flying ? undefined : "dialog"}
          aria-expanded={flying ? undefined : open}
          data-magnetic={flying || open ? undefined : "light"}
          // It has a shape, a ring and a name of its own: the reticle adds nothing to them.
          data-cursor-bare={engine === "ready" ? "" : undefined}
          data-over={named ? "" : undefined}
          data-drags-sky={flying || open ? undefined : ""}
          className="ship-button"
          onPointerEnter={({ pointerType }) => {
            // Flown, it may be the ship that has come under the mouse: only one that moves is pointing at it.
            if (pointerType !== "touch" && !flying) nameIt("mouse")
          }}
          onPointerMove={({ pointerType }) => {
            if (pointerType !== "touch" && !named) nameIt("mouse")
          }}
          onPointerLeave={() => setNamed(null)}
          onFocus={({ currentTarget }) => {
            if (focusedByKeyboard(currentTarget)) nameIt("focus")
          }}
          onBlur={() => setNamed(null)}
          onClick={({ detail, clientX, clientY }) => {
            // A finger on what the ship is over meant that: it was there first. Flown inside a place, it is over something always.
            const under = detail > 0 && !open && (!flying || view.kind === "sky") ? beneath(document, clientX, clientY) : null
            if (under && (!flying || presses(under))) {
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
        {named ? (
          <p aria-hidden="true" data-side={named.side} className="ship-hint ship-name">
            {name}
          </p>
        ) : (
          hint && (
            <p data-side={hint} className="ship-hint">
              {HINT}
            </p>
          )
        )}
      </div>
      {telling && (
        <p role="alert" className="ship-help">
          {alert} {flying ? "Suelta la nave y vuelve a probar." : "Toca la nave para volver a probar."}
        </p>
      )}
      <p aria-live="polite" data-greeting className="sr-only">
        {flying ? (near ? `${near}. Quédate ahí o pulsa Enter para entrar.` : greeting) : ""}
      </p>
      <p aria-live="polite" data-lesson-says className="sr-only">
        {lesson ? lessonSays(lesson, handsNow.by) : ""}
      </p>
    </div>
  )
}
