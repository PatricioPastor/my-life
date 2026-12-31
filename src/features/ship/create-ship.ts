import { createAuraLayer } from "./aura/aura-layer"
import type { Weather } from "./aura/aura"
import { createLooseCells, type LooseCells } from "./crossing/loose-cells"
import {
  between, createStepper, IDLE_HELM, isStill, kick, NO_INTENT, restAt, shortest, STEP_S, stepFlight,
  type FlightEvent, type Intent, type Point, type World,
} from "./flight/flight"
import type { AuraId } from "./looks/auras"
import type { PaintId } from "./looks/paints"
import { flameOf, type TrailId } from "./looks/trails"
import { createPool } from "./particles/particles"
import { createChance, createTrail, type Nozzle } from "./particles/emitters"
import { createParticleLayer } from "./particles/particle-layer"
import { chosenAura, chosenPaint, chosenShip, chosenTrail } from "./remembered"
import { SHIPS, type ShipId } from "./ships/catalog"
import { shipModel } from "./ships/models"
import { createTrigger, GUNS } from "./shots/gun"
import { createShots, type Range } from "./shots/shots"
import { angleFor, headingFor, project, viewMatrix } from "./solid/projection"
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
  /** How much of the boost there is, 0 to 1. */
  boost: number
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
  paint?: PaintId
  aura?: AuraId
  trail?: TrailId
  /** Length in CSS px. */
  size?: number
  /** Less motion: it appears where it belongs, and leaves no trail. */
  reduced?: boolean
  sound?: ShipSound
  /** What there is to shoot at. Without it a shot only stirs some dust. */
  range?: Range
  onFrame?: (frame: Readonly<ShipFrame>) => void
  /** It has moved and is about to be drawn, `dt` seconds after the last time: when the view may go along with it. */
  onMove?: (frame: Readonly<ShipFrame>, dt: number) => void
  onEvent?: (event: ShipEvent) => void
}

export type Spot = Point | (() => Point)
const live = (spot: Spot) => (typeof spot === "function" ? spot : () => spot)

/** Where it is shown close, and how large. */
export interface Bay extends Point {
  size: number
}

