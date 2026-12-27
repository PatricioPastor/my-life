import { createLooseCells, type LooseCells } from "./crossing/loose-cells"
import {
  between, createStepper, IDLE_HELM, isStill, kick, NO_INTENT, restAt, shortest, STEP_S, stepFlight,
  type FlightEvent, type Intent, type Point, type World,
} from "./flight/flight"
import { createPool } from "./particles/particles"
import { createChance, createTrail, type Nozzle } from "./particles/emitters"
import { createParticleLayer } from "./particles/particle-layer"
import { chosenShip } from "./remembered"
import { SHIPS, type ShipId } from "./ships/catalog"
import { shipModel } from "./ships/models"
import { createTrigger, GUNS } from "./shots/gun"
import { createShots, type Range } from "./shots/shots"
import { headingFor, project, viewMatrix } from "./solid/projection"
import { createShipPainter, shipSheet, type ShipPainter } from "./solid/ship-painter"
import type { GlyphSheet } from "./solid/glyph-sheet"
import { createShipSound, type ShipSound } from "./sound/ship-sound"

export type ShipEvent = FlightEvent

/** The ship right now, in px of its host. The same object on every frame. */
export interface ShipFrame {
  x: number
  y: number
  vx: number
  vy: number
  speed: number
  /** Direction of the nose on the screen. */
  angle: number
  visible: boolean
  /** The star it is within reach of, and how near: 0 at the rim, 1 on it. */
  near: { id: string; share: number } | null
  particles: number
  /** Characters of the ship that are away from it, on their way into something or back. */
  loose: number
}

export interface ShipOptions {
  ship?: ShipId
  /** Length in CSS px. */
  size?: number
  /** Less motion: it appears where it belongs, and leaves no trail. */
  reduced?: boolean
  sound?: ShipSound
  /** What there is to shoot at. Without it a shot only stirs some dust. */
  range?: Range
  onFrame?: (frame: Readonly<ShipFrame>) => void
  onEvent?: (event: ShipEvent) => void
}

export interface ShipEngine {
  readonly frame: Readonly<ShipFrame>
  /** Another ship in the same place, announced in its own voice: call it from the gesture that chose it. */
  setShip(id: ShipId): void
  setSize(size: number): void
  setWorld(world: World): void
  setReduced(reduced: boolean): void
  /** There, at once and at rest. */
  place(x: number, y: number, angle?: number): void
  /** The visitor takes the controls, or gives them back. `take` starts the sound, so call it from their gesture. */
  take(): void
  release(): void
  /** What the visitor's hand is doing. Ignored until they have the controls. */
  steer(intent: Partial<Omit<Intent, "pace">>): void
  /** Goes there on its own, slowly (or to `hurry` out of the way), one stop after another; null stops it where it is. */
  driftTo(way: Point | readonly Point[] | null, options?: { hurry?: boolean; face?: number }): void
  /** Puts it away, or brings it back where it was. */
  show(on: boolean): void
  /** Coarser turns and a shorter trail, for a slow device. It also finds out by itself. */
  setSimple(on: boolean): void
  /** The trigger: a press is a shot, and held it goes on in short bursts. Only while the visitor has the controls. */
  fire(on: boolean): void
  /** One shot toward a point: it turns there, and the shot leaves almost at once. */
  shootAt(point: Point): void
  /** It is beside something it may go into: it starts to come apart toward it, `amount` (0 to 1) of the way. Null: whole again. */
  loosen(toward: Point | null, amount: number): void
  /** The sky moved under it: what it left there goes along. */
  slide(dx: number, dy: number): void
  /** Comes apart into a point and disappears. The place can open at once: nothing has to wait for the promise. */
  enter(point: Point): Promise<void>
  /** Comes out of a point, putting itself together, along an angle. */
  leave(point: Point, angle?: number): Promise<void>
  /** Silent while an entry's audio plays. */
  hush(on: boolean): void
  dispose(): void
}

