import type { KeepOut, RockEvent } from "@/features/rocks"
import type { SkyPan } from "@/features/sky/pan-controller"
import type { ShipTargetKind } from "@/shared/analytics/events"
import { focusedByKeyboard } from "@/shared/lib/focus-visible"
import type { Bay, Spot, createShip, ShipEngine, ShipFrame } from "../create-ship"
import { IDLE_HELM, type Helm, type Point, type Rest, type Star } from "../flight/flight"
import { AURAS, type AuraId } from "../looks/auras"
import type { PaintId } from "../looks/paints"
import type { TrailId } from "../looks/trails"
import { chosenAura } from "../remembered"
import type { ShipId } from "../ships/catalog"
import type { Bell } from "../shots/shots"
import type { ShipSound } from "../sound/ship-sound"
import type { createAround } from "./around"
import { createBoxReader, obstaclesIn } from "./boxes"
import { berthsFor, calmSpot, clearance, course, distanceTo, isClear, KEPT, type Berth, type Box, type Space } from "./calm-spot"
import { createDwell, loosening, nearestTarget, type Near, type ShipTarget } from "./dwell"
import { askedPull, edgePan, viewAhead, viewInside, type Ask } from "./edge"
import { beneath, hitSize, isComing, movedHand, type Hand as Pointer } from "./grab"
import { attachHand, type Hand } from "./hand"
import { drawStick } from "./stick"

/** The screen the ship is in. */
export interface ShipView {
  /** Another one is another screen. */
  id: string
  kind: "sky" | "place" | "entry" | "memories"
  /** The star it is inside of, by its cursor id. */
  star?: string
  /** Something is over it: a tunnel, the intro, the portal. */
  covered: boolean
}

/** What is drawn in the sky and is not an element of the page: only the sky knows where it is. */
export interface ShipSky {
  /** The stars and the memory star, where they are on the screen now. */
  targets(): readonly ShipTarget[]
  /** What the ship keeps clear of besides: the planet. */
  drawn(space: Space): readonly Box[]
  /** What rings when a shot reaches it: the stars, the memory star and the planet. */
  bells(): readonly Bell[]
  /** A shot goes from one point of the screen to another in `seconds`: the dust parts, and these loose stars are shaken. */
  part(from: Point, to: Point, seconds: number): readonly Point[]
  rang(bell: Bell): void
  /** Where a point of the sky is on the screen right now: while a star opens or closes, the sky zooms under it. */
  zoomed(at: Point): Point
  /** Where what only floats in the sky is drawn, under everything that hangs in it. Null where there is no such place. */
  far(): HTMLElement | null
  /** What a rock never covers: the stars and their names, the planet, the memory star and the calm corners. */
  keepOut(): readonly KeepOut[]
  pan: SkyPan
}

export interface PilotOptions {
  stage: HTMLElement
  /** Where the ship is drawn: it covers the stage. */
  host: HTMLElement
  /** Rides on the ship, with its button. */
  mover: HTMLElement
  create: typeof createShip
  /** The rocks, and the discs it goes in and comes out through, which open in `discs`. Without them it only flies. */
  around?: typeof createAround
  discs?: HTMLElement
  /** The stick a finger steers with, drawn where it lands. */
  stick?: HTMLElement
  view: ShipView
  sky: ShipSky
  reduced: boolean
  slow: boolean
  sound?: ShipSound
  /** Where the menu is written until the ship is there: it goes to that place, and takes it over. */
  start?: Point | null
  /** The visitor turned on that the mouse leads the ship. */
  followsMouse(): boolean
  /** What the ship is near: its cursor id if it is a star, and what it is called. */
  onNear(id: string | null, name: string | null): void
  onEntered(kind: ShipTargetKind): void
  /** The visitor gave the controls back, with a key. */
  onLetGo(): void
  /** A frame of its flight, and what the visitor's hand is asking for. */
  onFlight?(frame: Readonly<ShipFrame>, helm: Helm | null): void
  /** Something happened to a rock, at a point of the stage. */
  onRock?(event: RockEvent): void
}

export type LabelSide = "above" | "below" | "left" | "right"

export interface Pilot {
  setView(view: ShipView): void
  setReduced(reduced: boolean): void
  setSlow(slow: boolean): void
  setShip(id: ShipId): void
  setPaint(id: PaintId): void
  setAura(id: AuraId): void
  setTrail(id: TrailId): void
  /**
   * Gives the visitor the controls; false when it cannot now, because something covers the ship. `unasked`: they pressed
   * nothing for it, so what it is on now was not chosen, nothing moves until they do, and over something it cannot be given.
   */
  take(unasked?: boolean): boolean
  release(): void
  /** Brings the ship to its place in the cabin, or to where that is now. Null: the cabin is closed, and it goes back. */
  cabin(bay: Bay | null): void
  /**
   * Where a label of this size fits beside the ship at rest; null while it moves, or when there is no room. `anyway`: it has
   * to be written now, so there is always a side for it, on the screen.
   */
  labelSide(width: number, height: number, anyway?: boolean): LabelSide | null
  /** Which of these places of the screen has nothing under it, neither a name, a control nor the ship: -1 is none. */
  clearOf(places: readonly Box[]): number
  /** Where the rock nearest to the ship is, maybe far out of the screen. */
  nearestRock(): (Point & { radius: number }) | null
  dispose(): void
}

