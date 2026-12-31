import type { Chance } from "@/features/ship/particles/emitters"

/** What the characters of a rock draw in the air before they fall in. The last one is seldom seen. */
export const FORM_IDS = ["flor", "galaxia", "prisma", "orbitas", "cubo"] as const
export type FormId = (typeof FORM_IDS)[number]
export const RARE: FormId = "cubo"
const RARE_SHARE = 0.08

/** The next one: never the same twice in a row. */
export function pickForm(chance: Chance, last: FormId | null): FormId {
  if (last !== RARE && chance() < RARE_SHARE) return RARE
  const others = FORM_IDS.filter((id) => id !== RARE && id !== last)
  return others[Math.min(Math.floor(chance() * others.length), others.length - 1)]
}

/** Where one character hangs, in reaches from the centre. The same object for all of them, written again for each. */
export interface Hang {
  x: number
  y: number
  /** From -1, behind, to 1, in front. */
  near: number
  /** Round the prism (looks.ts); below 0 it is white. */
  hue: number
  /** The way its line runs there. */
  angle: number
  /** Which form, which way the shot went, and how far it has turned. */
  prepare(id: FormId, shot: number, turn: number): void
  /** `share` (0 to 1) is its place along the form; `luck` its own chance. */
  seat(share: number, luck: number): void
}

const TAU = Math.PI * 2
const PETALS = 5
/** How far back the form leans, as something round seen in perspective. */
const LEAN = 0.46
/** The rings of `orbitas`: how large, how each one is tilted, and how fast it goes. */
const ORBITS = [
  { r: 1.04, tilt: 1.2, roll: 0.5, pace: 1, share: 0.42, hue: 0 },
  { r: 0.84, tilt: 1.28, roll: -0.72, pace: -1.3, share: 0.34, hue: 2 },
  { r: 0.6, tilt: 1.05, roll: 1.62, pace: 1.7, share: 0.24, hue: 4 },
] as const
/** The bands of `prisma`, from the inside: how far, how wide each one opens, and how much of it all it takes. */
const BANDS = [
  { r: 0.5, open: 0.92, share: 0.15, hue: -1 },
  { r: 0.72, open: 0.98, share: 0.22, hue: 0 },
  { r: 0.93, open: 1.02, share: 0.29, hue: 2 },
  { r: 1.14, open: 1.05, share: 0.34, hue: 4 },
] as const

/** A cube within a cube: sixteen corners in four dimensions, and the thirty-two edges between those one step apart. */
const EDGES: readonly (readonly [number, number])[] = Array.from({ length: 16 }, (_, a) =>
  [1, 2, 4, 8].filter((bit) => !(a & bit)).map((bit) => [a, a | bit] as const),
).flat()

