// How much the sky draws, decided from how long its frames take. Pure: the renderer feeds it frame times and reads the level.

export interface QualityLevel {
  /** Share of the full resolution, before it is fitted to the cell grid. */
  scale: number
  /** Frame rate cap; null follows the screen. */
  fps: number | null
}

export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { scale: 1, fps: null },
  { scale: 0.75, fps: null },
  { scale: 0.6, fps: null },
  { scale: 0.6, fps: 30 },
]

/** The lowest resolution; past it only the frame rate is left to give. */
const FLOOR = 2
const LAST = QUALITY_LEVELS.length - 1

/** Frames ignored after the start, a pause, a resize or a change of level. */
const SETTLE_MS = 400
/** The same when the sky is uncovered: the portal in front of it is still fading, and its frames are not the sky's. */
export const UNCOVER_MS = 1000
/** A gap this long is not a slow frame: the page was not running. */
const STALL_MS = 1000
/** Frames are judged in windows of this length, by the share of slow ones, so a few spikes never count. */
const WINDOW_MS = 600
const WINDOW_FRAMES = 8
const SLOW_WINDOWS = 2
/** Slower than about 45 fps; under the 30 fps cap, slower than about 22. */
const SLOW_MS = 22
const SLOW_CAPPED_MS = 45
/** So slow that waiting for a second window, or going one step at a time, only prolongs it. */
const SEVERE_MS = 45
const SEVERE_WINDOW_MS = 500
const SEVERE_FRAMES = 4
/** Smooth time before trying the next level up; each attempt that failed makes it four times longer. */
const RISE_MS = 6000
const MAX_FAILED_RISES = 2
/** The lowest resolution has to cut the frame time at least this much, or resolution was never the problem. */
const NO_GAIN = 0.85
const LOCK_MS = 60_000

interface FrameWindow {
  ms: number
  frames: number
  slow: number
  severe: number
}

export interface Quality {
  /** Index into QUALITY_LEVELS. */
  level: number
  quietUntil: number
  lastAt: number | null
  window: FrameWindow
  slowWindows: number
  calmMs: number
  /** Whether this level was reached by stepping up: if it turns out slow, that attempt failed. */
  risen: boolean
  failedRises: number
  /** Mean frame time at the full resolution when it was left; null once a lower level proved it helps. */
  fullMs: number | null
  /** Resolution did not help: stay at the full look until then. */
  lockedUntil: number
  locks: number
}

const EMPTY: FrameWindow = { ms: 0, frames: 0, slow: 0, severe: 0 }

export function startQuality(now: number, level = 0): Quality {
  return {
    level, quietUntil: now + SETTLE_MS, lastAt: null, window: EMPTY, slowWindows: 0, calmMs: 0,
    risen: false, failedRises: 0, fullMs: null, lockedUntil: 0, locks: 0,
  }
}

/** The sky was not drawing (hidden, another tab): keep the level, forget the unfinished judgement, let it settle. */
export function holdQuality(q: Quality, now: number, settleMs = SETTLE_MS): Quality {
  return { ...q, quietUntil: now + settleMs, lastAt: null, window: EMPTY, slowWindows: 0 }
}

/** Another canvas size is another cost: keep the level, but forget what failed at the old size. */
export function resizedQuality(q: Quality, now: number): Quality {
  return { ...holdQuality(q, now), calmMs: 0, risen: false, failedRises: 0, fullMs: null, lockedUntil: 0, locks: 0 }
}

/** Where to start on a device whose full-resolution frame costs `costMs` of GPU. The rest of a 60 Hz frame is the page's. */
export function guessLevel(costMs: number): number {
  if (costMs > 28) return LAST
  if (costMs > 17) return FLOOR
  return costMs > 11 ? 1 : 0
}

function stepDown(q: Quality, to: number, meanMs: number, now: number): Quality {
  return {
    ...holdQuality(q, now),
    level: to,
    calmMs: 0,
    risen: false,
    failedRises: q.failedRises + (q.risen ? 1 : 0),
    fullMs: q.level === 0 ? meanMs : q.fullMs,
  }
}

/** One slow verdict at the current level. */
function lower(q: Quality, meanMs: number, severe: boolean, now: number): Quality {
  if (q.level === LAST || now < q.lockedUntil) return { ...q, window: EMPTY, slowWindows: 0, calmMs: 0 }
  if (q.level < FLOOR) return stepDown(q, severe ? FLOOR : q.level + 1, meanMs, now)
  if (q.fullMs !== null && meanMs > q.fullMs * NO_GAIN) {
    // A browser capped at 30 fps, or a busy main thread: losing resolution buys nothing, so give the full look back.
    return {
      ...holdQuality(q, now), level: 0, calmMs: 0, risen: false, fullMs: null,
      lockedUntil: now + LOCK_MS * 4 ** q.locks, locks: q.locks + 1,
    }
  }
  return stepDown(q, LAST, meanMs, now)
}

/** A frame is about to be drawn at `now` (ms). Returns the next state; read `level` from it. */
export function frameDrawn(q: Quality, now: number): Quality {
  if (q.lastAt === null || now < q.quietUntil) return { ...q, lastAt: now }
  const interval = now - q.lastAt
  if (interval > STALL_MS) return { ...holdQuality(q, now), lastAt: now }

  const w: FrameWindow = {
    ms: q.window.ms + interval,
    frames: q.window.frames + 1,
    slow: q.window.slow + (interval > (q.level === LAST ? SLOW_CAPPED_MS : SLOW_MS) ? 1 : 0),
    severe: q.window.severe + (interval > SEVERE_MS ? 1 : 0),
  }
  const next = { ...q, lastAt: now, window: w }
  const mean = w.ms / w.frames

  if (w.ms >= SEVERE_WINDOW_MS && w.frames >= SEVERE_FRAMES && w.severe >= w.frames * 0.6) return lower(next, mean, true, now)
  if (w.ms < WINDOW_MS || w.frames < WINDOW_FRAMES) return next

  if (w.slow >= w.frames * 0.5) {
    const slowWindows = q.slowWindows + 1
    if (slowWindows >= SLOW_WINDOWS) return lower(next, mean, false, now)
    return { ...next, window: EMPTY, slowWindows, calmMs: 0 }
  }
  const calm = w.slow <= w.frames * 0.1
  const calmMs = calm ? q.calmMs + w.ms : 0
  const judged = { ...next, window: EMPTY, slowWindows: 0, calmMs, fullMs: calm && q.level > 0 ? null : q.fullMs }
  if (q.level === 0 || q.failedRises >= MAX_FAILED_RISES || calmMs < RISE_MS * 4 ** q.failedRises) return judged
  return { ...holdQuality(judged, now), level: q.level - 1, calmMs: 0, risen: true }
}