/** How often it looks around, and while someone reads. */
const LOOK_MS = 300
const LOOK_READING_MS = 900
/** Out of the cabin, it is back in its place by then. */
const BACK_MS = 420
/** A new screen is looked at once it is there. */
const FIRST_LOOK_MS = 60
/** Every so many looks, a squeezed ship checks whether there is room again. */
const ROOM_LOOKS = 5
/** The ship may go this near the edge of the screen while it is flown. */
const FLIGHT_EDGE_PX = 34
/** The same while it drifts by itself, and while it comes in from outside. */
const DRIFT_EDGE_PX = 22
const OUTSIDE_PX = 200
/** The camera of the memories is going to one, or coming back: the ship waits for it. */
const AWAY_IN_MEMORIES = ".mem-stage[data-approach]:not([data-approach='idle'])"
/** A finger down on a ship that was moving: it waits for it to be lifted, and a little more. */
const PRESSED_MS = 1200
/** The panel the closed memory star opens, and how much nearer to the star than anywhere calmer the ship waits. */
const PANEL = { width: 420, height: 500 }
const BESIDE = 1.6
const SCROLL_SPEED = 620
/** Nobody pushing, the ship is brought onto a star from this share of its reach: less than where it ever parks by itself. */
const HOLD = 0.6
/** A portal is only ever flown into, so it takes the ship from farther. */
const PORTAL_HOLD = 0.7
/** Slower than this (px per second) nobody took it here: a shot is all that moves it. */
const AT_REST = 60
const PORTAL_BELL_PX = 24
/** A pointer this near the edge of a star is on it. */
const SENT_PX = 18
/** This near the written menu the ship is there; and this many times its size away, the word has to start leaving it room. */
const ARRIVED_PX = 10
const ROOM_FOR_IT = 1.6
/** The way out tears open this long before the ship comes out of it. */
const TEARS_MS = 220

type Steering = Parameters<ShipEngine["steer"]>[0]

