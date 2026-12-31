import type { Point } from "@/features/ship/flight/flight"
import { createChance } from "@/features/ship/particles/emitters"
import type { Vec3 } from "@/features/ship/solid/mesh"
import { viewMatrix, type Pose } from "@/features/ship/solid/projection"
import { createPlacer, createStage, newLayer, type Stage } from "@/features/ship/solid/stage-canvas"
import type { ShipSound } from "@/features/ship/sound/ship-sound"
import { createBurst, type Burst, type BurstForm } from "./burst"
import { advance, apart, isKeptOut, scatter, wrapped, type Drifter, type KeepOut, type Span } from "./drift"
import { pickForm, type FormId } from "./forms"
import { createRockPainter, createSheets, type Crack, type RockPainter, type Sheets } from "./rock-painter"
import { rockShape, SHAPES, type RockPart, type RockShape } from "./shapes"

export type RockSize = "small" | "medium" | "large" | "half"

/** A rock that can be seen right now, in px of the host. The same object in every frame. */
export interface SeenRock extends Point {
  id: string
  /** Half its length: what a shot has to reach. */
  radius: number
  size: RockSize
  state: "whole" | "cracked"
  /** It is going out by itself, because something it cannot cover took its place. */
  fading: boolean
}

/** Something happened to one, at a point of the host. The same object every time: copy it to keep it. */
export interface RockEvent extends Point {
  type: "crack" | "split" | "open"
  id: string
  radius: number
}

/** The ship, or anything round that pushes. Px and px per second. */
export interface Pusher extends Point {
  vx: number
  vy: number
  radius: number
}

export interface RocksOptions {
  /** The same seed is the same sky. */
  seed?: number
  reduced?: boolean
  /** The ship's own sound: rocks are heard through its level and its limiter, or not at all. */
  sound?: Pick<ShipSound, "play">
  onEvent?: (event: Readonly<RockEvent>) => void
}

export interface Room {
  /** What is seen, and how far the sky goes before it comes around, in CSS px. */
  view: Span
  world: Span
  dpr: number
}

export interface Rocks {
  /** How many there are in the whole world. */
  readonly count: number
  /** Before the first frame, and whenever one of them changes. */
  resize(room: Room): void
  /** What no rock may cover (see `KeepOut`). */
  setKeepOut(boxes: readonly KeepOut[]): void
  /**
   * One frame, at `now` (ms). `offset` is how far the picture of the sky has been moved on the screen (px, y down), as far
   * as it likes. False when nothing here moves: no more frames are needed until something else changes.
   */
  frame(now: number, offset: Readonly<Point>): boolean
  /** Those in sight, as the last frame left them. The same list every time. */
  seen(): readonly SeenRock[]
  /** Where the one nearest to a point is, in sight or out of it, the short way round the world. Null: there is none now. */
  nearest(to: Readonly<Point>): (Point & { radius: number }) | null
  /** A shot got to (x, y), flying at (vx, vy). What it did, or null when there is no rock there. */
  hit(x: number, y: number, vx: number, vy: number): "cracked" | "split" | "opened" | null
  /** Something round is here: they push each other. The speed it gets back, or null when they do not touch. */
  touch(by: Readonly<Pusher>): Readonly<Point> | null
  setReduced(reduced: boolean): void
  /** 0 is all of it; 1 and 2 choose the characters less often and open with fewer. */
  setQuality(level: number): void
  show(on: boolean): void
  dispose(): void
}

