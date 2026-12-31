import { createRocks, type KeepOut, type Pusher, type RockEvent, type Rocks, type Room } from "@/features/rocks"
import type { SkyPan } from "@/features/sky/pan-controller"
import { worldSize } from "@/features/sky/world"
import { createWarp } from "@/features/warp"
import type { ShipEngine, ShipFrame, Spot } from "../create-ship"
import type { Point } from "../flight/flight"
import type { ShipSound } from "../sound/ship-sound"

export interface AroundOptions {
  /** Where the rocks float, under everything that hangs in the sky. Null: there are none. */
  rocksHost: HTMLElement | null
  /** Where the discs open, under the ship. Both hosts cover the stage. */
  warpHost: HTMLElement
  sky: { pan: SkyPan; keepOut(): readonly KeepOut[] }
  sound?: ShipSound
  reduced: boolean
  slow: boolean
  /** Something happened to a rock, at a point of the stage. */
  onRock?: (event: RockEvent) => void
  ship: {
    /** The same object on every frame. */
    frame: Readonly<Pick<ShipFrame, "x" | "y" | "vx" | "vy" | "visible">>
    /** Its length now, in px. */
    size(): number
    /** The visitor is flying it right now: only then something pushes it. */
    flown(): boolean
    /** How much of its stay on something is done, 0 to 1; all of it once it goes in. */
    staying(): number
    bump: ShipEngine["bump"]
  }
}

export type Way = "in" | "out"

/** What there is round the ship and is not the ship: the rocks of the sky, and the discs it goes in and comes out through. */
export interface Around {
  /** The sky is the view, with nothing over it. Otherwise the rocks stay as they are: the sky goes away with them. */
  setLive(on: boolean): void
  /** The ship has moved. */
  stirred(): void
  /** A shot is here, at this speed: whether a rock took it. */
  hit(x: number, y: number, vx: number, vy: number): boolean
  /** Where the rock nearest to the ship is, maybe far out of the screen. Null: there is none to go for. */
  nearestRock(): (Point & { radius: number }) | null
  /** A disc opens on a point, and follows it. Returns the way to close it, which does nothing once it was opened for something else. */
  open(way: Way, at: Spot): () => void
  close(): void
  /** Both gone at once, in silence. */
  clear(): void
  setReduced(reduced: boolean): void
  setSlow(slow: boolean): void
  dispose(): void
}

/** Every visit has the same rocks. With this seed one or two are in the first view, on a phone too. */
const SEED = 12
/** How often what they keep clear of is asked again. */
const LOOK_MS = 250
/** After a stall everything goes on from where it was. */
const LONGEST_MS = 100
/** The hull is inside this share of its length, round its centre. */
const HULL = 0.4
/** Apart for this long, touching again is another knock; and the push (px per second) of the hardest one. */
const APART_MS = 320
const HARDEST = 220
/** A disc beside the ship's length, and the least and the most it is wide, in px. */
const DISC = 1.5
const [LEAST, MOST] = [84, 200]
/** One that is still closing farther than this from where it has to open is not dragged there. */
const NEAR_PX = 40
const SLOW_QUALITY = 2

const sameBoxes = (a: readonly KeepOut[], b: readonly KeepOut[]) =>
  a.length === b.length && a.every((k, i) => k.left === b[i].left && k.top === b[i].top && k.right === b[i].right && k.bottom === b[i].bottom)