export interface ShipEngine {
  readonly frame: Readonly<ShipFrame>
  /** Another ship in the same place, announced in its own voice: call it from the gesture that chose it. */
  setShip(id: ShipId): void
  /** The hull's colours, and with them those of a trail that goes with the paint. */
  setPaint(id: PaintId): void
  /** What the engines blow, and with it the colours of the shots, the sparks, the aura and what it leaves as it comes apart. */
  setTrail(id: TrailId): void
  setAura(id: AuraId): void
  /** `bare`: there is no room around it for an aura, so it has none meanwhile. */
  setSize(size: number, bare?: boolean): void
  /** At rest its aura may move a little, on a slow clock of its own. */
  breathe(on: boolean): void
  /** Comes close and turns slowly there; null takes it back. Its place in the sky waits for it: `frame` never leaves it. */
  present(bay: Bay | null): void
  setWorld(world: World): void
  setReduced(reduced: boolean): void
  /** There, at once and at rest. */
  place(x: number, y: number, angle?: number): void
  /**
   * The visitor takes the controls, or gives them back. `take` starts the sound, so call it from their gesture. Taken from
   * up close, it lands at `at` while it already flies.
   */
  take(at?: Point): void
  release(): void
  /** What the visitor's hand is doing. Ignored until they have the controls. */
  steer(intent: Partial<Omit<Intent, "pace">>): void
  /** Goes there on its own, slowly (or to `hurry` out of the way), one stop after another; null stops it where it is. */
  driftTo(way: Point | readonly Point[] | null, options?: { hurry?: boolean; face?: number }): void
  /** Someone is coming to it: it stops where it is, turns its nose a little toward them and lights its engines. Null: it is alone. */
  heed(toward: Point | null): void
  /** Puts it away, or brings it back where it was. */
  show(on: boolean): void
  /** Coarser turns and a shorter trail, for a slow device. It also finds out by itself. */
  setSimple(on: boolean): void
  /** The trigger: a press is a shot, and held it goes on in short bursts. Only while the visitor has the controls. */
  fire(on: boolean): void
  /** One shot toward a point: it turns there, and the shot leaves almost at once. While something steers it, it leaves at once and the nose stays. */
  shootAt(point: Point): void
  /** It is beside something it may go into: it starts to come apart toward it, `amount` (0 to 1) of the way. Null: whole again. */
  loosen(toward: Point | null, amount: number): void
  /** The sky moved under it: what it left there goes along. */
  slide(dx: number, dy: number): void
  /** The view moved and the ship is in the sky, so it goes along too, with everything it left. */
  carry(dx: number, dy: number): void
  /**
   * Something knocks on it at a point, and gives it this speed (px per second), with the knock of an edge. `strength` 0 is
   * a touch that goes on: it only pushes. `from`: where the ship was when they met, if it is past that by now. Only while
   * the visitor has the controls.
   */
  bump(at: Point, push: Point, strength: number, from?: Point): void
  /**
   * Comes apart into a point and disappears. The place can open at once: nothing has to wait for the promise. A point that
   * moves meanwhile (a star of a sky that zooms) is given as the way to ask where it is.
   */
  enter(point: Spot): Promise<void>
  /** Comes out of a point, putting itself together, along an angle. */
  leave(point: Spot, angle?: number): Promise<void>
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
/** Against something faster than this share of its own speed, it is stopped there. */
const TOO_FAST = 1.15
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
/** Coming close, and going back. */
const NEAR_S = 0.36
/** One turn in about sixteen seconds, seen a little from below its nose. */
const TURN_PER_S = 0.39
const PARKED = { heading: 0.62, pitch: 0.06 }
/** Close, its engines glow; for something new on it they answer for this long, and longer when what is new is the trail. */
const IDLE_GLOW = 0.3
const REV_S = 0.5
const SHOW_TRAIL_S = 1.5
/** Heeding someone it turns this much at most (radians), glows this much, and gets there this fast (per second). */
const HEED_TURN = 0.5
const HEED_GLOW = 0.45
const HEED_PER_S = 6
/** Less than this is not worth turning for. */
const TURN_SEEN = 0.03
/** Slower than this it has stopped for them. */
const STOPPED = 10
/** At rest an aura is drawn again this often. */
const BEAT_MS = 100
const CALM: Weather = { thrust: 0, speed: 0, turn: 0, vx: 0, vy: 0 }

interface Warp {
  way: "in" | "out"
  from: Point
  to: Point
  /** What its characters go into or come out of, where it is now. */
  pole: () => Point
  /** The nose at the start, and how far it still has to turn. */
  angle: number
  turn: number
  age: number
  length: number
  /** Only fades, where it is. */
  fades: boolean
  done: () => void
}

interface Stand {
  bay: Bay
  /** Seconds of the way there it has done, going or coming back. */
  age: number
  back: boolean
  /** How far it has turned, and how much of the way it had done when it started back: it turns back along it. */
  turned: number
  from: number
  rev: number
}
const eased = (share: number) => 1 - (1 - Math.min(Math.max(share, 0), 1)) ** 3

/** The ship inside `host`, an element that covers the area it flies over. Two canvases are added to it, and one more while it wears an aura. */
export function createShip(host: HTMLElement, options: ShipOptions = {}): ShipEngine {
  const doc = host.ownerDocument
  const { onFrame, onMove, onEvent, range, sound = createShipSound() } = options
  let id = options.ship ?? chosenShip()
  let paint = options.paint ?? chosenPaint()
  let aura = options.aura ?? chosenAura()
  let flame = options.trail ?? chosenTrail()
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
  const trail = createTrail(pool, undefined, flame)
  const particles = createParticleLayer(trailCanvas, paint, flame)
  const mantle = createAuraLayer(host, layer)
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
  /** The ship's characters as loose pieces, for those that are away from it: made the first time one is. */
  let looseSheet: GlyphSheet | null = null
  let bare = false
  /** It is shown close; and the size its picture was made at, which may outlast that for a moment. */
  let stand: Stand | null = null
  let close: number | null = null
  /** Taken from up close, it gets to its size while it already flies: seconds since then. */
  let landing: number | null = null
  /** From where it lands to where it was shown close. */
  let landingFrom: Point = { x: 0, y: 0 }
  /** Someone is coming: the nose it had, where it turns it, and where it has stopped, once it has. */
  let heeded: { nose: number; face: number; at: Point | null } | null = null
  let attention = 0
  let breathing = false
  let beat: ReturnType<typeof setTimeout> | undefined
  let raf = 0
  let last: number | null = null
  /** When its characters were last chosen while flying. */
  let picturedAt = -Infinity
  let wornAt = -Infinity
  let slow = 0
  let simple = false
  let disposed = false
  const events: FlightEvent[] = []
  const nozzles: Nozzle[] = []
  const frame: ShipFrame = { x: state.x, y: state.y, vx: 0, vy: 0, speed: 0, boost: 0, angle: state.angle, visible, near: null, particles: 0, loose: 0 }
  const away = {
    get alive() {
      return loose?.away ?? 0
    },
    each: (draw: (x: number, y: number, glyph: number, tone: number) => void) => loose?.each(shown, draw),
  }

  function intent(): Intent {
    if (aim) return { ...NO_INTENT, helm: { thrust: 0, turn: Math.min(Math.max(offAim(aim.at) * 5, -1), 1) } }
    if (piloted) return hand
    if (heeded) {
      const { at, face: nose } = heeded
      return at ? { ...NO_INTENT, target: at, pace: DRIFT_PACE, exact: true, face: nose } : { ...NO_INTENT, brake: true }
    }
    return drift.length > 0 ? { ...NO_INTENT, target: drift[0], pace, exact: true, face: drift.length === 1 ? face : undefined } : NO_INTENT
  }
  const offAim = ({ x, y }: Point) => shortest(state.angle, Math.atan2(y - state.y, x - state.x))
  const poseOf = (s: typeof state) => ({ heading: headingFor(Math.cos(s.angle), Math.sin(s.angle)), pitch: s.pitch, roll: s.roll })

  /** Its picture, made again: another ship, paint or size. */
  function rebuild() {
    const real = close ?? size
    if (sheet) sheet.canvas.width = 0
    sheet = shipSheet(doc, real, dpr, paint, flame)
    painter = sheet && createShipPainter(hull, sheet, shipModel(id), real)
    painter?.setCoarse(simple)
    loose = painter && createLooseCells(painter.cells, painter.frame)
    looseSheet = null
    dress()
  }
  const dress = () => mantle.fit(bare && close === null ? "ninguna" : aura, flameOf(paint, flame), painter, close ?? size, dpr)
  function measure() {
    const now = Math.min(window.devicePixelRatio || 1, 3)
    if (!painter || dpr !== now) {
      dpr = now
      rebuild()
    }
    particles.resize(host.clientWidth, host.clientHeight, dpr, size)
    render()
  }

  /** Where it is on the screen, how it is turned and how large, whatever it is doing. */
  function look() {
    const pose = poseOf(shown)
    // In reverse the engines only glow.
    const glow = Math.max(shown.thrust < 0 ? 0.2 : shown.thrust, attention * HEED_GLOW)
    if (stand && close !== null) {
      const { bay, turned, back, from, rev } = stand
      const share = reduced ? 1 : eased(stand.age / NEAR_S)
      const heading = reduced ? PARKED.heading : pose.heading + turned * (back ? share / Math.max(from, 0.01) : 1)
      return {
        x: state.x + (bay.x - state.x) * share, y: state.y + (bay.y - state.y) * share,
        pose: { heading, pitch: pose.pitch + (PARKED.pitch - pose.pitch) * share, roll: pose.roll * (1 - share) },
        glow: Math.max(IDLE_GLOW * share, Math.min(rev / REV_S, 1)), zoom: size / close + (1 - size / close) * share,
      }
    }
    if (close === null || landing === null) return { x: shown.x, y: shown.y, pose, glow, zoom: 1 }
    const share = eased(landing / NEAR_S)
    return { x: shown.x + landingFrom.x * (1 - share), y: shown.y + landingFrom.y * (1 - share), pose, glow, zoom: 1 + (size / close - 1) * share }
  }

  /** Where the engines are now, relative to the ship, and which way they blow. */
  function aimNozzles(pose = poseOf(shown), length = size) {
    const matrix = viewMatrix(pose)
    const { engines } = shipModel(id)
    const unit = length / 2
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
      if (heeded && !heeded.at && Math.hypot(state.vx, state.vy) < STOPPED) heeded.at = { x: state.x, y: state.y }
      const lit = heeded && !piloted ? 1 : 0
      attention = lit > attention ? Math.min(attention + HEED_PER_S * STEP_S, 1) : lit < attention ? Math.max(attention - HEED_PER_S * STEP_S, 0) : lit
      stepFlight(state, intent(), world, SHIPS[id].handling, events)
      if (!reduced && piloted && visible) {
        trail.step(STEP_S, state, nozzles, size)
      }
      if (piloted && visible) stepGun()
      if (loose?.busy) loose.step(STEP_S, state)
    }
    shots.step(STEP_S)
    const { maxSpeed, turnRate } = SHIPS[id].handling
    const speed = Math.hypot(state.vx, state.vy) / maxSpeed
    // As much as an aura shows: a drift turns faster, and a boost is.
    const turn = Math.min(Math.max(state.turn / turnRate, -1), 1)
    if (mantle.worn && !reduced) mantle.step(STEP_S, { thrust: state.thrust, speed: Math.min(speed, 1.12), turn, vx: state.vx, vy: state.vy })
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
          hit: range.hit,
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
    if (!reduced) mantle.shot()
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
    const { x, y, pose, glow, zoom } = look()
    let opacity = 1
    let whole = 1
    if (visible && painter) {
      let turned = false
      if (now === undefined || now - picturedAt >= PICTURE_MS) {
        turned = painter.draw(pose, glow, zoom)
        if (turned && now !== undefined) picturedAt = now
      }
      const share = warp ? Math.min(warp.age / warp.length, 1) : 1
      if (warp) {
        const there = warp.way === "in" ? 1 - share : share
        if (warp.fades) opacity = there
        // Its aura goes out before the ship is gone, and is the last to come back.
        else whole = Math.min(Math.max(there * 1.8 - 0.8, 0), 1)
      }
      hull.style.opacity = String(Math.round(opacity * 100) / 100)
      if (warp && !warp.fades) loose?.cross(warp.pole(), warp.way, share)
      painter.hold(loose && loose.away > 0 ? loose.held : null)
      const { width, height } = painter.frame
      // On whole device pixels, or the characters would blur while it glides.
      const snap = (v: number) => Math.round(v * dpr) / dpr
      hull.style.transform = `translate3d(${snap(x - width / 2)}px, ${snap(y - height / 2)}px, 0)`
      if (mantle.worn && (turned || now === undefined || now - wornAt >= PICTURE_MS)) {
        mantle.draw(turned, zoom)
        wornAt = now ?? wornAt
      }
    }
    mantle.place(x, y, visible ? opacity * whole : 0)
    if (away.alive > 0) looseSheet ??= shipSheet(doc, size, dpr, paint, flame, true)
    particles.draw(flying, visible ? away : undefined, looseSheet)
    report()
  }

