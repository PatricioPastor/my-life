import type { Offset, Size } from "./world"

/** One at a time and far between: every so many seconds there may be one, and how long it is there. */
export const COMET_EVERY_S = 23
export const COMET_LASTS_S = 1.5
/** Which way its tail lies: it goes down and to the left. The same for all, as in a print. */
export const COMET_WAY = [0.8, 0.6] as const
const SPEED = 520
const FADES_S = 0.45

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 3.7) * 43758.5453
  return v - Math.floor(v)
}

export interface Comet {
  /** Which one it is. */
  id: number
  /** Its head on the screen, CSS px, y up. */
  head: Offset
  tail: number
  /** How much of it there is: it grows out of nothing and goes back to it. */
  light: number
}

/** The comet of this moment, if there is one. It crosses a part of the upper sky and is gone before it gets anywhere. */
export function cometAt(time: number, { width, height }: Size): Comet | null {
  const id = Math.floor(time / COMET_EVERY_S)
  const age = time - id * COMET_EVERY_S - 6 - hash(id) * (COMET_EVERY_S - 10)
  if (age < 0 || age > COMET_LASTS_S) return null
  const from = { x: (0.25 + 0.7 * hash(id + 0.3)) * width, y: (0.6 + 0.35 * hash(id + 0.6)) * height }
  const size = 0.6 + 0.6 * hash(id + 0.9)
  const light = Math.min(age / FADES_S, (COMET_LASTS_S - age) / FADES_S, 1)
  return {
    id, light, tail: 230 * size * Math.min(0.4 + age * 1.4, 1),
    head: { x: from.x - COMET_WAY[0] * SPEED * size * age, y: from.y - COMET_WAY[1] * SPEED * size * age },
  }
}