export function createPilot(options: PilotOptions): Pilot {
  const { stage, host, mover, sky, onNear, onEntered, onLetGo, followsMouse } = options
  const doc = stage.ownerDocument
  let view = options.view
  let reduced = options.reduced
  let slow = options.slow
  let mode: "idle" | "cabin" | "flying" = "idle"
  let space: Space = { width: 0, height: 0 }
  let aura = chosenAura()
  /** Where it could be, the best one first: at its size and dressed, down to squeezed. */
  let berths: readonly Berth[] = berthsFor(space, AURAS[aura].reach)
  let full = berths[0]
  /** How long it is right now, in px. */
  let length = full.size
  let read = createBoxReader(stage)

  /** Where it stays when nobody flies it. */
  let goal: { at: Point; berth: Berth } | null = null
  /** It is on the screen; otherwise it is out of it, and comes in when there is a place for it. */
  let out = false
  /** No room for it: the button waits in a corner for the keyboard. */
  let away = false
  let squeezed = 0
  /** What is pressed of it: the diameter, in px. */
  let hit = hitSize(full.size)
  let start = options.start ?? null
  /** The button waits where the ship is going, with the menu written on it (`data-arriving`) until the ship is near. */
  let arriving = start !== null
  let timer: ReturnType<typeof setTimeout> | undefined

  /** Bumped by every trip through a portal: only the last one goes on. */
  let trip = 0
  let warping = false
  /** It is pressing what it goes into. */
  let entering = false
  /** The trip went in and has not come out yet: what it leads to is still covered. */
  let within = false
  /** The way out is tearing open, and the ship waits to come out of it: this ends the wait. */
  let tearing: (() => void) | null = null
  /** The star a disc is open on because the ship stays there, and the way to close it. */
  let called: { id: string; close(): void } | null = null
  let suspended = false
  /** Where it is going to wait beside the memory star. */
  let waiting: Point | null = null
  /** The visitor has steered since the ship came out of a portal. */
  let steered = false
  /** The visitor was given it and has done nothing with it yet: the sky stays where it is. */
  let given = false
  /** Nobody sends it: it is moving because it shot, and where that takes it was not chosen. */
  let recoils = false
  /** What the visitor's hand is asking for. */
  let hand: { helm: Helm | null; target: Point | null } = { helm: IDLE_HELM, target: null }
  /** The last hand on it was a finger: neither the ship nor the finger is to need an edge. */
  let fingered = false
  /** It points at a star, and the view must not take that away from under it. */
  let exactly = false
  let exit: Point | null = null
  /** The screen it left through a tunnel. */
  let before: ShipView | null = null
  let controls: Hand | null = null
  let near: ShipTarget | null = null
  let marked: Element | null = null
  const dwell = createDwell()
  let staying: ReturnType<typeof setTimeout> | undefined
  /** The rows, orbs and portal of a screen with elements, read now and then and not on every frame. */
  let spots: readonly ShipTarget[] = []
  let portals: readonly Bell[] = []
  let elements = new Map<string, HTMLElement>()
  /** Where the visitor's pointer is while nobody flies it, and whether the ship is waiting for it. */
  let pointer: Pointer | null = null
  let heeding = false
  let pressedUntil = 0
  /** Something is right under it, and it is leaving. */
  let leaving = false
  /** Where the cabin shows it. */
  let shownAt: Point | null = null
  let page: { el: HTMLElement; top: number; bottom: number } | null = null
  let owed = 0
  let disposed = false

  const world: { bounds: { left: number; top: number; right: number; bottom: number }; stars: Star[]; rests: Rest[] } = {
    bounds: { left: 0, top: 0, right: 0, bottom: 0 }, stars: [], rests: [],
  }
  const range = {
    bells: () => (view.kind === "sky" ? sky.bells() : portals),
    // Inside a place the sky is far behind, and zoomed.
    part: (from: Point, to: Point, seconds: number) => (view.kind === "sky" ? sky.part(from, to, seconds) : []),
    rang: (bell: Bell) => {
      if (view.kind === "sky") sky.rang(bell)
    },
    hit: (x: number, y: number, vx: number, vy: number) => around?.hit(x, y, vx, vy) ?? false,
  }
  const engine: ShipEngine = options.create(host, { reduced, sound: options.sound, range, onFrame, onMove })
  const around =
    (options.discs &&
      options.around?.({
        rocksHost: sky.far(), warpHost: options.discs, sky, sound: options.sound, reduced, slow, onRock: options.onRock,
        ship: {
          frame: engine.frame, size: () => length, flown: () => mode === "flying" && !warping && !suspended,
          staying: () => (warping ? 1 : dwell.share(performance.now())), bump: engine.bump,
        },
      })) ??
    null
  /** The rocks are of the sky, and only float while that is what is seen. */
  const lookOut = () => around?.setLive(view.kind === "sky" && !view.covered)
  const at = (): Point => ({ x: engine.frame.x, y: engine.frame.y })
  const media = listenToMedia(doc, (on) => engine.hush(on))

  function measure() {
    const [width, height] = [host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight]
    if (width === space.width && height === space.height) return
    space = { width, height }
    berths = berthsFor(space, AURAS[aura].reach)
    full = berths[0]
    keepIn(mode === "flying" ? FLIGHT_EDGE_PX : out ? DRIFT_EDGE_PX : -OUTSIDE_PX)
    resize(goal?.berth ?? full)
    read = createBoxReader(stage)
  }
  /** Flown, it rebounds near the edges; on its own it parks nearer than that, and comes in from outside. */
  function keepIn(edge: number) {
    const [right, bottom] = [space.width - edge, space.height - edge]
    // Telling the engine wakes it up: only for something new.
    if (world.bounds.left === edge && world.bounds.right === right && world.bounds.bottom === bottom) return
    Object.assign(world.bounds, { left: edge, top: edge, right, bottom })
    engine.setWorld(world)
  }
  function resize(berth: Berth) {
    length = berth.size
    engine.setSize(berth.size, berth.bare)
    hit = hitSize(berth.size)
    mover.style.setProperty("--ship-hit", `${hit}px`)
  }

  // ---- what is on the screen --------------------------------------------------------------------------------

  const obstacles = () => obstaclesIn(view, sky, read, space)
  /** Its own cabin is not one: it is in it. */
  const dialogs = () => [...doc.querySelectorAll("[role='dialog']:not([data-ship-cabin]), [role='alertdialog']")].map((el) => el.getBoundingClientRect())

  const centreOf = (el: Element) => {
    const r = el.getBoundingClientRect()
    return { left: r.left + r.width / 2, right: r.left + r.width / 2, top: r.top + r.height / 2, bottom: r.top + r.height / 2 }
  }
  /** What the ship can get into here, from the page. */
  function readSpots() {
    if (view.kind === "sky") return
    const found: ShipTarget[] = []
    elements = new Map()
    const add = (el: HTMLElement, target: ShipTarget) => {
      found.push(target)
      elements.set(target.id, el)
    }
    const portal = stage.querySelector<HTMLElement>("[data-ship-portal]")
    const back = stage.querySelector<HTMLElement>("[data-ship-back] button")
    // Its element is the way back itself: that is what flying into it presses.
    if (portal && back) add(back, { id: "portal", kind: "portal", box: centreOf(portal), wake: 104, core: 28 })
    for (const el of stage.querySelectorAll<HTMLElement>("[data-ship-entry]")) {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      if (bottom > 0 && top < space.height) add(el, { id: `entry ${el.dataset.shipEntry}`, kind: "entry", box: { left, right, top, bottom }, wake: 0, core: 0 })
    }
    if (view.kind === "memories") {
      for (const el of stage.querySelectorAll<HTMLElement>("[data-memory-id][data-magnetic]")) {
        add(el, { id: `memory ${el.dataset.memoryId}`, kind: "memory", box: centreOf(el), wake: 46, core: 22 })
      }
    }
    spots = found
    world.stars = starsOf(found)
    portals = found.flatMap(({ id, kind, box }) => (kind === "portal" ? [{ id, x: box.left, y: box.top, radius: PORTAL_BELL_PX }] : []))
    // Only one page is on top: the others are inert.
    const pages = [...stage.querySelectorAll<HTMLElement>(".overflow-y-auto")].filter((el) => !el.closest("[inert], [role='dialog'], [data-ship-ui]"))
    const el = pages.find((p) => p.scrollHeight > p.clientHeight + 1)
    page = el ? { el, top: el.getBoundingClientRect().top, bottom: Math.min(el.getBoundingClientRect().bottom, space.height) } : null
  }
  /** What pulls the ship a little when it flies close. */
  const starsOf = (list: readonly ShipTarget[]): Star[] =>
    list.flatMap(({ id, kind, box, wake }) => (kind === "entry" ? [] : [{ id, x: box.left, y: box.top, radius: wake }]))
  /** Where a ship that nobody pushes stops: on what it may go into, except what it has just come out of. */
  const restsOf = (list: readonly ShipTarget[]): Rest[] =>
    list.flatMap(({ id, kind, box, wake }) => {
      if (id === dwell.left()) return []
      const row = (box.bottom - box.top) / 2
      // All of an entry is the entry: over it the ship only settles, and is not drawn back from the one it leaves.
      const [reach, hold] = kind === "entry" ? [row, 0] : [wake, wake * (kind === "portal" ? PORTAL_HOLD : HOLD)]
      return [{ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, span: (box.right - box.left) / 2, reach, hold }]
    })
  const elementOf = (target: ShipTarget) =>
    elements.get(target.id) ?? stage.querySelector<HTMLElement>(`[data-cursor-id="${CSS.escape(target.id)}"]`)

  // ---- at rest ----------------------------------------------------------------------------------------------

  function follow({ x, y }: Point) {
    mover.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
  }
  function arrive() {
    arriving = false
    start = null
    delete mover.dataset.arriving
  }
  const dock = (): Point => ({ x: space.width - full.radius - full.edge, y: space.height - full.radius - full.edge })
  const still = () => engine.frame.speed === 0 && goal !== null && Math.hypot(engine.frame.x - goal.at.x, engine.frame.y - goal.at.y) < 10

  function putAway() {
    goal = null
    arrive()
    // The keyboard is on it: it stays where it showed itself.
    if (away && doc.activeElement && mover.contains(doc.activeElement) && focusedByKeyboard(doc.activeElement)) return
    away = true
    engine.show(false)
    hide(true)
    follow(dock())
    afloat(false)
  }
  function bringBack() {
    away = false
    hide(false)
  }
  /** Its button goes with it: nothing to press or to catch the reticle, though the keyboard still finds it. */
  function hide(on: boolean) {
    if (on) mover.dataset.away = mover.dataset.covered = ""
    else {
      delete mover.dataset.away
      delete mover.dataset.covered
    }
  }
  /** A parked ship floats a little, all by CSS: not while someone reads, and not on a slow device. */
  function afloat(on: boolean) {
    const floats = on && !reduced && !slow && view.kind !== "entry"
    engine.breathe(floats)
    if (floats === ("afloat" in host.dataset)) return
    if (floats) host.dataset.afloat = ""
    else delete host.dataset.afloat
  }

  /** Comes in from the nearest edge, straight to its place. */
  function comeIn(to: Point) {
    out = true
    bringBack()
    if (reduced) {
      arrive()
      engine.place(to.x, to.y)
      follow(to)
      return
    }
    const room = full.size
    const doors = [
      { x: -room, y: to.y, far: to.x }, { x: space.width + room, y: to.y, far: space.width - to.x },
      { x: to.x, y: space.height + room, far: space.height - to.y }, { x: to.x, y: -room, far: to.y },
    ]
    keepIn(-OUTSIDE_PX)
    const door = doors.reduce((a, b) => (b.far < a.far ? b : a))
    engine.place(door.x, door.y, Math.atan2(to.y - door.y, to.x - door.x))
    if (!arriving) follow(door)
    engine.driftTo(to, { hurry: true })
  }

  /** Someone is coming to it: it waits for them where it is, whatever it was doing. */
  function heed() {
    const now = performance.now()
    const free = mode === "idle" && out && !away && !suspended && !view.covered && !arriving
    const comes = free && (now < pressedUntil || isComing(pointer, at(), hit, now, { waiting: heeding, leaving }))
    if (comes) {
      const { x, y } = engine.frame
      // Right on it, there is no side to turn to.
      const beside = pointer && Math.hypot(pointer.x - x, pointer.y - y) > hit * 0.3
      if (!heeding || beside) engine.heed(beside ? pointer : { x: x + Math.cos(engine.frame.angle), y: y + Math.sin(engine.frame.angle) })
      if (!heeding) afloat(false)
    } else if (heeding) {
      engine.heed(null)
      if (mode === "idle") schedule(LOOK_MS)
    }
    heeding = comes
  }
  /** Where the ship is over a star, a control or words, what is under it is what is pressed. Flown, only over the sky. */
  function giveWay() {
    const gives = mode === "idle" || (mode === "flying" && view.kind === "sky")
    const near = pointer && gives && Math.hypot(pointer.x - engine.frame.x, pointer.y - engine.frame.y) <= hit
    const { left, top } = stage.getBoundingClientRect()
    mover.toggleAttribute("data-yields", !!near && beneath(doc, pointer!.x + left, pointer!.y + top) !== null)
  }
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "touch") return
    const { left, top } = stage.getBoundingClientRect()
    pointer = movedHand(pointer, { x: e.clientX - left, y: e.clientY - top }, performance.now())
    if (mode === "flying") return giveWay()
    if (mode !== "idle" && !heeding) return
    heed()
    giveWay()
  }
  const onPointerGone = () => {
    pointer = null
    heed()
    mover.removeAttribute("data-yields")
  }
  const onPressed = () => {
    pressedUntil = performance.now() + PRESSED_MS
    heed()
  }

  /** Finds the calmest place there is now, unless the one it has still is one, and goes there round everything. */
  function settle() {
    const boxes = obstacles()
    const here = at()
    const shown = out && !away
    const over = shown && !arriving && clearance(here, boxes) < (goal?.berth ?? full).radius
    leaving = over
    heed()
    if (heeding) return
    const better = goal ? berths.slice(0, Math.max(berths.indexOf(goal.berth), 0)) : []
    const roomier = better.length > 0 && ++squeezed % ROOM_LOOKS === 0 && better.some((berth) => calmSpot(space, boxes, berth, here) !== null)
    if (!goal || roomier || !isClear(goal.at, boxes, goal.berth, space, KEPT)) {
      goal = null
      for (const berth of berths) {
        const spot =
          start && isClear(start, boxes, berth, space, KEPT) ? start : calmSpot(space, boxes, berth, shown ? here : { x: space.width / 2, y: space.height })
        if (!spot) continue
        goal = { at: spot, berth }
        break
      }
      if (!goal) return putAway()
      start = null
      if (arriving) follow(goal.at)
      resize(goal.berth)
    }
    if (!shown) return comeIn(goal.at)
    if (here.x > DRIFT_EDGE_PX && here.y > DRIFT_EDGE_PX && here.x < space.width - DRIFT_EDGE_PX && here.y < space.height - DRIFT_EDGE_PX) {
      keepIn(DRIFT_EDGE_PX)
    }
    if (still()) return afloat(true)
    afloat(false)
    const way = course(space, boxes, goal.berth, here, goal.at)
    if (way.free) return engine.driftTo(way.stops, { hurry: over })
    // The only way is over something: it is not flown. It leaves, and comes in where it is going.
    engine.show(false)
    comeIn(goal.at)
  }

  // ---- in flight --------------------------------------------------------------------------------------------

  function setNear(next: ShipTarget | null) {
    if (next?.id === near?.id) return
    near = next
    marked?.removeAttribute("data-near")
    marked = next && next.kind !== "portal" && view.kind !== "sky" ? elementOf(next) : null
    marked?.setAttribute("data-near", "")
    const { shipName, cursorLabel } = (next && elementOf(next)?.dataset) ?? {}
    onNear(next && view.kind === "sky" ? next.id : null, shipName ?? cursorLabel ?? null)
  }

  /** Staying on a star is enough for its disc to open; null closes it. */
  function call(star: ShipTarget | null) {
    if (star?.id === called?.id) return
    called?.close()
    called = star && around ? { id: star.id, close: around.open("in", starAt(star.id) ?? middleOf(star)) } : null
  }
  /** Whether where the ship is now takes it somewhere. */
  function judge() {
    clearTimeout(staying)
    staying = undefined
    if (disposed || mode !== "flying" || warping || suspended) return call(null)
    const list = view.kind === "sky" ? sky.targets() : spots
    if (view.kind === "sky") world.stars = starsOf(list)
    // Whatever it happens to come out on was not chosen.
    if (!steered || recoils) {
      world.rests = []
      if (recoils) world.stars = []
      engine.loosen(null, 0)
      call(null)
      return setNear(null)
    }
    const found: Near | null = nearestTarget(list, at())
    setNear(found?.target ?? null)
    const now = performance.now()
    const hit = dwell.update(found, found && goingOn(found.target) ? Infinity : engine.frame.speed, now)
    if (hit) return enter(hit)
    world.rests = restsOf(list)
    if (found && found.target.id !== dwell.left()) engine.loosen(middleOf(found.target), loosening(found, at(), dwell.share(now)))
    else engine.loosen(null, 0)
    const due = dwell.wait()
    call(due !== null && found?.target.kind === "star" ? found.target : null)
    // Holding on it, the ship asks for no frames: the wait is a clock's.
    if (due !== null) staying = setTimeout(judge, Math.max(due - performance.now(), 0) + 4)
  }

  /** Sent to a star, the ship goes right onto it: elsewhere it only holds near where it is sent. */
  function aimed(intent: Steering): Steering {
    const { target } = intent
    if (!target) return { ...intent, exact: false }
    const onto = (view.kind === "sky" ? sky.targets() : spots).find((t) => t.kind !== "entry" && distanceTo(target, t.box) <= t.core + SENT_PX)
    return onto ? { ...intent, target: { x: onto.box.left, y: onto.box.top }, exact: true } : { ...intent, exact: false }
  }
  /** What the ship goes into: the middle of a star, or the line of an entry under it. */
  const middleOf = ({ kind, box }: ShipTarget): Point => {
    const y = (box.top + box.bottom) / 2
    return { x: kind === "entry" ? Math.min(Math.max(engine.frame.x, box.left), box.right) : (box.left + box.right) / 2, y }
  }
  /** Shot from rest, with nobody sending it anywhere. */
  function shooting() {
    if (!pushed() && !hand.target && engine.frame.speed < AT_REST) recoils = true
  }
  /** The hand asks for somewhere past it, so however slowly the ship goes over it, it is not staying. */
  const pushed = () => hand.helm !== null && (hand.helm.thrust !== 0 || hand.helm.turn !== 0)
  const goingOn = ({ box, core }: ShipTarget) => pushed() || (hand.target !== null && distanceTo(hand.target, box) > core + SENT_PX)

  function enter(target: ShipTarget) {
    const el = elementOf(target)
    if (!el) return
    exit = middleOf(target)
    // It may stay closed (a panel, a notice): the ship waits beside it, and does not go in again by itself.
    if (target.kind === "memories") {
      waiting = beside(exit)
      engine.loosen(null, 0)
      engine.steer({ helm: null, target: waiting, exact: true })
    }
    onEntered(target.kind)
    // The same press as anyone's, with everything that comes with it.
    entering = true
    el.click()
    entering = false
  }
  /** Next to the memory star, where neither its panel, in the middle of the screen, nor another star is. */
  function beside(star: Point): Point {
    const [cx, cy] = [space.width / 2, space.height / 2]
    const taken = [{ left: cx - PANEL.width / 2, right: cx + PANEL.width / 2, top: cy - PANEL.height / 2, bottom: cy + PANEL.height / 2 }, ...obstacles()]
    return calmSpot(space, taken, full, star, BESIDE) ?? calmSpot(space, taken.slice(1), full, star, BESIDE) ?? at()
  }

  /** What the visitor asks of the view: pushed, the ship is sent along its nose, or its tail. */
  function asked({ angle }: Readonly<ShipFrame>): Ask {
    if (hand.target) return { move: null, target: exactly ? null : hand.target }
    const thrust = hand.helm?.thrust ?? 0
    const way = hand.helm?.way ?? angle
    return { move: thrust === 0 ? null : { x: Math.cos(way) * thrust, y: Math.sin(way) * thrust }, target: null }
  }

  /** The view goes with its flight: a boosted one is looked further ahead of, and one that a finger flies is kept off the edges. */
  function flownView(frame: Readonly<ShipFrame>, dt: number): Point | null {
    const ahead = viewAhead(frame, space, dt, reduced ? 0 : frame.boost)
    const inside = fingered ? viewInside(frame, space, dt) : null
    if (!ahead || !inside) return ahead ?? inside
    // On an axis it already goes along, that is enough.
    return { x: ahead.x || inside.x, y: ahead.y || inside.y }
  }

  function takeViewAlong(frame: Readonly<ShipFrame>, dt: number) {
    if (view.kind === "sky") {
      const led = hand.target !== null
      const by = led ? edgePan(frame, exactly ? null : hand.target, space, dt) : flownView(frame, dt)
      if (!by) return
      const pan = sky.pan.offset()
      sky.pan.follow({ x: pan.x + by.x, y: pan.y + by.y })
      // Flown, the ship is in the sky and goes along with it. Led, it holds where the hand is, and what it left goes.
      if (led) engine.slide(by.x, by.y)
      else engine.carry(by.x, by.y)
      // The sky goes on under a ship that holds still at the edge.
      engine.setWorld(world)
      return
    }
    if (!page) return
    const pull = askedPull("y", frame, asked(frame), page.top, page.bottom)
    if (pull === 0) return void (owed = 0)
    owed += pull * SCROLL_SPEED * dt
    const whole = Math.trunc(owed)
    owed -= whole
    if (whole !== 0) page.el.scrollTo({ top: page.el.scrollTop + whole, behavior: "instant" })
    const end = pull < 0 ? page.el.scrollTop <= 0 : page.el.scrollTop >= page.el.scrollHeight - page.el.clientHeight - 1
    if (!end) engine.setWorld(world)
  }

  /** Before it is drawn: the view and the ship are of the same moment. */
  function onMove(frame: Readonly<ShipFrame>, dt: number) {
    if (mode === "flying" && !warping && !suspended && !given) takeViewAlong(frame, dt)
  }
  function onFrame(frame: Readonly<ShipFrame>) {
    if (arriving && goal) {
      const left = Math.hypot(frame.x - goal.at.x, frame.y - goal.at.y)
      if (left < goal.berth.size * ROOM_FOR_IT) delete mover.dataset.arriving
      if (left < ARRIVED_PX) arrive()
    }
    if (!arriving) follow(frame)
    if (mode === "idle") heed()
    around?.stirred()
    if (mode !== "flying" || warping || suspended) return
    options.onFlight?.(frame, hand.helm)
    judge()
  }

  /** A star as the screen shows it, also while the sky zooms into it or out of it. */
  const starAt = (id: string | undefined): (() => Point) | null => {
    let last = id === undefined ? undefined : sky.targets().find((t) => t.id === id)
    return last === undefined ? null : () => sky.zoomed(middleOf((last = sky.targets().find((t) => t.id === id) ?? last!)))
  }
  /** Where it comes out on the screen that has just opened, and the way it is going. */
  function entrance(from: ShipView): { point: Spot; angle: number } {
    const middle = { x: space.width / 2, y: space.height / 2 }
    const star = view.kind === "sky" ? starAt(from.star) : null
    let point: Point
    if (star) {
      point = star()
      dwell.leave(from.star!)
    } else {
      const from = { x: space.width * 0.84, y: space.height * 0.46 }
      const boxes = obstacles()
      point = calmSpot(space, boxes, full, from) ?? calmSpot(space, boxes, berths[berths.length - 1], from) ?? from
    }
    return { point: star ?? point, angle: Math.atan2(middle.y - point.y, middle.x - point.x) }
  }

  async function goIn(from: ShipView) {
    warping = within = true
    waiting = null
    setNear(null)
    hand = { helm: null, target: null }
    engine.steer({ ...hand, brake: false })
    // A star that was pressed takes the ship from wherever it is.
    const star = from.kind === "sky" ? starAt(view.star) : null
    const into = star ?? exit ?? at()
    // Out of sight it goes through nothing.
    const shut = engine.frame.visible ? around?.open("in", into) : undefined
    // The disc it was staying on is this one now.
    call(null)
    await engine.enter(into)
    shut?.()
    exit = null
  }
  /** A moment for the way out to open. Whatever interrupts the trip ends it. */
  const tears = () =>
    new Promise<void>((done) => {
      const end = () => {
        clearTimeout(clock)
        tearing = null
        done()
      }
      const clock = setTimeout(end, TEARS_MS)
      tearing = end
    })
  async function travel(from: ShipView) {
    const mine = ++trip
    tearing?.()
    if (!within) await goIn(from)
    if (mine !== trip || disposed) return
    measure()
    const { point, angle } = entrance(from)
    steered = false
    const shut = around?.open("out", point)
    if (shut) await tears()
    // Covered meanwhile, it is still inside: it comes out when that goes.
    if (mine !== trip || disposed || view.covered) return shut?.()
    within = false
    out = true
    bringBack()
    follow(typeof point === "function" ? point() : point)
    await engine.leave(point, angle)
    shut?.()
    if (mine !== trip || disposed) return
    warping = false
    goOn()
    readSpots()
    judge()
  }
  /** The keys still down after a crossing or a dialog go on flying it. */
  function goOn() {
    const helm = controls?.helm() ?? IDLE_HELM
    hand = { helm, target: null }
    engine.steer({ helm, target: null, brake: false })
  }

  // ---- the clock --------------------------------------------------------------------------------------------

  function look() {
    timer = undefined
    if (disposed || view.covered) return
    schedule(view.kind === "entry" ? LOOK_READING_MS : LOOK_MS)
    if (doc.hidden) return
    measure()
    const open = dialogs()
    if (open.length > 0 || stage.querySelector(AWAY_IN_MEMORIES)) {
      if (!suspended) {
        suspended = true
        clearTimeout(staying)
        call(null)
        engine.fire(false)
        if (mode === "flying" && !waiting) {
          engine.loosen(null, 0)
          engine.steer({ helm: null, target: null, brake: true })
        }
      }
      // What the visitor is asked now comes first: the ship stays behind it, or goes if it is in the way.
      const spot = goal?.at ?? waiting ?? at()
      const radius = (goal?.berth ?? full).radius
      if (out && !away && open.some((r) => clearance(spot, [r]) < radius)) {
        engine.show(false)
        hide(true)
      }
      return
    }
    if (suspended) {
      suspended = false
      if (mode === "flying" && !warping && !waiting) goOn()
      waiting = null
      // It was not flown meanwhile: what it is on now was not chosen.
      steered = false
      if (!warping && !away && out) {
        engine.show(true)
        hide(false)
      }
    }
    if (mode === "idle") settle()
    else if (mode === "flying" && !warping) {
      giveWay()
      readSpots()
      judge()
    }
  }
  function schedule(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(look, ms)
  }

  const onScroll = () => {
    if (mode === "flying" && !warping && view.kind !== "sky") readSpots()
  }
  const onResize = () => schedule(FIRST_LOOK_MS)
  // Out of sight for lack of room, it is still in the tab order: there it shows itself.
  const onFocus = () => {
    if (!away || view.covered) return
    const { x, y } = dock()
    engine.place(x, y)
    hide(false)
  }
  const onBlur = () => {
    if (away && mode === "idle") schedule(0)
  }
  stage.addEventListener("scroll", onScroll, { capture: true, passive: true })
  window.addEventListener("resize", onResize)
  mover.addEventListener("focusin", onFocus)
  mover.addEventListener("focusout", onBlur)
  mover.addEventListener("pointerdown", onPressed)
  window.addEventListener("pointermove", onPointer, { capture: true, passive: true })
  doc.documentElement.addEventListener("mouseleave", onPointerGone)

  measure()
  lookOut()
  engine.setSimple(slow)
  engine.show(false)
  if (start) {
    mover.dataset.arriving = ""
    follow(start)
  }
  if (!view.covered) schedule(0)

  /** Taken from its cabin it flies from there, unless that is over something: then from the nearest place that is not. */
  function landing(from: Point): Point {
    const boxes = obstacles()
    return isClear(from, boxes, full, space, 0) ? from : (calmSpot(space, boxes, full, from, BESIDE) ?? from)
  }

  function release() {
    if (mode !== "flying") return
    controls?.detach()
    controls = null
    clearTimeout(staying)
    delete stage.dataset.piloting
    delete stage.dataset.led
    setNear(null)
    trip++
    tearing?.()
    call(null)
    around?.close()
    engine.release()
    keepIn(DRIFT_EDGE_PX)
    mode = "idle"
    goal = null
    if (warping || !engine.frame.visible) {
      engine.show(false)
      out = false
    }
    warping = within = false
    waiting = null
    // It glides to a stop before it goes looking for a place.
    schedule(LOOK_MS * 2)
  }

  return {
    setView(next) {
      const from = view
      if (next.id === from.id && next.covered === from.covered) return
      view = next
      lookOut()
      arrive()
      if (next.id !== from.id) {
        read = createBoxReader(stage)
        spots = []
        page = null
        goal = null
        if (mode === "cabin") {
          mode = "idle"
          engine.present(null)
        }
      }
      if (next.covered) {
        clearTimeout(timer)
        clearTimeout(staying)
        afloat(false)
        if (mode === "flying" && next.id !== from.id) {
          trip++
          before = from
          void goIn(from)
        } else {
          engine.show(false)
          around?.clear()
          out = false
        }
        return
      }
      if (mode === "flying") void travel(from.covered && before ? before : from)
      schedule(FIRST_LOOK_MS)
    },
    setReduced(next) {
      reduced = next
      engine.setReduced(next)
      around?.setReduced(next)
      afloat(still() && mode === "idle")
    },
    setSlow(next) {
      slow = next
      engine.setSimple(next)
      around?.setSlow(next)
      afloat(still() && mode === "idle")
    },
    setShip: (id) => engine.setShip(id),
    setPaint: (id) => engine.setPaint(id),
    setTrail: (id) => engine.setTrail(id),
    setAura(id) {
      if (id === aura) return
      aura = id
      engine.setAura(id)
      berths = berthsFor(space, AURAS[aura].reach)
      full = berths[0]
      // Where it is may be too tight for it now: it is seen the next time it looks around.
      if (goal) goal = { at: goal.at, berth: full }
      resize(full)
    },
    take(unasked = false) {
      if (mode === "flying") return true
      if (view.covered) return false
      measure()
      // It is over something that has just come, and on its way out of there.
      if (unasked && out && !away && !arriving && clearance(at(), obstacles()) < (goal?.berth ?? full).radius * 0.8) return false
      const inCabin = mode === "cabin"
      mode = "flying"
      const waited = arriving ? (goal?.at ?? start) : null
      arrive()
      goal = null
      afloat(false)
      resize(full)
      // From its cabin it takes off right there, wherever it was in the sky.
      if (!inCabin && (!out || away || waited)) {
        const p = waited ?? calmSpot(space, obstacles(), full, dock()) ?? dock()
        engine.place(p.x, p.y)
        follow(p)
      }
      out = true
      bringBack()
      heeding = false
      mover.removeAttribute("data-yields")
      engine.show(true)
      keepIn(FLIGHT_EDGE_PX)
      engine.take(inCabin && shownAt ? landing(shownAt) : undefined)
      follow(at())
      stage.dataset.piloting = ""
      // The reticle is only a mark while the mouse leads; otherwise it is the pointer it always was.
      if (followsMouse()) stage.dataset.led = ""
      steered = !unasked
      given = unasked
      recoils = false
      fingered = false
      // What was selected would have the keys, the menu and the eye.
      doc.getSelection()?.removeAllRanges()
      hand = { helm: IDLE_HELM, target: null }
      // What the cabin had behind it was not chosen either.
      const behind = inCabin && view.kind === "sky" ? nearestTarget(sky.targets(), at()) : null
      if (behind) dwell.leave(behind.target.id)
      world.rests = []
      controls = attachHand({
        stage,
        steer: (intent) => {
          if (warping || suspended) return
          waiting = null
          // What it does not say stays as it was: the mouse going away does not let go of a key.
          hand = { helm: intent.helm === undefined ? hand.helm : intent.helm, target: intent.target === undefined ? hand.target : intent.target }
          if (pushed() || hand.target) recoils = false
          const steering = aimed(intent)
          exactly = steering.exact === true
          engine.steer(steering)
        },
        fire: (on) => {
          if (suspended) return
          if (on) shooting()
          engine.fire(on)
        },
        shootAt: (point) => {
          if (warping || suspended) return
          shooting()
          engine.shootAt(point)
        },
        stick: (at) => {
          if (options.stick) drawStick(options.stick, at)
        },
        followsMouse,
        explains: () => "explained" in stage.dataset,
        touched: (by) => {
          steered = true
          given = false
          fingered = by === "pointer"
          if (stage.dataset.piloting !== by) stage.dataset.piloting = by
        },
        letGo: onLetGo,
        enter: () => {
          if (warping) return false
          recoils = false
          if (!near) judge()
          if (!near) return false
          enter(near)
          return true
        },
        entering: () => entering,
      })
      readSpots()
      judge()
      return true
    },
    release,
    cabin(bay) {
      if (!bay) {
        if (mode !== "cabin") return
        mode = "idle"
        engine.present(null)
        schedule(BACK_MS)
        return
      }
      shownAt = { x: bay.x, y: bay.y }
      if (mode !== "cabin") {
        measure()
        release()
        heeding = false
        mode = "cabin"
        afloat(false)
        if (!out || away) {
          // It was out of sight: it comes from where its button is.
          const from = goal?.at ?? start ?? dock()
          arrive()
          goal = null
          engine.place(from.x, from.y)
          follow(from)
        } else if (arriving) {
          // On its way in, it comes from where it is.
          arrive()
          follow(at())
        }
        out = true
        bringBack()
        engine.show(true)
      }
      engine.present(bay)
    },
    clearOf(places) {
      const boxes = obstacles()
      const free = (place: Box) =>
        distanceTo(at(), place) >= full.radius && boxes.every((b) => b.left >= place.right || b.right <= place.left || b.top >= place.bottom || b.bottom <= place.top)
      return places.findIndex(free)
    },
    nearestRock: () => around?.nearestRock() ?? null,
    labelSide(width, height, anyway = false) {
      if (!anyway && (mode !== "idle" || away || !out || !still())) return null
      const boxes = obstacles()
      const { x, y } = at()
      const gap = full.radius + 6
      const sides: [LabelSide, number, number][] = [
        ["above", x - width / 2, y - gap - height], ["below", x - width / 2, y + gap], ["right", x + gap, y - height / 2], ["left", x - gap - width, y - height / 2],
      ]
      const fits = ([, left, top]: [LabelSide, number, number]) =>
        left >= 8 && top >= 8 && left + width <= space.width - 8 && top + height <= space.height - 8
      const free = ([, left, top]: [LabelSide, number, number]) =>
        boxes.every((b) => b.left >= left + width || b.right <= left || b.top >= top + height || b.bottom <= top)
      const seen = sides.filter(fits)
      return (seen.find(free) ?? (anyway ? (seen[0] ?? sides[0]) : undefined))?.[0] ?? null
    },
    dispose() {
      if (disposed) return
      disposed = true
      arrive()
      trip++
      tearing?.()
      clearTimeout(timer)
      clearTimeout(staying)
      controls?.detach()
      delete stage.dataset.piloting
      delete stage.dataset.led
      marked?.removeAttribute("data-near")
      stage.removeEventListener("scroll", onScroll, { capture: true })
      window.removeEventListener("resize", onResize)
      mover.removeEventListener("focusin", onFocus)
      mover.removeEventListener("focusout", onBlur)
      mover.removeEventListener("pointerdown", onPressed)
      window.removeEventListener("pointermove", onPointer, { capture: true })
      doc.documentElement.removeEventListener("mouseleave", onPointerGone)
      media()
      around?.dispose()
      engine.dispose()
    },
  }
}

/** Whether any audio or video of the page is being heard: the ship is silent meanwhile. */
function listenToMedia(doc: Document, heard: (on: boolean) => void): () => void {
  const playing = new Set<HTMLMediaElement>()
  let on = false
  let clock: ReturnType<typeof setTimeout> | undefined
  const tell = () => {
    for (const media of playing) if (media.paused || media.ended || !media.isConnected) playing.delete(media)
    clearTimeout(clock)
    // A player that goes away with its page never says that it stopped.
    if (playing.size > 0) clock = setTimeout(tell, 500)
    if (on === playing.size > 0) return
    on = playing.size > 0
    heard(on)
  }
  const onPlay = (e: Event) => {
    if (e.target instanceof HTMLMediaElement) playing.add(e.target)
    tell()
  }
  doc.addEventListener("play", onPlay, true)
  doc.addEventListener("pause", tell, true)
  doc.addEventListener("ended", tell, true)
  return () => {
    clearTimeout(clock)
    doc.removeEventListener("play", onPlay, true)
    doc.removeEventListener("pause", tell, true)
    doc.removeEventListener("ended", tell, true)
  }
}
