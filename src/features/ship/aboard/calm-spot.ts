import type { Point } from "../flight/flight"

/** A box on the screen, in CSS px, y down. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
export interface Space {
  width: number
  height: number
}

/** The room a ship takes: what it covers around its centre, and the air it keeps from anything and from the edge. */
export interface Berth {
  size: number
  radius: number
  air: number
  edge: number
  /** There is no room here for the ship's aura: it goes without. */
  bare: boolean
}

/** A ship seen from any side stays inside this share of its length around its centre. */
const REACH = 0.56

export const berthFor = (size: number, reach = REACH): Berth => ({ size, radius: size * Math.max(reach, REACH), air: 14, edge: 10, bare: false })
/** Squeezed between things, it keeps just enough to touch none. */
export const tightBerth = (size: number): Berth => ({ size, radius: 23, air: 1, edge: 4, bare: true })

const NARROW_PX = 700
const SHORT_PX = 520
/**
 * The places a ship asks for on a screen, the best one first: at its size, and squeezed for where that does not fit. With
 * an aura (`reach`, a share of its length) it asks first for room for that too.
 */
export function berthsFor({ width, height }: Space, reach = 0): readonly [Berth, Berth] | readonly [Berth, Berth, Berth] {
  const small = width < NARROW_PX || height < SHORT_PX
  const [size, least] = small ? [68, 44] : [96, 52]
  if (reach <= REACH) return [berthFor(size), tightBerth(least)]
  return [berthFor(size, reach), { ...berthFor(size), bare: true }, tightBerth(least)]
}

export function distanceTo(p: Point, b: Box): number {
  const dx = p.x < b.left ? b.left - p.x : p.x > b.right ? p.x - b.right : 0
  const dy = p.y < b.top ? b.top - p.y : p.y > b.bottom ? p.y - b.bottom : 0
  return Math.hypot(dx, dy)
}

/** From a point to the nearest of the boxes. */
export function clearance(p: Point, boxes: readonly Box[]): number {
  let least = Infinity
  for (const b of boxes) least = Math.min(least, distanceTo(p, b))
  return least
}

/** The share of its air a parked ship keeps before it moves away. */
export const KEPT = 0.4

const inside = (p: Point, { width, height }: Space, room: number) =>
  p.x >= room && p.y >= room && p.x <= width - room && p.y <= height - room

/** Whether a ship may stay at a point. `kept` is the share of its air it has to keep: less for one already there. */
export function isClear(p: Point, boxes: readonly Box[], berth: Berth, space: Space, kept = 1): boolean {
  return inside(p, space, berth.radius + berth.edge * kept - 1) && clearance(p, boxes) >= berth.radius + berth.air * kept - 0.01
}

/** Air past which a spot is not any calmer. */
const CALM = 150
/** What a px of travel, and a px away from the middle of the view, are worth in air. */
const TRAVEL = 0.1
const ASIDE = 0.07

/** Where a ship is least in the way, near where it is (nearer the more `travel` costs); null when nowhere has room for it. */
export function calmSpot(space: Space, boxes: readonly Box[], berth: Berth, from: Point, travel = TRAVEL): Point | null {
  const room = berth.radius + berth.edge
  const least = berth.radius + berth.air
  const step = Math.max(berth.radius * 0.45, 11)
  const [cols, rows] = [Math.floor((space.width - 2 * room) / step), Math.floor((space.height - 2 * room) / step)]
  if (cols < 0 || rows < 0) return null
  // Both ends are tried, so a spot that only fits against an edge is found.
  const [dx, dy] = [(space.width - 2 * room) / Math.max(cols, 1), (space.height - 2 * room) / Math.max(rows, 1)]
  let best: Point | null = null
  let bestWorth = -Infinity
  for (let row = 0; row <= Math.max(rows, 1); row++) {
    for (let col = 0; col <= Math.max(cols, 1); col++) {
      const p = { x: room + col * dx, y: room + row * dy }
      const extra =
        Math.hypot(p.x - space.width / 2, p.y - space.height / 2) * ASIDE - Math.hypot(p.x - from.x, p.y - from.y) * travel
      if (extra + CALM <= bestWorth) continue
      const air = clearance(p, boxes)
      if (air < least) continue
      const worth = Math.min(air - berth.radius, CALM) + extra
      if (worth > bestWorth) {
        bestWorth = worth
        best = p
      }
    }
  }
  return best
}

/** On its way it may pass this much closer than it rests. */
const PASSING = 0.6
/** Crossing something costs more than any way round it. */
const CROSSING = 1e5

export interface Course {
  /** Where to fly to, one after another; the last is the destination. */
  stops: Point[]
  /** Whether it crosses nothing. */
  free: boolean
}

