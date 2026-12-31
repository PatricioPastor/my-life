import type { Chance } from "@/features/ship/particles/emitters"

/** A drop that leaves the rim and falls back, on the plane of the disc: its centre and its size, in radii. */
export interface Drop {
  x: number
  y: number
  radius: number
}

interface Life extends Drop {
  angle: number
  /** How far it gets, how long that takes, how far it is, and how much it goes round meanwhile. */
  reach: number
  lasts: number
  age: number
  drift: number
  large: number
}

export interface Drops {
  readonly all: readonly Readonly<Drop>[]
  /** `edge` says how far the rim is at an angle. Pulled (0 to 1), most of them leave toward `to`, farther and slower. */
  step(dt: number, edge: (angle: number) => number, pull: number, to: number): void
  /** They start somewhere on their way, so it never looks as if it had just begun. */
  spread(): void
}

/** Pulled, its drops get this much farther than their rim, in radii. */
export const FARTHEST = 0.66

export function createDrops(count: number, chance: Chance): Drops {
  const lives: Life[] = Array.from({ length: count }, () => ({ x: 0, y: 0, radius: 0, angle: 0, reach: 0, lasts: 1, age: 0, drift: 0, large: 0 }))
  function leave(drop: Life, pull: number, to: number) {
    const called = chance() < pull * 0.9
    drop.angle = called ? to + (chance() + chance() - 1) * 0.6 : chance() * Math.PI * 2
    drop.reach = called ? 0.26 + (FARTHEST - 0.34) * (0.4 + 0.6 * chance()) * pull : 0.09 + 0.17 * chance()
    drop.lasts = called ? 0.7 + 0.5 * chance() : 0.9 + 0.9 * chance()
    drop.large = called ? 0.1 + 0.06 * chance() : 0.06 + 0.05 * chance()
    drop.drift = 0.16 + 0.22 * chance()
    drop.age = 0
  }
  return {
    all: lives,
    step(dt, edge, pull, to) {
      for (const drop of lives) {
        drop.age += dt
        if (drop.age >= drop.lasts) leave(drop, pull, to)
        const t = drop.age / drop.lasts
        // Up quickly, a moment at the top, and back into the rim.
        const up = 1 - (2 * Math.min(t * 1.12, 1) - 1) ** 2
        const angle = drop.angle + drop.drift * (t - 0.5)
        const far = edge(angle) - 0.07 + (drop.reach + 0.07) * up
        drop.x = Math.cos(angle) * far
        drop.y = Math.sin(angle) * far
        drop.radius = drop.large * (1 - 0.35 * up)
      }
    },
    spread() {
      for (const drop of lives) {
        leave(drop, 0, 0)
        drop.age = drop.lasts * chance()
      }
    },
  }
}
