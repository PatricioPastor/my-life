import type { TrailId } from "../looks/trails"
import type { ParticleKind } from "./particles"

/** How the engines blow each trail. Speeds in px per second, times in seconds. */
export interface Exhaust {
  kind: ParticleKind
  /** How many a second at full thrust. */
  perS: number
  /** For what has to be a line: one every so many px of its way, whatever the speed, and never more than `perS`. */
  every?: number
  /** All the engines blow one, from the middle of them. */
  joined?: boolean
  /** How fast it leaves, and how much faster at full thrust; and how much of that is by chance. */
  push: number
  pushes: number
  uneven: number
  /** How wide the mouth is, how much it scatters, and how much of the ship's own speed it keeps. */
  wide: number
  scatter: number
  keeps: number
  /** How long it lasts, and how much longer at full thrust. */
  life: number
  lives: number
}

export const EXHAUSTS: Record<TrailId, Exhaust> = {
  juego: { kind: "exhaust", perS: 130, push: 90, pushes: 210, uneven: 0.25, wide: 1, scatter: 26, keeps: 0.35, life: 0.22, lives: 0.4 },
  fuego: { kind: "lick", perS: 84, push: 60, pushes: 190, uneven: 0.35, wide: 1.1, scatter: 20, keeps: 0.4, life: 0.24, lives: 0.38 },
  hielo: { kind: "crystal", perS: 46, push: 30, pushes: 70, uneven: 0.5, wide: 1.5, scatter: 62, keeps: 0.1, life: 0.3, lives: 0.36 },
  iris: { kind: "slice", perS: 80, every: 9, push: 70, pushes: 90, uneven: 0, wide: 0, scatter: 0, keeps: 0, life: 0.17, lives: 0.18 },
  burbujas: { kind: "bubble", perS: 34, push: 30, pushes: 70, uneven: 0.5, wide: 1.3, scatter: 46, keeps: 0.16, life: 0.34, lives: 0.36 },
  estrellas: { kind: "star", perS: 56, push: 30, pushes: 80, uneven: 0.6, wide: 1.3, scatter: 74, keeps: 0.14, life: 0.3, lives: 0.36 },
  pixeles: { kind: "pixel", perS: 92, push: 60, pushes: 120, uneven: 0.4, wide: 1.5, scatter: 22, keeps: 0.1, life: 0.2, lives: 0.36 },
  trenza: { kind: "strand", perS: 110, every: 5, joined: true, push: 60, pushes: 90, uneven: 0, wide: 0, scatter: 0, keeps: 0, life: 0.24, lives: 0.32 },
}