  function report() {
    const { x, y } = stand ? state : shown
    frame.x = x
    frame.y = y
    frame.vx = state.vx
    frame.vy = state.vy
    frame.speed = Math.hypot(state.vx, state.vy)
    frame.boost = state.boost
    frame.angle = shown.angle
    frame.visible = visible
    frame.particles = pool.alive
    frame.loose = away.alive
    frame.near = null
    for (const star of world.stars) {
      const share = 1 - Math.hypot(star.x - x, star.y - y) / star.radius
      if (share > 0 && share > (frame.near?.share ?? 0)) frame.near = { id: star.id, share }
    }
  }

  function tick(now: number) {
    raf = 0
    const elapsed = last === null ? 1 / 60 : (now - last) / 1000
    last = now
    watchPace(elapsed)
    if (stand) return tickClose(stand, Math.min(elapsed, 0.1), now)
    if (landing !== null && (landing += elapsed) >= NEAR_S) backToSize()
    aimNozzles()
    const share = stepper.advance(elapsed, step)
    between(before, state, share, shown)
    if (onMove) {
      report()
      onMove(frame, Math.min(elapsed, 0.1))
    }
    render(now)
    if (piloted) {
      sound.update({
        thrust: Math.abs(state.thrust), speed: Math.min(frame.speed / SHIPS[id].handling.maxSpeed, 1), near: frame.near?.share ?? 0,
        drift: Math.abs(state.slide), boost: state.boost,
      })
    }
    onFrame?.(frame)
    const playing = pool.alive > 0 || shots.alive > 0 || (piloted && visible && (trigger.busy || aim !== null))
    const noticing = !warp && attention !== (heeded && !piloted ? 1 : 0)
    if (warp || playing || noticing || landing !== null || loose?.busy || (mantle.stirred && !reduced) || (visible && !isStill(state, intent()))) wake()
    else rest()
  }
  function tickClose(at: Stand, elapsed: number, now: number) {
    at.age = Math.min(Math.max(at.age + (at.back ? -elapsed : elapsed), 0), NEAR_S)
    if (!at.back) at.turned += TURN_PER_S * elapsed
    at.rev = Math.max(at.rev - elapsed, 0)
    if (at.back && at.age === 0) {
      stand = null
      backToSize()
      onFrame?.(frame)
      return wake()
    }
    const { x, y, pose } = look()
    const thrust = Math.min(at.rev / REV_S, 1)
    if (at.rev > 0) {
      aimNozzles(pose, at.bay.size)
      trail.step(elapsed, { ...restAt(x, y, angleFor(pose.heading)), thrust }, nozzles, at.bay.size)
    }
    pool.step(elapsed, null)
    if (!reduced) mantle.step(elapsed, { ...CALM, thrust })
    render(now)
    if (!reduced) wake()
  }
  /** It is no longer close: its picture is that of its size again. */
  function backToSize() {
    landing = null
    if (close === null) return
    close = null
    rebuild()
    render()
  }
  /** Something of it is new. Up close its engines say so, in their colours. */
  function renew(what: () => void, revs = REV_S) {
    what()
    if (stand && !stand.back && !reduced) stand.rev = revs
    render()
    if (stand && !reduced) wake()
    else idle()
  }