/** On its own it uses this share of its speed. */
const DRIFT_PACE = 0.3
const HURRY_PACE = 0.8
/** This near a stop of its route it turns to the next one. */
const STOP_PX = 26
const ENTER_S = 0.45
const LEAVE_S = 0.45
/** With less motion it only fades. */
const FADE_S = 0.16
/** Going in, what is left of it moves this far at most: its characters do the rest of the way. */
const LUNGE_PX = 60
const POOL = 360
/** Asked to shoot at a point, it turns to it for this long at most before the shot leaves, and a little more after. */
const AIM_S = 0.2
const AIMED = 0.18
const AFTER_AIM_S = 0.5
/** With less motion a shot gets this share of the way. */
const SHORT_SHOT = 0.55
/**
 * The ship moves on every frame, but its characters are chosen again at most this often: more pictures of a turn only
 * shimmer, and cost twice.
 */
const PICTURE_MS = 28
/** Frames slower than this, for this many in a row, make the ship simpler. */
const SLOW_S = 1 / 38
const SLOW_FRAMES = 45

interface Warp {
  way: "in" | "out"
  from: Point
  to: Point
  /** The nose at the start, and how far it still has to turn. */
  angle: number
  turn: number
  age: number
  length: number
  /** Only fades, where it is. */
  fades: boolean
  done: () => void
}