/** Rocks and discs, on one loop that runs only while something of them moves. Nothing is drawn or made until it is needed. */
export function createAround({ rocksHost, warpHost, sky, sound, reduced: calm, slow, ship, onRock }: AroundOptions): Around {
  const doc = warpHost.ownerDocument
  let reduced = calm
  const rocks: Rocks | null = rocksHost && createRocks(rocksHost, { seed: SEED, reduced, sound, onEvent: (event) => onRock?.({ ...event }) })
  const newDisc = (seed: number) => ({
    warp: createWarp(warpHost, { size: LEAST, seed, reduced, sound }),
    at: (): Point => ({ x: 0, y: 0 }),
    /** Where it was drawn last, and how many times it has been opened. */
    last: { x: 0, y: 0 } as Point,
    turn: 0,
  })
  const discs = { in: newDisc(1), out: newDisc(2) }
  const both = [discs.in, discs.out]
  let live = false
  let disposed = false
  let boxes: readonly KeepOut[] = []
  let room: Room | null = null
  let raf = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let last: number | null = null
  /** Time as each of them lives it: the rocks' stops while they do. */
  let clock = 0
  let rockClock = 0
  let touchedAt = -Infinity
  const hull: Pusher = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 }

  const density = () => Math.min(window.devicePixelRatio || 1, 3)

  /** The rocks' room is that of the sky now. True when it is another. */
  function fit(): boolean {
    if (!rocks || !rocksHost) return false
    let view = sky.pan.size()
    // Before the sky was measured.
    if (view.width <= 1) view = { width: rocksHost.clientWidth, height: rocksHost.clientHeight }
    const dpr = density()
    if (view.width === 0 || (room && room.view.width === view.width && room.view.height === view.height && room.dpr === dpr)) return false
    const world = worldSize(view)
    room = { view: { width: view.width, height: view.height }, world: { width: world.x, height: world.y }, dpr }
    // First what they may not cover: they are put in their places by it.
    boxes = sky.keepOut()
    rocks.setKeepOut(boxes)
    rocks.resize(room)
    return true
  }
  /** Names change side and the memory star wanders: a slow clock is enough for that, and for a rock that comes from out of sight. */
  function look() {
    clearTimeout(timer)
    timer = undefined
    if (!rocks || !live || disposed || doc.hidden) return
    timer = setTimeout(look, LOOK_MS)
    const next = sky.keepOut()
    const changed = !sameBoxes(next, boxes)
    if (changed) rocks.setKeepOut((boxes = next))
    if (fit() || changed || !reduced) wake()
  }

  /** The ship and a rock push each other, wherever they met since the last frame, `dt` ms ago. */
  function meet(rocks: Rocks, dt: number) {
    const { frame } = ship
    if (!frame.visible) return
    hull.vx = frame.vx
    hull.vy = frame.vy
    hull.radius = ship.size() * HULL
    const [wx, wy] = [(frame.vx * dt) / 1000, (frame.vy * dt) / 1000]
    const steps = Math.max(Math.ceil(Math.hypot(wx, wy) / hull.radius), 1)
    let back: ReturnType<Rocks["touch"]> = null
    let left = steps
    while (!back && left-- > 0) {
      hull.x = frame.x - (wx * left) / steps
      hull.y = frame.y - (wy * left) / steps
      back = rocks.touch(hull)
    }
    if (!back) return
    const again = clock - touchedAt < APART_MS
    touchedAt = clock
    if (!ship.flown()) return
    const push = Math.hypot(back.x, back.y) || 1
    const at = { x: hull.x - (back.x / push) * hull.radius, y: hull.y - (back.y / push) * hull.radius }
    ship.bump(at, { x: back.x, y: back.y }, again ? 0 : Math.min(push / HARDEST, 1), left > 0 ? { x: hull.x, y: hull.y } : undefined)
  }

  type Disc = (typeof both)[number]
  function aim(disc: Disc) {
    const { warp } = disc
    disc.last = disc.at()
    warp.at(disc.last.x, disc.last.y)
    warp.face(ship.frame.visible ? ship.frame : null)
    if (disc === discs.in) warp.pull(ship.staying(), ship.frame)
  }

  function tick(now: number) {
    raf = 0
    const dt = last === null ? 0 : Math.min(now - last, LONGEST_MS)
    last = now
    clock += dt
    let more = false
    if (rocks && live) {
      fit()
      rockClock += dt
      more = rocks.frame(rockClock, sky.pan.offset())
      meet(rocks, dt)
    }
    for (const disc of both) {
      if (disc.warp.state === "closed") continue
      aim(disc)
      if (disc.warp.frame(clock)) more = true
    }
    if (more) wake()
  }
  function wake() {
    if (raf || disposed || doc.hidden) return
    raf = requestAnimationFrame(tick)
  }

  const onVisibility = () => {
    if (doc.hidden) {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      raf = 0
      last = null
    } else {
      look()
      wake()
    }
  }
  const unsubscribe = sky.pan.subscribe(() => {
    if (live) wake()
  })
  doc.addEventListener("visibilitychange", onVisibility)

  function setSlow(on: boolean) {
    for (const it of [rocks, discs.in.warp, discs.out.warp]) it?.setQuality(on ? SLOW_QUALITY : 0)
  }
  setSlow(slow)

  return {
    setLive(on) {
      if (on === live) return
      live = on
      if (!on) return clearTimeout(timer)
      if (!raf) last = null
      look()
      wake()
    },
    stirred() {
      if (live && rocks && rocks.seen().length > 0) wake()
    },
    hit(x, y, vx, vy) {
      if (!live || !rocks || rocks.hit(x, y, vx, vy) === null) return false
      wake()
      return true
    },
    nearestRock: () => (live && rocks ? rocks.nearest(ship.frame) : null),
    open(way, spot) {
      const disc = discs[way]
      const { warp } = disc
      disc.at = typeof spot === "function" ? spot : () => spot
      const { x, y } = disc.at()
      if (warp.state !== "closed" && Math.hypot(x - disc.last.x, y - disc.last.y) > NEAR_PX) warp.clear()
      if (warp.state === "closed") warp.resize(Math.round(Math.min(Math.max(ship.size() * DISC, LEAST), MOST)), density())
      const mine = ++disc.turn
      aim(disc)
      warp.open()
      wake()
      return () => {
        if (mine !== disc.turn) return
        warp.close()
        wake()
      }
    },
    close() {
      for (const { warp } of both) warp.close()
      wake()
    },
    clear() {
      for (const { warp } of both) warp.clear()
    },
    setReduced(next) {
      reduced = next
      rocks?.setReduced(next)
      for (const { warp } of both) warp.setReduced(next)
      wake()
    },
    setSlow,
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      raf = 0
      unsubscribe()
      doc.removeEventListener("visibilitychange", onVisibility)
      rocks?.dispose()
      for (const { warp } of both) warp.dispose()
    },
  }
}