  /** The slow clock of an aura at rest. It runs only while nothing else does. */
  function idle() {
    clearTimeout(beat)
    beat = undefined
    if (!breathing || !mantle.worn || !visible || reduced || simple || raf || stand || disposed || doc.hidden) return
    beat = setTimeout(() => {
      mantle.step(BEAT_MS / 1000, CALM)
      mantle.draw(false, 1)
      idle()
    }, BEAT_MS)
  }

  function wake() {
    if (raf || disposed || doc.hidden) return
    clearTimeout(beat)
    beat = undefined
    raf = requestAnimationFrame(tick)
  }
  /** Nothing moves: the last step is what is shown, and no more frames are asked for. */
  function rest() {
    last = null
    stepper.reset()
    Object.assign(shown, state)
    Object.assign(before, state)
    render()
    idle()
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
    idle()
  }

  const onVisibility = () => {
    if (doc.hidden) {
      cancelAnimationFrame(raf)
      raf = 0
      last = null
      idle()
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
  function endStand() {
    if (!stand && landing === null) return
    stand = null
    backToSize()
  }
  /** Through a portal, one way or the other: drawn at once, and told when it is done. */
  function cross(through: Pick<Warp, "way" | "from" | "to" | "pole" | "angle" | "turn">): Promise<void> {
    return new Promise((done) => {
      const length = reduced ? FADE_S : through.way === "in" ? ENTER_S : LEAVE_S
      warp = { ...through, age: 0, length, fades: reduced, done }
      render()
      wake()
    })
  }
  /** What is under way stops, and the ship is whole. */
  function settleDown() {
    heeded = null
    trigger.hold(false)
    aim = null
    loose?.clear()
  }

  return {
    frame,
    setShip(next) {
      if (next === id) return
      id = next
      renew(rebuild)
      if (piloted) sound.start(SHIPS[id].timbre)
      sound.choose(SHIPS[id].timbre)
    },
    setPaint(next) {
      if (next === paint) return
      paint = next
      particles.setLook(paint, flame)
      renew(rebuild)
    },
    setTrail(next) {
      if (next === flame) return
      flame = next
      trail.setForm(flame)
      particles.setLook(paint, flame)
      renew(rebuild, SHOW_TRAIL_S)
    },
    setAura(next) {
      if (next === aura) return
      aura = next
      renew(dress)
    },
    setSize(next, noRoom = false) {
      const undressed = noRoom !== bare
      bare = noRoom
      if (next !== size) {
        size = next
        particles.resize(host.clientWidth, host.clientHeight, dpr, size)
        if (close === null) rebuild()
      } else if (undressed) dress()
      else return
      render()
      idle()
    },
    breathe(on) {
      if (on === breathing) return
      breathing = on
      idle()
    },
    present(bay) {
      if (!bay) {
        if (!stand || stand.back) return
        if (reduced) return endStand()
        const share = eased(stand.age / NEAR_S)
        stand = { ...stand, back: true, from: share, turned: shortest(0, stand.turned) }
        return wake()
      }
      endWarp()
      settleDown()
      drift = []
      if (!stand) {
        // Whatever it was doing in the sky, it leaves it there.
        Object.assign(state, restAt(shown.x, shown.y, shown.angle))
        Object.assign(before, state)
        Object.assign(shown, state)
        stand = { bay, age: 0, back: false, turned: 0, from: 1, rev: 0 }
      } else {
        const share = eased(stand.age / NEAR_S)
        stand = { ...stand, bay, back: false, turned: stand.back ? (stand.turned * share) / Math.max(stand.from, 0.01) : stand.turned }
      }
      landing = null
      visible = true
      if (close !== bay.size) {
        close = bay.size
        rebuild()
      }
      render()
      if (!reduced) wake()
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
      idle()
      wake()
    },
    place(x, y, angle = state.angle) {
      endWarp()
      endStand()
      drift = []
      heeded = null
      put(x, y, angle)
      visible = true
      render()
    },
    take(at) {
      if (piloted) return
      heeded = null
      if (stand) {
        const { x, y, pose } = look()
        const to = at ?? { x, y }
        landingFrom = { x: x - to.x, y: y - to.y }
        put(to.x, to.y, angleFor(pose.heading))
        state.pitch = before.pitch = shown.pitch = pose.pitch
        stand = null
        if (reduced) backToSize()
        else landing = 0
        render()
      }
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
    heed(toward) {
      if (piloted || warp || stand || !visible) toward = null
      if (!toward) {
        if (!heeded) return
        heeded = null
        return wake()
      }
      const fresh = !heeded
      drift = []
      heeded ??= { nose: state.angle, face: state.angle, at: null }
      const off = shortest(heeded.nose, Math.atan2(toward.y - state.y, toward.x - state.x))
      const nose = heeded.nose + Math.min(Math.max(off, -HEED_TURN), HEED_TURN)
      if (!fresh && Math.abs(nose - heeded.face) < TURN_SEEN) return
      heeded.face = nose
      wake()
    },
    driftTo(way, { hurry = false, face: nose } = {}) {
      if (piloted) return
      heeded = null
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
      endStand()
      visible = on
      if (!on) {
        pool.clear()
        shots.clear()
        settleDown()
      }
      render()
      idle()
    },
    setSimple: simplify,
    fire(on) {
      trigger.hold(on && piloted && visible && !warp)
      if (trigger.busy) wake()
    },
    shootAt(at) {
      if (!piloted || !visible || warp) return
      if (hand.helm && (hand.helm.thrust !== 0 || hand.helm.turn !== 0)) shoot(at)
      else aim = { at, left: AIM_S, shot: false }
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
    carry(dx, dy) {
      for (const s of [state, before, shown]) {
        s.x += dx
        s.y += dy
      }
      pool.slide(dx, dy)
      shots.slide(dx, dy)
    },
    bump(at, push, strength, from) {
      if (!piloted || !visible || warp || stand) return
      if (from) for (const s of [state, before]) Object.assign(s, { x: from.x, y: from.y })
      const { handling } = SHIPS[id]
      const length = Math.hypot(push.x, push.y) || 1
      const [nx, ny] = [push.x / length, push.y / length]
      const into = () => -(state.vx * nx + state.vy * ny)
      const boosted = into() > handling.maxSpeed * TOO_FAST
      kick(state, push.x, push.y, handling)
      // Faster than it goes by itself, the push of a rock would not stop it.
      const left = boosted ? Math.max(into(), 0) : 0
      state.vx += nx * left
      state.vy += ny * left
      if (strength > 0) events.push({ type: "bump", x: at.x, y: at.y, nx, ny, strength })
      wake()
    },
    enter(spot) {
      const pole = live(spot)
      const point = pole()
      endWarp()
      endStand()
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
      state.drift = state.boost = state.slide = state.charge = state.surge = 0
      return cross({ way: "in", from: { x: state.x, y: state.y }, to: point, pole, angle: state.angle, turn })
    },
    leave(spot, angle = state.angle) {
      const pole = live(spot)
      const point = pole()
      endWarp()
      endStand()
      settleDown()
      sound.play("leave", 1)
      put(point.x, point.y, angle)
      visible = true
      const reach = size * 0.7
      const to = { x: point.x + Math.cos(angle) * reach, y: point.y + Math.sin(angle) * reach }
      return cross({ way: "out", from: { ...point }, to, pole, angle, turn: 0 })
    },
    hush: (on) => sound.hush(on),
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(raf)
      raf = 0
      clearTimeout(beat)
      endWarp()
      doc.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("resize", measure)
      resized?.disconnect()
      particles.dispose()
      mantle.dispose()
      hull.width = hull.height = 0
      if (sheet) sheet.canvas.width = 0
      if (looseSheet) looseSheet.canvas.width = 0
      hull.remove()
      trailCanvas.remove()
      sound.dispose()
    },
  }
}
