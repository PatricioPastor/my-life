/** The rocks a device has opened, and how many of them one after another. `last` is when the last one opened (ms, the clock's). */
export interface Score {
  total: number
  best: number
  streak: number
  last: number
}

export const NO_SCORE: Score = { total: 0, best: 0, streak: 0, last: 0 }

/**
 * How long the next rock may take to open (ms). Flown perfectly from each rock to the nearest one, nine of ten open within
 * 5 s of the last on a desktop and within 9 s on a phone; someone who has to look for them takes about twice as long. So
 * twelve seconds are enough to begin, and they tighten a little with each rock, down to what a good hand can still keep.
 */
const FIRST_MS = 12_000
const TIGHTER_MS = 500
const LEAST_MS = 7000
export const windowOf = (streak: number) => Math.max(FIRST_MS - TIGHTER_MS * Math.max(streak - 1, 0), LEAST_MS)

/** Whether the next rock still counts as one more of the streak. A clock that was put back ends it. */
export const lives = ({ streak, last }: Score, now: number) => streak > 0 && now >= last && now - last < windowOf(streak)

/** One more rock. */
export function counted(score: Score, now: number): Score {
  const streak = lives(score, now) ? score.streak + 1 : 1
  return { total: score.total + 1, best: Math.max(score.best, streak), streak, last: now }
}

/** Two in a row happen by themselves. */
const FROM = 3
/** A streak has just gone past the best one there was when it began. True once in each run. */
export const isRecord = (streak: number, before: number) => streak === Math.max(before + 1, FROM)

const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0)

/** What was kept, if it can be true: a streak only while it is in time, and nothing larger than the rocks there were. */
export function parseScore(raw: string | null, now: number): Score {
  let kept: Partial<Record<keyof Score, unknown>> | null
  try {
    kept = JSON.parse(raw ?? "null")
  } catch {
    return NO_SCORE
  }
  const total = count(kept?.total)
  if (total === 0) return NO_SCORE
  const streak = Math.min(count(kept!.streak), total)
  const score = { total, best: Math.max(Math.min(count(kept!.best), total), streak), streak, last: count(kept!.last) }
  return lives(score, now) ? score : { ...score, streak: 0 }
}

const EVERY = 5
/** What is worth telling someone who cannot see the count, once in a while; empty when it is nothing. */
export function milestone({ total, streak }: Score, record: boolean): string {
  if (record) return `Nueva mejor racha: ${streak}.`
  if (streak > 0 && streak % EVERY === 0) return `Racha de ${streak}.`
  return total === 10 || total === 50 || total % 100 === 0 ? `${total} rocas.` : ""
}