/** Lengths in px: a few of each. A phone has less sky, and its ship is smaller too. */
const SIZES = [88, 78, 62, 56, 50, 36, 32, 28] as const
const PHONE_SIZES = [72, 54, 46, 34, 28] as const
const PHONE_PX = 640
const LARGE_PX = 70
const SMALL_PX = 40
const HITS: Record<RockSize, number> = { small: 2, medium: 3, large: 3, half: 2 }
/** A half is this much of the rock it was, from its centre. */
const HALF_RADIUS = 0.62
/** Its characters are chosen again at most this often, by quality. */
const PICTURE_MS = [40, 60, 90] as const
/** Those out of sight are moved all at once, this often. */
const FAR_S = 0.5
/** One that opened comes back after this long, somewhere else. */
const AWAY_S = [14, 30] as const
const FADE_S = 0.24
/** How soon a rock that was spun goes back to its own pace, per second. */
const SPIN_CALMS = 0.8
const BURSTS = 4
/** Beyond its edge a rock still counts as in sight: it comes in already drawn. */
const MARGIN = 14
const SPLIT_SPEED = 46

interface Rock {
  body: Drifter
  seen: SeenRock
  length: number
  shape: number
  part: RockPart
  solid: RockShape | null
  pose: Pose
  /** Turning about its own axis, and that axis slowly turning too. */
  spin: number
  sway: number
  ownSpin: number
  ownSway: number
  hits: number
  crack: Crack | null
  gone: boolean
  /** When it comes back, in seconds of the clock; a half waits for its whole. */
  until: number
  fade: number
  whole: Rock | null
  halves: readonly [Rock, Rock] | null
  canvas: HTMLCanvasElement | null
  painter: RockPainter | null
  move: ReturnType<typeof createPlacer> | null
  shown: boolean
  picturedAt: number
}

