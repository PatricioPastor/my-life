import type { Box } from "@/features/ship/aboard/calm-spot"
import type { Point } from "@/features/ship/flight/flight"
import { createChance } from "@/features/ship/particles/emitters"

export interface Span {
  width: number
  height: number
}

/**
 * Where no rock goes, in CSS px, y down. A star, a name or the planet hangs in the sky: its box is where it is with the
 * sky at rest. A control stays on the screen while the sky moves: it is `fixed`.
 */
export interface KeepOut extends Box {
  fixed?: boolean
}

/** Something that floats: where it is with the sky at rest, how it moves now, and the pace it always goes back to. */
export interface Drifter extends Point {
  vx: number
  vy: number
  cruiseX: number
  cruiseY: number
  radius: number
}

/** The air a rock keeps from what it goes round, and how far from that it starts to turn. */
const AIR = 10
const BAND = 84
/** How fast it takes another course, per second: on open sky, and beside something. */
const CALMS = 0.5
const TURNS = 1.9
/** Something that comes over a rock takes it along by its side; deeper in than this, the rock cannot be there at all. */
const DEEP = 42
const SLOWEST = 4
const FASTEST = 12

/** The same place in the lap that starts at `from`. */
export const wrapped = (v: number, span: number, from = 0) => from + ((((v - from) % span) + span) % span)
/** From one place to another, the short way round. */
export const apart = (from: number, to: number, span: number) => wrapped(to - from, span, -span / 2)

/** From the nearest point of a box to a rock; written here so a frame makes no garbage. */
const gap = { x: 0, y: 0, distance: 0, inside: false }
function measure(d: Drifter, box: KeepOut, world: Span, offset: Point): void {
  const [halfW, halfH] = [(box.right - box.left) / 2, (box.bottom - box.top) / 2]
  const moved = box.fixed ? 1 : 0
  const x = apart(box.left + halfW, d.x + offset.x * moved, world.width)
  const y = apart(box.top + halfH, d.y + offset.y * moved, world.height)
  const [outX, outY] = [Math.abs(x) - halfW, Math.abs(y) - halfH]
  const [sideX, sideY] = [x < 0 ? -1 : 1, y < 0 ? -1 : 1]
  gap.inside = outX < 0 && outY < 0
  if (gap.inside) {
    // The nearest way out.
    const wide = outX > outY
    gap.x = wide ? sideX : 0
    gap.y = wide ? 0 : sideY
    gap.distance = Math.max(outX, outY)
    return
  }
  const [dx, dy] = [Math.max(outX, 0), Math.max(outY, 0)]
  gap.distance = Math.hypot(dx, dy)
  gap.x = (dx / (gap.distance || 1)) * sideX
  gap.y = (dy / (gap.distance || 1)) * sideY
}

export function isKeptOut(d: Drifter, world: Span, boxes: readonly KeepOut[], offset: Point): boolean {
  return boxes.some((box) => {
    measure(d, box, world, offset)
    return gap.distance < d.radius
  })
}

const REST: Point = { x: 0, y: 0 }

/**
 * One step of its drift. It turns before it reaches what it has to leave free, follows its side, and goes on. False when
 * there is no free place beside it. Without an `offset` (out of sight) what stays on the screen does not count.
 */
export function advance(d: Drifter, dt: number, world: Span, boxes: readonly KeepOut[], offset: Point | null): boolean {
  let [wantX, wantY] = [d.cruiseX, d.cruiseY]
  let turning = 0
  for (const box of boxes) {
    if (box.fixed && !offset) continue
    measure(d, box, world, offset ?? REST)
    const near = 1 - (gap.distance - d.radius - AIR) / BAND
    if (near <= 0) continue
    const inward = -(wantX * gap.x + wantY * gap.y)
    if (inward <= 0) continue
    const share = Math.min(near * 1.35, 1)
    const [tx, ty] = [-gap.y, gap.x]
    const going = d.vx * tx + d.vy * ty
    // Head on, the shorter side.
    const side = Math.abs(going) > 0.4 ? Math.sign(going) : sideOf(d, box, world, offset ?? REST, tx, ty)
    const speed = Math.hypot(wantX, wantY)
    const along = wantX * tx + wantY * ty
    const kept = along + (side * speed - along) * share
    wantX = kept * tx - gap.x * inward * (1 - share)
    wantY = kept * ty - gap.y * inward * (1 - share)
    turning = Math.max(turning, share)
  }
  // One that was pushed hard loses the most of it soon.
  const hurry = Math.hypot(d.vx - wantX, d.vy - wantY) * 0.006
  const rate = 1 - Math.exp(-(CALMS + hurry + (TURNS - CALMS) * turning) * dt)
  d.vx += (wantX - d.vx) * rate
  d.vy += (wantY - d.vy) * rate
  d.x += d.vx * dt
  d.y += d.vy * dt

  let free = true
  for (let pass = 0; pass < 4; pass++) {
    free = true
    for (const box of boxes) {
      if (box.fixed && !offset) continue
      measure(d, box, world, offset ?? REST)
      const over = d.radius + AIR * 0.6 - gap.distance
      if (over <= 0) continue
      free = false
      if (over > DEEP) return false
      d.x += gap.x * (over + 0.01)
      d.y += gap.y * (over + 0.01)
      const into = d.vx * gap.x + d.vy * gap.y
      if (into < 0) {
        d.vx -= gap.x * into
        d.vy -= gap.y * into
      }
    }
    if (free) break
  }
  d.x = wrapped(d.x, world.width)
  d.y = wrapped(d.y, world.height)
  return free
}

/** Which way round is shorter from the middle of its side. */
function sideOf(d: Drifter, box: KeepOut, world: Span, offset: Point, tx: number, ty: number): number {
  const moved = box.fixed ? 1 : 0
  const x = apart((box.left + box.right) / 2, d.x + offset.x * moved, world.width)
  const y = apart((box.top + box.bottom) / 2, d.y + offset.y * moved, world.height)
  return x * tx + y * ty >= 0 ? 1 : -1
}

export interface Scatter {
  seed: number
  world: Span
  radii: readonly number[]
  keepOut: readonly KeepOut[]
}

/** Every rock in its place: as far from the others as they fit, and out of everything that matters. */
export function scatter({ seed, world, radii, keepOut }: Scatter): Drifter[] {
  const chance = createChance(seed)
  const placed: Drifter[] = []
  for (const radius of radii) {
    const heading = chance() * Math.PI * 2
    const pace = SLOWEST + (FASTEST - SLOWEST) * chance()
    const [cruiseX, cruiseY] = [Math.cos(heading) * pace, Math.sin(heading) * pace * 0.7]
    const d: Drifter = { x: 0, y: 0, vx: cruiseX, vy: cruiseY, cruiseX, cruiseY, radius }
    let best = -Infinity
    let [x, y] = [0, 0]
    for (let i = 0; i < 40; i++) {
      d.x = chance() * world.width
      d.y = chance() * world.height
      if (isKeptOut({ ...d, radius: radius + AIR }, world, keepOut, REST)) continue
      let room = Infinity
      for (const other of placed) {
        room = Math.min(room, Math.hypot(apart(d.x, other.x, world.width), apart(d.y, other.y, world.height)) - other.radius - radius)
      }
      if (room > best) {
        best = room
        x = d.x
        y = d.y
      }
    }
    placed.push({ ...d, x, y })
  }
  return placed
}
