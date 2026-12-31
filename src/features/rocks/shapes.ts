import { createChance } from "@/features/ship/particles/emitters"
import { createMeshBuilder, type Mesh, type Vec3 } from "@/features/ship/solid/mesh"

/**
 * Rocks as solids: a few flat faces with their edges worn round, some dents, and veins that cross them. Each one can be
 * parted in two along its first vein. In units of half a rock, like a ship.
 */
export const SHAPES = 5
export type RockPart = "whole" | "left" | "right"

/** A vein is where a slightly wavy sheet crosses the rock: how far a point is from that sheet, over `n`. */
export interface Vein {
  n: Vec3
  off: number
  /** Which way it waves, how much, and where it starts. */
  wave: Vec3
  sway: number
  phase: number
}

export interface RockShape {
  mesh: Mesh
  veins: readonly Vein[]
  /** The bare face of a half: which way it looks, how far from the half's centre, and how wide. */
  cut: { n: Vec3; at: number; radius: number } | null
  /** Where its centre is in the whole rock. */
  home: Vec3
}

const AROUND = 22
/** Bands from a pole to the cut. */
const ALONG = 7
/** How sharp an edge between two faces stays. */
const WORN = 20
/** `x` to the power of `WORN`, by hand: this runs for every face at thousands of points. */
const worn = (x: number) => {
  if (x <= 0) return 0
  const four = x * x * x * x
  const eight = four * four
  return eight * eight * four
}
/** The centre of a half is this far from the cut, as a share of how far it reaches. */
const MIDDLE = 0.375

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = ([x, y, z]: Vec3): Vec3 => {
  const length = Math.hypot(x, y, z) || 1
  return [x / length, y / length, z / length]
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** How far a point is from the sheet of a vein. */
export function veinAt({ n, off, wave, sway, phase }: Vein, x: number, y: number, z: number): number {
  return n[0] * x + n[1] * y + n[2] * z - off + sway * Math.sin((wave[0] * x + wave[1] * y + wave[2] * z) * 4 + phase)
}

interface Plan {
  reach(way: Vec3): number
  veins: readonly Vein[]
  cut: Vec3
}

const plans = new Map<number, Plan>()
/** The same for the whole rock and for its halves. */
function planOf(index: number): Plan {
  let known = plans.get(index)
  if (!known) plans.set(index, (known = plan(index)))
  return known
}

function plan(index: number): Plan {
  const chance = createChance(71 + index * 13)
  const way = (): Vec3 => {
    const z = chance() * 2 - 1
    const turn = chance() * Math.PI * 2
    const r = Math.sqrt(1 - z * z)
    return [r * Math.cos(turn), r * Math.sin(turn), z]
  }
  // Faces spread evenly and then moved: few and large, so it reads as stone and not as a ball.
  const count = 8 + (index % 3) * 2
  const stretch: Vec3 = [1, 0.76 + 0.16 * chance(), 0.68 + 0.2 * chance()]
  const faces = Array.from({ length: count }, (_, i) => {
    const z = 1 - (2 * (i + 0.5)) / count
    const [r, turn] = [Math.sqrt(1 - z * z), i * 2.399963 + index]
    const [jx, jy, jz] = way()
    const n = unit([r * Math.cos(turn) + jx * 0.34, r * Math.sin(turn) + jy * 0.34, z + jz * 0.34])
    const far = Math.hypot(n[0] * stretch[0], n[1] * stretch[1], n[2] * stretch[2])
    return { n, at: far * (0.66 + 0.32 * chance()) }
  })
  const dents = Array.from({ length: 3 }, () => ({ n: way(), deep: 0.1 + 0.12 * chance(), wide: 9 + 12 * chance() }))
  const raw = (d: Vec3) => {
    // Nothing sticks out past a ball around it all.
    let sum = 1
    for (const { n, at } of faces) sum += worn(dot(d, n) / at)
    let r = sum ** (-1 / WORN)
    for (const { n, deep, wide } of dents) r *= 1 - deep * Math.exp((dot(d, n) - 1) * wide)
    return r
  }
  let most = 0
  for (let i = 0; i < 700; i++) {
    const z = 1 - (2 * (i + 0.5)) / 700
    const r = Math.sqrt(1 - z * z)
    most = Math.max(most, raw([r * Math.cos(i * 2.399963), r * Math.sin(i * 2.399963), z]))
  }
  // Across its longest side, so both halves are stout.
  const cut = unit([1, 0.34 * (chance() - 0.5), 0.5 * (chance() - 0.5)])
  const veins: Vein[] = [{ n: cut, off: 0, wave: way(), sway: 0.035, phase: chance() * 6 }]
  for (let i = 0; i < 2; i++) {
    const n = unit(cross(cut, way()))
    veins.push({ n: unit([n[0] + cut[0] * 0.3, n[1] + cut[1] * 0.3, n[2] + cut[2] * 0.3]), off: (i ? -1 : 1) * (0.12 + 0.2 * chance()), wave: way(), sway: 0.11, phase: chance() * 6 })
  }
  return { reach: (d) => (raw(d) / most) * 0.97, veins, cut }
}

function build(index: number, part: RockPart): RockShape {
  const { reach, veins, cut } = planOf(index)
  const a = unit(cross(cut, Math.abs(cut[2]) < 0.8 ? [0, 0, 1] : [0, 1, 0]))
  const b = cross(cut, a)
  /** A point of the surface: `down` from the pole (0) to the cut (1) and on to the other pole (2). */
  const at = (down: number, k: number): Vec3 => {
    const [angle, turn] = [(down * Math.PI) / 2, (k / AROUND) * Math.PI * 2]
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const [ca, sa] = [Math.cos(turn) * s, Math.sin(turn) * s]
    const way: Vec3 = [cut[0] * c + a[0] * ca + b[0] * sa, cut[1] * c + a[1] * ca + b[1] * sa, cut[2] * c + a[2] * ca + b[2] * sa]
    const r = reach(way)
    return [way[0] * r, way[1] * r, way[2] * r]
  }
  const [from, to] = part === "whole" ? [0, 2] : part === "right" ? [0, 1] : [1, 2]
  const bands = part === "whole" ? ALONG * 2 : ALONG
  const side = part === "whole" ? 0 : part === "right" ? 1 : -1
  const pole = at(side < 0 ? 2 : 0, 0)
  const home: Vec3 = side === 0 ? [0, 0, 0] : [pole[0] * MIDDLE, pole[1] * MIDDLE, pole[2] * MIDDLE]
  const points: Vec3[] = []
  const rings: number[] = []
  for (let i = 0; i <= bands; i++) {
    const down = from + ((to - from) * i) / bands
    rings.push(points.length)
    const isPole = down < 1e-6 || down > 2 - 1e-6
    for (let k = 0; k < (isPole ? 1 : AROUND); k++) points.push(at(down, k))
  }
  const faces: Vec3[] = []
  for (let i = 0; i < bands; i++) {
    const [p, q] = [rings[i], rings[i + 1]]
    const [np, nq] = [(rings[i + 1] ?? points.length) - p, (rings[i + 2] ?? points.length) - q]
    for (let k = 0; k < AROUND; k++) {
      const next = (k + 1) % AROUND
      if (np > 1) faces.push([p + k, p + next, q + (nq > 1 ? next : 0)])
      if (nq > 1) faces.push([p + (np > 1 ? k : 0), q + (nq > 1 ? next : 0), q + k])
    }
  }
  const local = (p: Vec3): Vec3 => [p[0] - home[0], p[1] - home[1], p[2] - home[2]]
  const builder = createMeshBuilder()
  builder.surface(points.map(local), faces, "hull")
  if (side === 0) return { mesh: builder.build(), veins, cut: null, home }

  // The face it broke along, apart from the rest so its border is an edge.
  const rim = Array.from({ length: AROUND }, (_, k) => at(1, k))
  const flat: Vec3[] = [...rim, ...rim.map((p): Vec3 => [p[0] * 0.5, p[1] * 0.5, p[2] * 0.5]), [0, 0, 0]]
  const inner: Vec3[] = []
  for (let k = 0; k < AROUND; k++) {
    const next = (k + 1) % AROUND
    inner.push([k, next, AROUND + next], [k, AROUND + next, AROUND + k], [AROUND + k, AROUND + next, AROUND * 2])
  }
  builder.surface(flat.map(local), inner, "trim")
  const n: Vec3 = [-cut[0] * side, -cut[1] * side, -cut[2] * side]
  const radius = rim.reduce((sum, p) => sum + Math.hypot(...p), 0) / AROUND
  return { mesh: builder.build(), veins, cut: { n, at: -dot(home, n), radius }, home }
}

const built = new Map<string, RockShape>()
/** Built the first time it is asked for, then shared. */
export function rockShape(index: number, part: RockPart): RockShape {
  const key = `${index % SHAPES}${part}`
  let shape = built.get(key)
  if (!shape) {
    shape = build(index % SHAPES, part)
    built.set(key, shape)
  }
  return shape
}
