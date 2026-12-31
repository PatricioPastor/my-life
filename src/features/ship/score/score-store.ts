import { counted, isRecord, NO_SCORE, parseScore, type Score } from "./score"

/** All of the score is one entry of the device's storage, and every tab counts on the same one. */
export const SCORE_KEY = "ship-score"

let known: Score | null = null
/** Rocks that could not be written: the storage is full, or blocked. */
let unsaved = 0
/** The best streak there was when this one began; null when it began before this page. */
let before: number | null = null
const listeners = new Set<() => void>()

const tell = () => {
  for (const heard of [...listeners]) heard()
}
/** What is written now, by any tab. Null: it cannot be read. */
function written(): Score | null {
  try {
    return parseScore(localStorage.getItem(SCORE_KEY), Date.now())
  } catch {
    return null
  }
}
/** What is written, and what this page could not write. */
function latest(): Score {
  const kept = written()
  if (!kept) return known ?? NO_SCORE
  if (unsaved === 0 || !known) return kept
  const { streak, last } = known.last >= kept.last ? known : kept
  return { total: kept.total + unsaved, best: Math.max(known.best, kept.best), streak, last }
}

export const score = (): Score => (known ??= latest())
export const serverScore = (): Score => NO_SCORE

/** One more rock has opened. `record`: its streak has just gone past the best one there was. */
export function countRock(): { score: Score; record: boolean } {
  // Another tab may have written since this one looked.
  const was = latest()
  const now = counted(was, Date.now())
  if (now.streak === 1) before = was.best
  // One that began before this page and is already the best has said so.
  else before ??= was.streak >= was.best ? 0 : was.best
  known = now
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify(now))
    unsaved = 0
  } catch {
    unsaved++
  }
  tell()
  return { score: now, record: isRecord(now.streak, before) }
}

const onStorage = ({ key }: StorageEvent) => {
  // No key: everything was erased.
  if (key !== SCORE_KEY && key !== null) return
  if (key === null) unsaved = 0
  known = latest()
  tell()
}

export function subscribeScore(heard: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage)
  listeners.add(heard)
  return () => {
    listeners.delete(heard)
    if (listeners.size === 0) window.removeEventListener("storage", onStorage)
  }
}

export function forgetScoreForTests(): void {
  known = null
  before = null
  unsaved = 0
  listeners.clear()
  window.removeEventListener("storage", onStorage)
}