/** The ship inside `host`, an element that covers the area it flies over. Two canvases are added to it. */
export function createShip(host: HTMLElement, options: ShipOptions = {}): ShipEngine {
  const doc = host.ownerDocument
  const { onFrame, onEvent, range, sound = createShipSound() } = options
  let id = options.ship ?? chosenShip()
  let size = options.size ?? 108
  let reduced = options.reduced ?? false

  const layer = () => {
    const canvas = doc.createElement("canvas")
    canvas.className = "ship-layer"
    canvas.setAttribute("aria-hidden", "true")
    return canvas
  }
  const [hull, trailCanvas] = [layer(), layer()]
  // The trail goes under the hull.
  host.append(trailCanvas, hull)
  hull.dataset.part = "ship"
  hull.style.visibility = "hidden"

  const pool = createPool(POOL)
  const trail = createTrail(pool)
  const particles = createParticleLayer(trailCanvas)
  const shots = createShots(pool, createChance(11))
  const trigger = createTrigger()
  const flying = [pool, shots]
  const stepper = createStepper()

  let world: World = { bounds: { left: 0, top: 0, right: host.clientWidth, bottom: host.clientHeight }, stars: [] }
  const state = restAt(host.clientWidth / 2, host.clientHeight / 2)
  const before = { ...state }
  const shown = { ...state }
  let piloted = false
  let hand: Intent = NO_INTENT
  let drift: readonly Point[] = []
  let pace = DRIFT_PACE
  let face: number | undefined
  let warp: Warp | null = null
  /** A shot asked for at a point, and for how long it still turns there. */
  let aim: { at: Point; left: number; shot: boolean } | null = null
  let visible = false
  let dpr = 1
  let sheet: GlyphSheet | null = null
  let painter: ShipPainter | null = null
  let loose: LooseCells | null = null
  /** The ship's characters without their ground, for those that are away from it: made the first time one is. */
  let looseSheet: GlyphSheet | null = null
  let raf = 0
  let last: number | null = null
  /** When its characters were last chosen while flying. */
  let picturedAt = -Infinity
  let slow = 0
  let simple = false
  let disposed = false
  const events: FlightEvent[] = []
  const nozzles: Nozzle[] = []
  const frame: ShipFrame = { x: state.x, y: state.y, vx: 0, vy: 0, speed: 0, angle: state.angle, visible, near: null, particles: 0, loose: 0 }
  const away = {
    get alive() {
      return loose?.away ?? 0
    },
    each: (draw: (x: number, y: number, glyph: number, tone: number) => void) => loose?.each(shown, draw),
  }

  function intent(): Intent {
    if (aim) return { ...NO_INTENT, helm: { thrust: 0, turn: Math.min(Math.max(offAim(aim.at) * 5, -1), 1) } }
    if (piloted) return hand
    return drift.length > 0 ? { ...NO_INTENT, target: drift[0], pace, exact: true, face: drift.length === 1 ? face : undefined } : NO_INTENT
  }
  const offAim = ({ x, y }: Point) => shortest(state.angle, Math.atan2(y - state.y, x - state.x))
  const poseOf = (s: typeof state) => ({ heading: headingFor(Math.cos(s.angle), Math.sin(s.angle)), pitch: s.pitch, roll: s.roll })

  function rebuild() {
    painter = sheet && createShipPainter(hull, sheet, shipModel(id), size)
    painter?.setCoarse(simple)
    loose = painter && createLooseCells(painter.cells, painter.frame)
    looseSheet = null
  }
  function measure() {
    dpr = Math.min(window.devicePixelRatio || 1, 3)
    if (sheet?.dpr !== dpr) {
      sheet = shipSheet(doc, size, dpr)
      rebuild()
    }
    particles.resize(host.clientWidth, host.clientHeight, dpr, size)
    render()
  }

  /** Where the engines are now, relative to the ship, and which way they blow. */
  function aimNozzles() {
    const matrix = viewMatrix(poseOf(shown))
    const { engines } = shipModel(id)
    const unit = size / 2
    nozzles.length = 0
    for (const [x, y, z] of engines) {
      const mouth = project(matrix, [x, y, z])
      const behind = project(matrix, [x - 0.5, y, z])
      nozzles.push({ x: mouth.x * unit, y: mouth.y * unit, dx: (behind.x - mouth.x) * 2, dy: (behind.y - mouth.y) * 2 })
    }
  }

  function step() {
    Object.assign(before, state)
    if (warp) stepWarp(warp)
    else {
      while (!piloted && drift.length > 1 && Math.hypot(drift[0].x - state.x, drift[0].y - state.y) < STOP_PX) drift = drift.slice(1)
      stepFlight(state, intent(), world, SHIPS[id].handling, events)
      if (!reduced && piloted && visible) {
        trail.step(STEP_S, state, nozzles, size)
      }
      if (piloted && visible) stepGun()
      if (loose?.busy) loose.step(STEP_S, state)
    }
    shots.step(STEP_S)
    const speed = Math.hypot(state.vx, state.vy) / SHIPS[id].handling.maxSpeed
    pool.step(STEP_S, visible ? { x: state.x, y: state.y, speed: Math.min(speed, 1) } : null)
    for (const event of events) {
      if (piloted) {
        sound.play(event.type, event.strength)
        if (!reduced) {
          if (event.type === "bump") trail.bump(event.x, event.y, event.nx, event.ny, event.strength)
          else trail.brake(state, event.strength, size)
        }
        onEvent?.(event)
      }
    }
    events.length = 0
  }

  function stepGun() {
    if (trigger.step(STEP_S, GUNS[id])) shoot(null)
    if (!aim) return
    aim.left -= STEP_S
    const off = Math.abs(offAim(aim.at))
    if (!aim.shot && (off < AIMED || aim.left <= 0)) {
      aim.shot = true
      aim.left = AFTER_AIM_S
      shoot(aim.at)
    } else if (aim.shot && (off < AIMED / 2 || aim.left <= 0)) aim = null
  }

  /** From the nose and along it, or to a point the nose may not have got to yet. */
  function shoot(to: Point | null) {
    const gun = GUNS[id]
    const unit = size / 2
    const tip = project(viewMatrix(poseOf(state)), shipModel(id).nose)
    let from = { x: state.x + tip.x * unit, y: state.y + tip.y * unit }
    let [dx, dy] = [Math.cos(state.angle), Math.sin(state.angle)]
    if (to) {
      const [tx, ty] = [to.x - state.x, to.y - state.y]
      const distance = Math.hypot(tx, ty) || 1
      if (Math.abs(offAim(to)) > AIMED * 2) from = { x: state.x + (tx / distance) * unit, y: state.y + (ty / distance) * unit }
      // Right on the ship there is no way to it: it goes where the nose points.
      if (distance > unit) {
        const left = Math.hypot(to.x - from.x, to.y - from.y) || 1
        ;[dx, dy] = [(to.x - from.x) / left, (to.y - from.y) / left]
      }
    }
    const reach = reduced ? gun.speed * gun.life * SHORT_SHOT : undefined
    const ring: Range | null = range
      ? {
          bells: range.bells,
          part: range.part,
          rang(bell) {
            sound.ring(range.bells().findIndex((b) => b.id === bell.id))
            range.rang(bell)
          },
        }
      : null
    for (const side of gun.twin > 0 ? [-1, 1] : [0]) {
      const aside = side * gun.twin * size
      const muzzle = { x: from.x - dy * aside, y: from.y + dx * aside, dx, dy, vx: state.vx, vy: state.vy }
      // Two at once open one way through the dust.
      shots.fire(gun, muzzle, ring && side > 0 ? { ...ring, part: () => [] } : ring, reach)
      if (!reduced) trail.muzzle(state, muzzle.x, muzzle.y, dx, dy)
    }
    if (!reduced) kick(state, -dx * gun.recoil, -dy * gun.recoil, SHIPS[id].handling)
    sound.play("shot", 0.8)
  }

  function stepWarp(w: Warp) {
    w.age += STEP_S
    const share = Math.min(w.age / w.length, 1)
    if (!w.fades) {
      const [dx, dy] = [w.to.x - w.from.x, w.to.y - w.from.y]
      const eased = w.way === "in" ? share * share * Math.min(LUNGE_PX / Math.max(Math.hypot(dx, dy), 1), 1) : 1 - (1 - share) ** 3
      state.x = w.from.x + dx * eased
      state.y = w.from.y + dy * eased
    }
    state.thrust = w.way === "in" || w.fades ? 0 : 1 - share
    const turned = w.fades ? 0 : Math.min(share * 2, 1)
    state.angle = w.angle + w.turn * turned * (2 - turned)
    if (share < 1) return
    warp = null
    if (w.way === "in") {
      visible = false
      loose?.clear()
    } else if (!w.fades) kick(state, Math.cos(state.angle) * 150, Math.sin(state.angle) * 150, SHIPS[id].handling)
    w.done()
  }

  /** Puts the last step on the screen. `now` is the frame's time; without it the ship is drawn whatever came before. */
  function render(now?: number) {
    hull.style.visibility = visible ? "visible" : "hidden"
    if (visible && painter) {
      if (now === undefined || now - picturedAt >= PICTURE_MS) {
        // In reverse the engines only glow.
        if (painter.draw(poseOf(shown), shown.thrust < 0 ? 0.2 : shown.thrust) && now !== undefined) picturedAt = now
      }
      const share = warp ? Math.min(warp.age / warp.length, 1) : 1
      const opacity = warp?.fades ? (warp.way === "in" ? 1 - share : share) : 1
      hull.style.opacity = String(Math.round(opacity * 100) / 100)
      if (warp && !warp.fades) loose?.cross(warp.way === "in" ? warp.to : warp.from, warp.way, share)
      painter.hold(loose && loose.away > 0 ? loose.held : null)
      const { width, height } = painter.frame
      // On whole device pixels, or the characters would blur while it glides.
      const snap = (v: number) => Math.round(v * dpr) / dpr
      hull.style.transform = `translate3d(${snap(shown.x - width / 2)}px, ${snap(shown.y - height / 2)}px, 0)`
    }
    if (away.alive > 0) looseSheet ??= shipSheet(doc, size, dpr, true)
    particles.draw(flying, visible ? away : undefined, looseSheet)
    report()
  }

  function report() {
    frame.x = shown.x
    frame.y = shown.y
    frame.vx = state.vx
    frame.vy = state.vy
    frame.speed = Math.hypot(state.vx, state.vy)
    frame.angle = shown.angle
    frame.visible = visible
    frame.particles = pool.alive
    frame.loose = away.alive
    frame.near = null
    for (const star of world.stars) {
      const share = 1 - Math.hypot(star.x - shown.x, star.y - shown.y) / star.radius
      if (share > 0 && share > (frame.near?.share ?? 0)) frame.near = { id: star.id, share }
    }
  }

  function tick(now: number) {
    raf = 0
    const elapsed = last === null ? 1 / 60 : (now - last) / 1000
    last = now
    watchPace(elapsed)
    aimNozzles()
    const share = stepper.advance(elapsed, step)
    between(before, state, share, shown)
    render(now)
    if (piloted) {
      sound.update({
        thrust: Math.abs(state.thrust), speed: Math.min(frame.speed / SHIPS[id].handling.maxSpeed, 1), near: frame.near?.share ?? 0,
      })
    }
    onFrame?.(frame)
    const playing = pool.alive > 0 || shots.alive > 0 || (piloted && visible && (trigger.busy || aim !== null))
    if (warp || playing || loose?.busy || (visible && !isStill(state, intent()))) wake()
    else rest()
  }
  function wake() {
    if (raf || disposed || doc.hidden) return
    raf = requestAnimationFrame(tick)
  }
  /** Nothing moves: the last step is what is shown, and no more frames are asked for. */
  function rest() {
    last = null
    stepper.reset()
    Object.assign(shown, state)
    Object.assign(before, state)
    render()
  }

  /** The ship is the first thing to get simpler when a device cannot keep up. */
  function watchPace(elapsed: number) {
    if (simple) return
    slow = elapsed > SLOW_S && elapsed < 0.5 ? slow + 1 : Math.max(slow - 2, 0)
    if (slow >= SLOW_FRAMES) simplify(true)
  }
  function simplify(on: boolean) {
    if (on === simple) return
    simple = on
    slow = 0
    painter?.setCoarse(on)
    trail.setDensity(on ? 0.45 : 1)
  }

  const onVisibility = () => {
    if (doc.hidden) {
      cancelAnimationFrame(raf)
      raf = 0
      last = null
    } else wake()
  }
  doc.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("resize", measure)
  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null
  resized?.observe(host)
  measure()

  /** At once, at rest, with nothing between two steps. */
  function put(x: number, y: number, angle: number) {
    Object.assign(state, restAt(x, y, angle))
    Object.assign(before, state)
    Object.assign(shown, state)
  }
  function endWarp() {
    const ended = warp
    warp = null
    ended?.done()
  }
  /** Through a portal, one way or the other: drawn at once, and told when it is done. */
  function cross(through: Pick<Warp, "way" | "from" | "to" | "angle" | "turn">): Promise<void> {
    return new Promise((done) => {
      const length = reduced ? FADE_S : through.way === "in" ? ENTER_S : LEAVE_S
      warp = { ...through, age: 0, length, fades: reduced, done }
      render()
      wake()
    })
  }
  /** What is under way stops, and the ship is whole. */
  function settleDown() {
    trigger.hold(false)
    aim = null
    loose?.clear()
  }

  return {
    frame,
    setShip(next) {
      if (next === id) return
      id = next
      rebuild()
      render()
      if (piloted) sound.start(SHIPS[id].timbre)
      sound.choose(SHIPS[id].timbre)
    },
    setSize(next) {
      if (next === size) return
      size = next
      sheet = shipSheet(doc, size, dpr)
      particles.resize(host.clientWidth, host.clientHeight, dpr, size)
      rebuild()
      render()
    },
    setWorld(next) {
      world = next
      wake()
    },
    setReduced(next) {
      reduced = next
      if (reduced) {
        pool.clear()
        loose?.clear()
      }
      wake()
    },
    place(x, y, angle = state.angle) {
      endWarp()
      drift = []
      put(x, y, angle)
      visible = true
      render()
    },
    take() {
      if (piloted) return
      piloted = true
      drift = []
      hand = { ...NO_INTENT, helm: IDLE_HELM }
      sound.start(SHIPS[id].timbre)
      wake()
    },
    release() {
      if (!piloted) return
      piloted = false
      hand = NO_INTENT
      trigger.hold(false)
      aim = null
      loose?.pull(null, 0)
      sound.stop()
      wake()
    },
    steer(next) {
      if (!piloted) return
      hand = { ...hand, ...next, pace: 1 }
      // It is led to a place or flown, never both.
      if (next.target) hand.helm = null
      else if (next.helm) hand.target = null
      if (next.target || next.helm?.thrust || next.helm?.turn) aim = null
      // Let go beside something, it has to be brought in, however still it is.
      if (next.helm || !isStill(state, hand) || (hand.target && Math.hypot(hand.target.x - state.x, hand.target.y - state.y) > 20)) wake()
    },
    driftTo(way, { hurry = false, face: nose } = {}) {
      if (piloted) return
      drift = way === null ? [] : "x" in way ? [way] : way
      face = nose
      pace = hurry ? HURRY_PACE : DRIFT_PACE
      const last = drift[drift.length - 1]
      if (last && reduced) {
        put(last.x, last.y, nose ?? state.angle)
        render()
        onFrame?.(frame)
      } else wake()
    },
    show(on) {
      if (on === visible) return
      endWarp()
      visible = on
      if (!on) {
        pool.clear()
        shots.clear()
        settleDown()
      }
      render()
    },
    setSimple: simplify,
    fire(on) {
      trigger.hold(on && piloted && visible && !warp)
      if (trigger.busy) wake()
    },
    shootAt(at) {
      if (!piloted || !visible || warp) return
      aim = { at, left: AIM_S, shot: false }
      wake()
    },
    loosen(toward, amount) {
      if (reduced || warp || !visible) return
      loose?.pull(toward, amount)
      if (loose?.busy) wake()
    },
    slide(dx, dy) {
      pool.slide(dx, dy)
      shots.slide(dx, dy)
    },
    enter(point) {
      endWarp()
      drift = []
      trigger.hold(false)
      aim = null
      sound.play("enter", 1)
      if (!visible) {
        put(point.x, point.y, state.angle)
        render()
        return Promise.resolve()
      }
      const [dx, dy] = [point.x - state.x, point.y - state.y]
      const distance = Math.hypot(dx, dy)
      const off = Math.atan2(dy, dx) - state.angle
      // Already on it, there is nothing to turn toward.
      const turn = distance > 24 ? Math.atan2(Math.sin(off), Math.cos(off)) : 0
      state.vx = state.vy = state.turn = 0
      return cross({ way: "in", from: { x: state.x, y: state.y }, to: point, angle: state.angle, turn })
    },
    leave(point, angle = state.angle) {
      endWarp()
      settleDown()
      sound.play("leave", 1)
      put(point.x, point.y, angle)
      visible = true
      const reach = size * 0.7
      const to = { x: point.x + Math.cos(angle) * reach, y: point.y + Math.sin(angle) * reach }
      return cross({ way: "out", from: { ...point }, to, angle, turn: 0 })
    },
    hush: (on) => sound.hush(on),
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(raf)
      raf = 0
      endWarp()
      doc.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("resize", measure)
      resized?.disconnect()
      particles.dispose()
      hull.width = hull.height = 0
      if (sheet) sheet.canvas.width = 0
      if (looseSheet) looseSheet.canvas.width = 0
      hull.remove()
      trailCanvas.remove()
      sound.dispose()
    },
  }
}