export function createHang(): Hang {
  let form: FormId = "flor"
  let shot = 0
  let turn = 0
  const corners = Array.from({ length: 16 }, () => ({ x: 0, y: 0, near: 0, w: 0 }))

  function turnCube() {
    const [a, b, c] = [0.5 + turn * 0.75, 0.62, 0.5 + turn * 0.4]
    const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]
    for (let i = 0; i < 16; i++) {
      const at = [1, 2, 4, 8].map((bit) => (i & bit ? 1 : -1))
      // It turns through the fourth dimension, which is what brings the inner cube out.
      const [x4, w] = [at[0] * ca - at[3] * sa, at[0] * sa + at[3] * ca]
      const deep = 1 / (2.5 - w)
      const [x, y, z] = [x4 * deep, at[1] * deep, at[2] * deep]
      const [x1, z1] = [x * cc - z * sc, x * sc + z * cc]
      const [y2, z2] = [y * cb - z1 * sb, y * sb + z1 * cb]
      const near = 2.6 / (2.6 - z2)
      const corner = corners[i]
      corner.x = x1 * near * 0.96
      corner.y = y2 * near * 0.96
      corner.near = Math.min(Math.max(z2 * 1.4, -1), 1)
      corner.w = w
    }
  }

  const hang: Hang = {
    x: 0, y: 0, near: 0, hue: 0, angle: 0,
    prepare(id, way, turned) {
      form = id
      shot = way
      turn = turned
      if (id === "cubo") turnCube()
    },
    seat(share, luck) {
      SEATS[form](share, luck)
    },
  }

  /** Petals drawn by their outline, one flower inside another. */
  function flor(share: number, luck: number) {
    const layer = luck < 0.52 ? 0 : luck < 0.84 ? 1 : 2
    const size = [1.12, 0.74, 0.3][layer]
    const a = share * TAU
    const lean = layer === 1 ? Math.PI / PETALS : 0
    const wave = Math.cos((PETALS / 2) * (a + lean))
    const r = size * (layer === 2 ? 1 : 0.16 + 0.84 * Math.abs(wave) ** 0.72)
    const angle = a + turn * (layer === 1 ? -0.34 : 0.42)
    hang.x = Math.cos(angle) * r
    hang.y = Math.sin(angle) * r
    // Along the outline: straight out beside a petal, across at its tip.
    const slope = layer === 2 ? 0 : -size * 0.84 * 0.72 * Math.max(Math.abs(wave), 0.08) ** -0.28 * (PETALS / 2) * Math.sin((PETALS / 2) * (a + lean)) * Math.sign(wave || 1)
    hang.angle = angle + Math.atan2(r, slope)
    hang.near = layer === 1 ? -0.2 : 0.5
    hang.hue = layer === 2 ? -1 : layer === 1 ? 0.4 + r * 1.6 : Math.max(r - 0.25, 0) * 4.6
  }

  /** Two arms and a bright middle, seen from the side. */
  function galaxia(share: number, luck: number) {
    const arm = share < 0.5 ? 0 : 1
    const s = (share * 2) % 1
    const loose = (luck - 0.5) * (0.1 + 0.16 * s)
    const r = 0.1 + 1.12 * s ** 0.72 + loose
    const angle = arm * Math.PI + 4.3 * s ** 0.62 + turn * 0.9 + loose
    const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r]
    const [c, k] = [Math.cos(-0.42), Math.sin(-0.42)]
    hang.x = x * c - y * LEAN * k
    hang.y = x * k + y * LEAN * c
    const [tx, ty] = [-Math.sin(angle) + 0.35 * Math.cos(angle), (Math.cos(angle) + 0.35 * Math.sin(angle)) * LEAN]
    hang.angle = Math.atan2(tx * k + ty * c, tx * c - ty * k)
    hang.near = y
    hang.hue = s < 0.16 ? -1 : (s - 0.16) * 5
  }

  /** The light of the shot, split: four bows open the way it went, white first. */
  function prisma(share: number, luck: number) {
    let left = (share * 7.31 + luck * 0.37) % 1
    let band = 0
    while (band < BANDS.length - 1 && left > BANDS[band].share) left -= BANDS[band++].share
    const { r, open, hue } = BANDS[band]
    const across = Math.min(left / BANDS[band].share, 1) * 2 - 1
    const angle = shot + across * open + Math.sin(turn * 0.9 + band * 0.5) * 0.07
    hang.x = Math.cos(shot) * -0.42 + Math.cos(angle) * r * 1.18
    hang.y = Math.sin(shot) * -0.42 + Math.sin(angle) * r * 1.18
    hang.angle = angle + Math.PI / 2
    hang.near = 0.7 - Math.abs(across)
    hang.hue = hue
  }

  /** Three rings, each on its own plane. */
  function orbitas(share: number, luck: number) {
    let left = luck
    let k = 0
    while (k < ORBITS.length - 1 && left > ORBITS[k].share) left -= ORBITS[k++].share
    const { r, tilt, roll, pace, hue } = ORBITS[k]
    const a = share * TAU + turn * pace * 0.8
    const [ct, st, cr, sr] = [Math.cos(tilt), Math.sin(tilt), Math.cos(roll), Math.sin(roll)]
    const [x, y] = [Math.cos(a) * r, Math.sin(a) * r]
    hang.near = (y * st) / r
    const close = 1 + hang.near * 0.12
    hang.x = (x * cr - y * ct * sr) * close
    hang.y = (x * sr + y * ct * cr) * close
    const [tx, ty] = [-Math.sin(a), Math.cos(a) * ct]
    hang.angle = Math.atan2(tx * sr + ty * cr, tx * cr - ty * sr)
    hang.hue = hue + hang.near * 0.5
  }

  function cubo(share: number, luck: number) {
    // Its corners shine.
    const edge = EDGES[Math.min(Math.floor(share * EDGES.length), EDGES.length - 1)]
    const [p, q] = [corners[edge[0]], corners[edge[1]]]
    const u = (share * EDGES.length) % 1
    hang.x = p.x + (q.x - p.x) * u
    hang.y = p.y + (q.y - p.y) * u
    hang.near = p.near + (q.near - p.near) * u
    hang.angle = Math.atan2(q.y - p.y, q.x - p.x)
    const deep = p.w + (q.w - p.w) * u
    hang.hue = u < 0.13 || u > 0.87 ? -1 : luck < 0.06 ? -1 : 2 - deep * 1.45
  }

  const SEATS: Record<FormId, (share: number, luck: number) => void> = { flor, galaxia, prisma, orbitas, cubo }
  return hang
}
