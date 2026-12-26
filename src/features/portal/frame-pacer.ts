/** Share of the screen's cells drawn at each level. A step makes a cell about a sixth larger, no more. */
export const CELL_SHARES = [1, 0.75, 0.55] as const

const FULL_MS = 1000 / 60
const CAPPED_MS = 1000 / 30
/** Late means the frames of a whole window came, on average, this many times slower than the pace asked for. */
const LATE = 1.35
const LATE_CAPPED = 1.2
/** Below this mean interval (ms) between animation frames, a capped device has room to spare. */
const ROOMY_MS = 20
const WINDOW_MS = 1000
/** The page is still loading, hydrating and compiling: nothing measured then says how the portal runs. */
const WARMUP_MS = 500
/** Draws left out of the count after a change or a pause, while the new pace settles. */
const SETTLE = 5
/** One interval counts at most this many paces, so a single long task never reads as a slow device. */
const CLIP = 3
/** Longer than this is a hidden tab or a sleeping machine, not a frame. */
const GAP_MS = 1000
/** Roomy windows in a row before a capped device tries the full rate again, and how many times it may try. */
const ROOMY_WINDOWS = 5
const RETRIES = 1

export interface PacerLevel {
  /** Down to 30 fps. */
  capped: boolean
  /** Position in CELL_SHARES. */
  cells: number
}

export interface FramePacer {
  /** Call on every animation frame with its time (ms); says whether to draw on this one. */
  tick: (now: number) => boolean
  /** The loop starts again after a pause: the time in between is not a frame, and the next one draws. */
  resume: (now: number) => void
  level: () => PacerLevel
  /** The share of the screen's cells to draw. */
  cellShare: () => number
}

/**
 * Decides how often the portal draws and how many cells it has, from measured frame times only. A sustained late
 * stretch first halves the rate to an even 30 fps, then takes cells away one step at a time. Cells never come back, and
 * the full rate is tried again once after a long roomy stretch, so a device near the limit settles, never oscillates.
 */
export function createFramePacer(options: { now: number; maxFps?: number; start?: PacerLevel }): FramePacer {
  const fixedMs = options.maxFps && options.maxFps > 0 ? 1000 / options.maxFps : 0
  let capped = options.start?.capped ?? false
  let cells = Math.min(options.start?.cells ?? 0, CELL_SHARES.length - 1)
  let retries = RETRIES
  let roomy = 0

  const measuredFrom = options.now + WARMUP_MS
  let lastTick = options.now
  let lastDraw = options.now
  let settle = SETTLE
  let elapsed = 0
  let ticks = 0
  let draws = 0
  let drawnMs = 0

  // 0 draws every frame, at whatever rate the screen runs.
  const minMs = () => Math.max(fixedMs, capped ? CAPPED_MS : 0)

  const restart = () => {
    elapsed = 0
    ticks = 0
    draws = 0
    drawnMs = 0
  }

  const judge = () => {
    const pace = Math.max(minMs(), FULL_MS)
    const late = draws > 0 && drawnMs / draws > pace * (minMs() ? LATE_CAPPED : LATE)
    if (late) {
      roomy = 0
      // A rate already fixed at 30 fps or lower has nothing left to halve.
      if (!capped && fixedMs < CAPPED_MS) capped = true
      else if (cells < CELL_SHARES.length - 1) cells++
      else return
      settle = SETTLE
    } else if (capped && retries > 0) {
      roomy = elapsed / ticks < ROOMY_MS ? roomy + 1 : 0
      if (roomy < ROOMY_WINDOWS) return
      roomy = 0
      retries--
      capped = false
      settle = SETTLE
    }
  }

  return {
    tick(now) {
      const interval = Math.max(now - lastTick, 0)
      lastTick = now
      const since = now - lastDraw
      // The animation frame nearest to the wanted time, whatever the screen's rate.
      const draw = !minMs() || since >= minMs() - Math.min(interval / 2, 10)
      if (interval > GAP_MS) {
        restart()
        settle = SETTLE
      } else if (now >= measuredFrom) {
        const pace = Math.max(minMs(), FULL_MS)
        if (settle > 0) {
          if (draw) settle--
        } else {
          elapsed += Math.min(interval, CLIP * pace)
          ticks++
          if (draw) {
            draws++
            drawnMs += Math.min(since, CLIP * pace)
          }
          if (elapsed >= WINDOW_MS) {
            judge()
            restart()
          }
        }
      }
      if (draw) lastDraw = now
      return draw
    },
    resume(now) {
      lastTick = now
      lastDraw = now - minMs()
      settle = SETTLE
      restart()
    },
    level: () => ({ capped, cells }),
    cellShare: () => CELL_SHARES[cells],
  }
}
