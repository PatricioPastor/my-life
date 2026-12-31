/**
 * How the mouth of a portal opens and closes: how large it is, from a point to all of it. It has weight, so it goes past
 * its size and comes back, and it can be told to close while it opens, or the other way round, from wherever it is.
 */
export type MouthState = "closed" | "opening" | "open" | "closing"

export interface Mouth {
  readonly state: MouthState
  /** 1 is its size; at most `WIDEST`. */
  readonly size: number
  /** While it tears: how far it is from round, from 0. Below 0 it is long the other way. */
  readonly torn: number
  /** Seconds since the spark it leaves from, or goes out in; -1 when there is none. */
  readonly spark: number
  open(): void
  close(): void
  /** Straight to one end, with no show. */
  set(open: boolean): void
  step(dt: number): void
}

export const WIDEST = 1.2
/** The point of light before it tears, and the spark it leaves when it is gone. */
export const FIRST_S = 0.09
export const SPARK_S = 0.3
/** Its size is right, though it still trembles, this long after `open`; all of it is gone this long after `close`. */
export const OPENS_S = 0.5
export const CLOSES_S = 0.8

const STEP = 1 / 240
const STIFF = 150
const DRAG = 12.5
/** It takes a breath before it closes, and then it is faster the smaller it gets. */
const BREATH = 0.75
const SUCKS = 11
const POINT = 0.03

export function createMouth(): Mouth {
  let state: MouthState = "closed"
  let size = 0
  let speed = 0
  let torn = 0
  let spark = -1
  let age = 0
  let owed = 0

  function advance() {
    age += STEP
    if (spark >= 0) spark += STEP
    if (spark > SPARK_S) spark = -1
    if (state === "opening") {
      if (age < FIRST_S) return
      speed += (STIFF * (1 - size) - DRAG * speed) * STEP
      size = Math.max(size + speed * STEP, POINT)
      const since = age - FIRST_S
      torn = 0.62 * Math.exp(-since * 5.4) * Math.cos(since * 13)
      if (since > 0.5 && Math.abs(1 - size) < 0.004 && Math.abs(speed) < 0.05 && Math.abs(torn) < 0.012) {
        state = "open"
        size = 1
        speed = torn = 0
      }
    } else if (state === "closing") {
      if (size > 0) {
        speed -= (SUCKS + 46 * Math.max(1 - size, 0)) * STEP
        size += speed * STEP
        torn = -0.34 * Math.max(1 - size, 0) ** 2
        if (size > POINT) return
        size = 0
        speed = torn = 0
        spark = 0
      } else if (spark < 0) state = "closed"
    }
  }

  return {
    get state() {
      return state
    },
    get size() {
      return size
    },
    get torn() {
      return torn
    },
    get spark() {
      return spark
    },
    open() {
      if (state === "opening" || state === "open") return
      state = "opening"
      // One that was closing opens again from where it is.
      age = size > 0 ? FIRST_S : 0
      if (size === 0) spark = 0
    },
    close() {
      if (state === "closed" || state === "closing") return
      state = "closing"
      speed = size > 0.5 ? BREATH : 0
      if (size === 0) spark = Math.max(spark, 0)
    },
    set(open) {
      state = open ? "open" : "closed"
      size = open ? 1 : 0
      speed = torn = owed = 0
      spark = -1
    },
    step(dt) {
      if (state === "closed" || state === "open") return
      // Always the same steps, so it is the same at any frame rate.
      owed += dt
      while (owed >= STEP - 1e-9) {
        owed -= STEP
        advance()
      }
    },
  }
}