interface Opening extends Point {
  burst: Burst
  stage: Stage
  vx: number
  vy: number
  scale: number
  form: BurstForm
  drawnIn: boolean
  draw(x: number, y: number, glyph: number, tone: number): void
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = ([x, y, z]: Vec3): [number, number, number] => {
  const length = Math.hypot(x, y, z) || 1
  return [x / length, y / length, z / length]
}
/** What it weighs beside a medium one, which is about a ship. */
const massOf = (radius: number) => (radius / 30) ** 2

/** A few rocks that drift through the sky, inside `host`, the element that covers the view. Nothing is made until one is seen. */
export function createRocks(host: HTMLElement, { seed = 1, reduced: calm = false, sound, onEvent }: RocksOptions = {}): Rocks {
  const doc = host.ownerDocument
  const chance = createChance(seed * 101 + 7)
  let reduced = calm
  let room: Room | null = null
  let keepOut: readonly KeepOut[] = []
  let sheets: Sheets | null = null
  let rocks: Rock[] = []
  let halves: Rock[] = []
  const inSight: SeenRock[] = []
  /** What will be needed soon and takes a moment to make: one in each frame, so none of them is felt. */
  const chores: (() => void)[] = []
  let openings: Opening[] = []
  let quality = 0
  let visible = true
  let last: number | null = null
  let looked = false
  let clock = 0
  let farDue = 0
  let form: FormId | null = null
  const offset: Point = { x: 0, y: 0 }
  const event: RockEvent = { type: "crack", id: "", x: 0, y: 0, radius: 0 }
  const bounce: Point = { x: 0, y: 0 }

  function newRock(id: string, size: RockSize, length: number, shape: number, part: RockPart, body: Drifter): Rock {
    const way = chance() < 0.5 ? -1 : 1
    const ownSpin = way * (0.16 + 0.22 * chance())
    const ownSway = 0.05 * (chance() - 0.5)
    return {
      body, length, shape, part, solid: null,
      seen: { id, size, radius: body.radius, state: "whole", fading: false, x: 0, y: 0 },
      pose: { heading: chance() * 6.28, pitch: (chance() - 0.5) * 1.6, roll: chance() * 6.28 },
      spin: ownSpin, sway: ownSway, ownSpin, ownSway,
      hits: 0, crack: null, gone: false, until: Infinity, fade: 0, whole: null, halves: null,
      canvas: null, painter: null, move: null, shown: false, picturedAt: -Infinity,
    }
  }

  function populate({ view, world }: Room) {
    drop()
    const lengths = Math.min(view.width, view.height) < PHONE_PX ? PHONE_SIZES : SIZES
    const bodies = scatter({ seed, world, radii: lengths.map((l) => l / 2), keepOut })
    rocks = lengths.map((length, i) => {
      const size: RockSize = length >= LARGE_PX ? "large" : length < SMALL_PX ? "small" : "medium"
      const rock = newRock(`rock-${i}`, size, length, (i + seed) % SHAPES, "whole", bodies[i])
      if (size === "large") {
        const half = (part: RockPart) => {
          const body: Drifter = { ...bodies[i], radius: (length / 2) * HALF_RADIUS }
          const one = newRock(`rock-${i}-${part}`, "half", length, rock.shape, part, body)
          one.gone = true
          one.whole = rock
          return one
        }
        rock.halves = [half("left"), half("right")]
      }
      return rock
    })
    halves = rocks.flatMap((r) => r.halves ?? [])
  }

  /** The canvas of a rock and its solid, the first time it is seen. */
  function ready(rock: Rock): boolean {
    if (rock.painter) return true
    if (!room) return false
    sheets ??= createSheets(doc, room.dpr)
    rock.solid ??= rockShape(rock.shape, rock.part)
    if (!rock.canvas) {
      rock.canvas = newLayer(doc, "rock")
      rock.move = createPlacer(rock.canvas)
    }
    rock.painter = createRockPainter(rock.canvas, sheets, rock.solid, rock.length, room.dpr)
    rock.picturedAt = -Infinity
    const { painter } = rock
    if (painter) chores.push(() => sheets?.loose(painter.scale))
    return painter !== null
  }
  function put(rock: Rock, on: boolean) {
    if (on === rock.shown || !rock.canvas) return
    rock.shown = on
    if (on && !rock.canvas.isConnected) host.append(rock.canvas)
    rock.canvas.style.display = on ? "block" : "none"
  }

  /** Where a place of the sky is on the screen: the lap that has the view in its middle. */
  function screen(body: Point, out: Point) {
    const { view, world } = room!
    out.x = wrapped(body.x + offset.x, world.width, (view.width - world.width) / 2)
    out.y = wrapped(body.y + offset.y, world.height, (view.height - world.height) / 2)
  }
  function isInSight({ x, y }: Point, radius: number): boolean {
    const { view } = room!
    const far = radius + MARGIN
    return x > -far && y > -far && x < view.width + far && y < view.height + far
  }

  /** Somewhere nobody is looking, with room. False if there is none now. */
  function comeBack(rock: Rock): boolean {
    const { world } = room!
    const { body } = rock
    const at = { x: 0, y: 0 }
    for (let i = 0; i < 24; i++) {
      body.x = chance() * world.width
      body.y = chance() * world.height
      screen(body, at)
      if (isInSight(at, body.radius + 60) || isKeptOut(body, world, keepOut, offset)) continue
      if (rocks.some((r) => r !== rock && !r.gone && Math.hypot(apart(r.body.x, body.x, world.width), apart(r.body.y, body.y, world.height)) < r.body.radius + body.radius + 40)) continue
      body.vx = body.cruiseX
      body.vy = body.cruiseY
      whole(rock)
      rock.gone = false
      return true
    }
    return false
  }
  function whole(rock: Rock) {
    rock.hits = 0
    rock.crack = null
    rock.fade = 0
    rock.spin = rock.ownSpin
    rock.sway = rock.ownSway
    rock.seen.state = "whole"
    rock.seen.fading = false
    rock.picturedAt = -Infinity
  }
  function remove(rock: Rock) {
    rock.gone = true
    put(rock, false)
    const back = clock + AWAY_S[0] + (AWAY_S[1] - AWAY_S[0]) * chance()
    if (!rock.whole) rock.until = back
    // The whole one waits for both its halves.
    else if (rock.whole.halves?.every((h) => h.gone)) rock.whole.until = back
  }

  function stepFar(dt: number) {
    const { world } = room!
    for (const rock of rocks) if (rock.gone && clock >= rock.until) comeBack(rock)
    for (const list of [rocks, halves]) {
      for (const rock of list) {
        if (rock.gone || rock.shown) continue
        if (!reduced && !advance(rock.body, dt, world, keepOut, null)) remove(rock)
        // A half that is out of sight is forgotten there.
        else if (rock.whole) remove(rock)
      }
    }
  }

  function stepSeen(rock: Rock, dt: number) {
    const { body, pose } = rock
    if (!rock.seen.fading) {
      const free = advance(body, reduced ? 0 : dt, room!.world, keepOut, offset)
      if (!free) rock.seen.fading = true
    }
    if (rock.seen.fading) {
      rock.fade += dt
      if (rock.fade >= FADE_S) return remove(rock)
    }
    if (reduced) return
    const calms = 1 - Math.exp(-SPIN_CALMS * dt)
    rock.spin += (rock.ownSpin - rock.spin) * calms
    rock.sway += (rock.ownSway - rock.sway) * calms
    pose.roll += rock.spin * dt
    pose.heading += rock.sway * dt
    const { crack } = rock
    if (crack && crack.flash > 0) crack.flash = crack.flash > 2.4 ? 0 : crack.flash + dt * 4.2
  }

  /** Two that meet part slowly. */
  function partFrom(a: Rock, b: Rock, dt: number) {
    const [dx, dy] = [b.seen.x - a.seen.x, b.seen.y - a.seen.y]
    const distance = Math.hypot(dx, dy) || 1
    const over = a.body.radius + b.body.radius - distance
    if (over <= 0) return
    const push = (Math.min(over, 24) * 5 * dt) / distance
    const [ma, mb] = [massOf(a.body.radius) + 0.3, massOf(b.body.radius) + 0.3]
    a.body.vx -= (dx * push) / ma
    a.body.vy -= (dy * push) / ma
    b.body.vx += (dx * push) / mb
    b.body.vy += (dy * push) / mb
  }

  function picture(rock: Rock, now: number) {
    if (!ready(rock) || !rock.painter || !rock.canvas) return
    const { painter, crack } = rock
    if (now - rock.picturedAt >= PICTURE_MS[quality]) {
      const look = rock.hits * 100 + (crack && crack.flash > 0 ? Math.round(crack.flash * 8) : 99)
      if (painter.draw(rock.pose, crack, look)) rock.picturedAt = now
    }
    rock.move?.(rock.seen.x, rock.seen.y, painter.frame.width, painter.frame.height, room!.dpr)
    rock.canvas.style.opacity = rock.seen.fading ? String(Math.round((1 - rock.fade / FADE_S) * 20) / 20) : "1"
    put(rock, true)
  }

  /** The room for something that opens: one that is free, or the grains of another hit, or the oldest. */
  function opening(): Opening {
    const free = openings.find((o) => !o.burst.alive)
    if (free) return free
    if (openings.length < BURSTS) {
      const stage = createStage(doc, "rock-light")
      const one: Opening = {
        burst: createBurst(), stage, x: 0, y: 0, vx: 0, vy: 0, scale: 1, form: "chips", drawnIn: false,
        draw(x, y, glyph, tone) {
          const sheet = sheets?.loose(one.scale)
          if (sheet) stage.stamp(sheet, glyph, tone, x, y)
        },
      }
      one.burst.setQuality(quality)
      openings.push(one)
      return one
    }
    return openings.find((o) => o.form === "chips") ?? openings.reduce((a, b) => (b.burst.age > a.burst.age ? b : a))
  }
  function open(rock: Rock, kind: BurstForm, at: Point, along: number) {
    const { painter, body } = rock
    if (!painter || !room) return
    const one = opening()
    one.form = kind
    one.scale = painter.scale
    one.drawnIn = false
    one.x = body.x + at.x
    one.y = body.y + at.y
    one.vx = body.vx * 0.6
    one.vy = body.vy * 0.6
    const cut = rock.solid!.veins[0].n
    const m = viewMatrix(rock.pose)
    const turn = Math.atan2(m[3] * cut[0] + m[4] * cut[1] + m[5] * cut[2], m[0] * cut[0] + m[1] * cut[1] + m[2] * cut[2])
    one.burst.begin({
      form: kind, shards: kind === "chips" ? [] : painter.shards(), radius: rock.whole ? body.radius : body.radius * 0.92,
      cell: painter.cell, along, turn, seed: Math.floor(chance() * 1e6),
    })
    one.stage.fit(Math.ceil((one.burst.reach * 2) / 32) * 32, room.dpr)
    if (!one.stage.element.isConnected) host.append(one.stage.element)
  }
  function stepOpenings(dt: number) {
    let alive = false
    const at = { x: 0, y: 0 }
    for (const one of openings) {
      const { burst, stage } = one
      if (!burst.alive) continue
      const kept = Math.exp(-1.6 * dt)
      one.vx *= kept
      one.vy *= kept
      one.x += one.vx * dt
      one.y += one.vy * dt
      burst.step(dt)
      if (!one.drawnIn && burst.age > burst.times.hang[1] - 0.05 && one.form !== "chips" && one.form !== "calm") {
        one.drawnIn = true
        sound?.play("inward", one.form === "cut" ? 0.5 : 0.8)
      }
      stage.wipe()
      screen(one, at)
      if (burst.alive && isInSight(at, burst.reach)) {
        burst.each(one.draw)
        stage.place(at.x, at.y)
        stage.show(true)
      } else stage.show(false)
      alive ||= burst.alive
    }
    return alive
  }

  function find(x: number, y: number): Rock | null {
    let best: Rock | null = null
    let nearest = Infinity
    for (const list of [halves, rocks]) {
      for (const rock of list) {
        if (rock.gone || !rock.shown || rock.seen.fading) continue
        const distance = Math.hypot(rock.seen.x - x, rock.seen.y - y) - rock.body.radius
        if (distance < 3 && distance < nearest) {
          nearest = distance
          best = rock
        }
      }
    }
    return best
  }

  function tell(type: RockEvent["type"], { seen }: Rock) {
    event.type = type
    event.id = seen.id
    event.x = seen.x
    event.y = seen.y
    event.radius = seen.radius
    onEvent?.(event)
  }

  /** The first shot makes the crack, where it fell; the next ones open it further. */
  function breakAt(rock: Rock, x: number, y: number) {
    const share = rock.hits / HITS[rock.seen.size]
    if (rock.crack) {
      rock.crack.reach = 0.4 + 2 * share
      rock.crack.flash = 0.01
      return
    }
    const at: [number, number, number] = [0, 0, 1]
    for (const near of [1, 0.8, 0.6, 0.35, 0]) if (rock.painter?.touch(x * near, y * near, at)) break
    const from = unit(at)
    const first = unit(cross(from, [chance() - 0.5, chance() - 0.5, chance() - 0.5]))
    const side = cross(from, first)
    rock.crack = {
      at: from, reach: 0.4 + 2 * share, flash: 0.01,
      ways: [first, unit([side[0] + first[0] * 0.4, side[1] + first[1] * 0.4, side[2] + first[2] * 0.4])],
    }
  }

  /** The halves of a rock take its place, turned as it was, and leave each other along the way it broke. */
  function split(rock: Rock, ux: number, uy: number) {
    const m = viewMatrix(rock.pose)
    for (const half of rock.halves!) {
      half.solid ??= rockShape(half.shape, half.part)
      const { home } = half.solid
      const [hx, hy] = [m[0] * home[0] + m[1] * home[1] + m[2] * home[2], m[3] * home[0] + m[4] * home[1] + m[5] * home[2]]
      const length = Math.hypot(hx, hy) || 1
      whole(half)
      half.gone = false
      const { body } = half
      body.x = rock.body.x + (hx * rock.length) / 2
      body.y = rock.body.y + (hy * rock.length) / 2
      body.vx = rock.body.vx + (hx / length) * SPLIT_SPEED + ux * 12
      body.vy = rock.body.vy + (hy / length) * SPLIT_SPEED + uy * 12
      const way = half.part === "left" ? -1 : 1
      body.cruiseX = rock.body.cruiseX * 0.6 + (hx / length) * 6
      body.cruiseY = rock.body.cruiseY * 0.6 + (hy / length) * 6
      Object.assign(half.pose, rock.pose)
      half.spin = way * 0.9
      half.sway = way * 0.5
      screen(body, half.seen)
      picture(half, Infinity)
    }
  }

  /** Everything goes, with its memory. */
  function drop() {
    for (const rock of [...rocks, ...halves]) {
      if (rock.canvas) {
        rock.canvas.width = rock.canvas.height = 0
        rock.canvas.remove()
      }
      rock.canvas = rock.painter = rock.move = null
      rock.shown = false
    }
    for (const { stage } of openings) stage.dispose()
    openings = []
    sheets?.dispose()
    sheets = null
    inSight.length = chores.length = 0
  }

  return {
    get count() {
      return rocks.length
    },
    resize(next) {
      const was = room
      room = next
      const kind = ({ view }: Room) => Math.min(view.width, view.height) < PHONE_PX
      if (!was || kind(was) !== kind(next)) return populate(next)
      if (was.dpr !== next.dpr) drop()
      for (const { body } of [...rocks, ...halves]) {
        body.x *= next.world.width / was.world.width
        body.y *= next.world.height / was.world.height
      }
    },
    setKeepOut(boxes) {
      keepOut = boxes
      // Before anyone has looked, they start again somewhere free.
      if (room && !looked) populate(room)
    },
    frame(now, moved) {
      offset.x = moved.x
      offset.y = moved.y
      if (!room || !visible) return false
      const dt = last === null ? 0 : Math.min(Math.max((now - last) / 1000, 0), 0.1)
      last = now
      looked = true
      clock += dt
      farDue += dt
      if (farDue >= FAR_S) {
        stepFar(farDue)
        farDue = 0
      }
      inSight.length = 0
      let still = true
      for (const list of [rocks, halves]) {
        for (const rock of list) {
          if (rock.gone) continue
          screen(rock.body, rock.seen)
          if (!isInSight(rock.seen, rock.body.radius)) {
            put(rock, false)
            continue
          }
          stepSeen(rock, dt)
          if (rock.gone) continue
          screen(rock.body, rock.seen)
          picture(rock, now)
          if (!rock.painter) continue
          inSight.push(rock.seen)
          if (!reduced || rock.seen.fading) still = false
          if (!reduced) for (const other of rocks) if (other !== rock && other.shown && !other.gone && other !== rock.whole) partFrom(rock, other, dt)
        }
      }
      const opened = stepOpenings(dt)
      chores.shift()?.()
      return opened || !still || chores.length > 0
    },
    seen: () => inSight,
    nearest(to) {
      if (!room || !visible) return null
      const { world } = room
      let best: (Point & { radius: number }) | null = null
      let least = Infinity
      for (const { gone, body } of [...rocks, ...halves]) {
        if (gone) continue
        const [dx, dy] = [apart(to.x, body.x + offset.x, world.width), apart(to.y, body.y + offset.y, world.height)]
        const distance = Math.hypot(dx, dy)
        if (distance >= least) continue
        least = distance
        best = { x: to.x + dx, y: to.y + dy, radius: body.radius }
      }
      return best
    },
    hit(x, y, vx, vy) {
      if (!room || !visible) return null
      const rock = find(x, y)
      if (!rock) return null
      const { body, seen } = rock
      const speed = Math.hypot(vx, vy) || 1
      const [ux, uy] = [vx / speed, vy / speed]
      const [dx, dy] = [x - seen.x, y - seen.y]
      const along = Math.atan2(uy, ux)
      rock.hits++
      const size = Math.min(body.radius / 44, 1)
      if (rock.hits < HITS[seen.size]) {
        seen.state = "cracked"
        breakAt(rock, dx, dy)
        // Once cracked, it is likely to split.
        for (const half of rock.halves ?? []) {
          if (half.painter || reduced) continue
          chores.push(() => (half.solid ??= rockShape(half.shape, half.part)), () => ready(half))
        }
        rock.picturedAt = -Infinity
        if (!reduced) {
          const light = 0.4 + massOf(body.radius)
          body.vx += (ux * 36) / light
          body.vy += (uy * 36) / light
          const side = dx * uy - dy * ux >= 0 ? -1 : 1
          rock.spin += (side * (1.5 + chance())) / light
          rock.sway += ((chance() - 0.5) * 2.4) / light
          open(rock, "chips", { x: dx, y: dy }, along)
        }
        sound?.play("crack", 0.6 + 0.4 * size)
        tell("crack", rock)
        return "cracked"
      }
      const splits = seen.size === "large" && rock.halves !== null && !reduced
      if (!splits) form = pickForm(chance, form)
      open(rock, reduced ? "calm" : splits ? "cut" : form!, { x: 0, y: 0 }, along)
      sound?.play("glass", 0.55 + 0.45 * size)
      if (splits) split(rock, ux, uy)
      remove(rock)
      if (splits) rock.until = Infinity
      const at = inSight.indexOf(seen)
      if (at >= 0) inSight.splice(at, 1)
      if (splits) for (const half of rock.halves!) inSight.push(half.seen)
      tell(splits ? "split" : "open", rock)
      return splits ? "split" : "opened"
    },
    touch(by) {
      if (!room || !visible) return null
      for (const list of [halves, rocks]) {
        for (const { gone, shown, seen, body } of list) {
          if (gone || !shown || seen.fading) continue
          const [dx, dy] = [by.x - seen.x, by.y - seen.y]
          const distance = Math.hypot(dx, dy) || 1
          const over = body.radius * 0.9 + by.radius - distance
          if (over <= 0) continue
          const [nx, ny] = [dx / distance, dy / distance]
          const closing = -((by.vx - body.vx) * nx + (by.vy - body.vy) * ny)
          if (closing <= 0) continue
          const mass = massOf(body.radius)
          if (!reduced) {
            const push = (closing * 0.75 + 10) / (1 + mass)
            body.vx -= nx * push
            body.vy -= ny * push
            // It goes on by its side: on the course it had it would come back at it.
            if (body.cruiseX * nx + body.cruiseY * ny > 0) {
              const pace = Math.hypot(body.cruiseX, body.cruiseY)
              const side = body.cruiseY * nx - body.cruiseX * ny >= 0 ? pace : -pace
              body.cruiseX = -ny * side
              body.cruiseY = nx * side
            }
          }
          const back = Math.min((closing * mass) / (1 + mass) + 26, 150)
          bounce.x = nx * back
          bounce.y = ny * back
          return bounce
        }
      }
      return null
    },
    setReduced(next) {
      reduced = next
    },
    setQuality(level) {
      quality = Math.min(Math.max(Math.round(level), 0), PICTURE_MS.length - 1)
      for (const { burst } of openings) burst.setQuality(quality)
    },
    show(on) {
      if (on === visible) return
      visible = on
      last = null
      if (on) return
      inSight.length = 0
      for (const rock of [...rocks, ...halves]) put(rock, false)
      for (const { burst, stage } of openings) {
        burst.clear()
        stage.show(false)
      }
    },
    dispose() {
      drop()
      rocks = []
      halves = []
      room = null
    },
  }
}