/** A way for the ship that goes round everything, and through something only when there is no way round. */
export function course(space: Space, boxes: readonly Box[], berth: Berth, from: Point, to: Point): Course {
  const wanted = berth.radius + berth.air * PASSING
  /** Leaving a place that has just been taken, nothing asks for more room than there was. */
  const needed = Math.min(wanted, Math.max(clearance(from, boxes), berth.radius), Math.max(clearance(to, boxes), berth.radius))
  /** Something is over it already: until it is out from under that, it is not crossing anything. */
  const escape = clearance(from, boxes) < needed - 0.5 ? berth.radius * 2.6 : 0
  const leaving = (p: Point) => escape > 0 && Math.hypot(p.x - from.x, p.y - from.y) <= escape
  const open = (a: Point, b: Point) => {
    const steps = Math.max(Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8), 1)
    for (let i = 0; i <= steps; i++) {
      if (clearance({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }, boxes) < needed - 0.5) return false
    }
    return true
  }
  if (open(from, to)) return { stops: [to], free: true }

  const cell = Math.max(berth.radius * 0.4, 12)
  const cols = Math.max(Math.ceil(space.width / cell), 1) + 1
  const rows = Math.max(Math.ceil(space.height / cell), 1) + 1
  const at = (i: number): Point => ({ x: (i % cols) * cell, y: Math.floor(i / cols) * cell })
  const nearest = (p: Point) =>
    Math.min(Math.max(Math.round(p.y / cell), 0), rows - 1) * cols + Math.min(Math.max(Math.round(p.x / cell), 0), cols - 1)
  const [start, end] = [nearest(from), nearest(to)]
  const costs = new Float64Array(cols * rows).fill(Infinity)
  const came = new Int32Array(cols * rows).fill(-1)
  const taxed = new Float32Array(cols * rows).fill(-1)
  /** Extra to pay for being at a cell: nothing in the open, a lot over something, more the deeper. */
  const tax = (i: number) => {
    if (taxed[i] < 0) {
      const short = needed + cell * 0.36 - clearance(at(i), boxes)
      taxed[i] = short > 0 ? CROSSING * (1 + short) : 0
    }
    return taxed[i]
  }
  const goal = at(end)
  const guess = (i: number) => Math.hypot((i % cols) * cell - goal.x, Math.floor(i / cols) * cell - goal.y)
  const queue = createQueue()
  costs[start] = 0
  queue.push(start, guess(start))
  for (let i = queue.pop(); i !== -1 && i !== end; i = queue.pop()) {
    const [col, row] = [i % cols, Math.floor(i / cols)]
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx === 0 && dy === 0) || col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) continue
        const next = (row + dy) * cols + col + dx
        const cost = costs[i] + cell * (dx && dy ? Math.SQRT2 : 1) + tax(next)
        if (cost >= costs[next]) continue
        costs[next] = cost
        came[next] = i
        queue.push(next, cost + guess(next))
      }
    }
  }
  const cells: Point[] = []
  let crossed = false
  for (let i = end; i !== -1 && i !== start; i = came[i]) {
    cells.push(at(i))
    crossed ||= i !== end && !leaving(at(i)) && tax(i) > 0
  }
  const points = [from, ...cells.reverse(), to]
  // The cells are only a sketch: from each point, straight to the farthest one in sight.
  const stops: Point[] = []
  let free = !crossed
  for (let i = 0; i < points.length - 1; ) {
    let next = points.length - 1
    while (next > i + 1 && !open(points[i], points[next])) next--
    if (free && !leaving(points[i]) && !open(points[i], points[next])) free = false
    stops.push(points[next])
    i = next
  }
  return { stops, free }
}

/** The smallest first. */
function createQueue() {
  const items: number[] = []
  const keys: number[] = []
  const swap = (a: number, b: number) => {
    ;[items[a], items[b]] = [items[b], items[a]]
    ;[keys[a], keys[b]] = [keys[b], keys[a]]
  }
  return {
    push(item: number, key: number) {
      let i = items.push(item) - 1
      keys.push(key)
      while (i > 0 && keys[(i - 1) >> 1] > keys[i]) {
        swap(i, (i - 1) >> 1)
        i = (i - 1) >> 1
      }
    },
    pop(): number {
      if (items.length === 0) return -1
      swap(0, items.length - 1)
      const top = items.pop()!
      keys.pop()
      for (let i = 0; ; ) {
        const [left, right] = [2 * i + 1, 2 * i + 2]
        let least = i
        if (left < keys.length && keys[left] < keys[least]) least = left
        if (right < keys.length && keys[right] < keys[least]) least = right
        if (least === i) return top
        swap(i, least)
        i = least
      }
    },
  }
}
