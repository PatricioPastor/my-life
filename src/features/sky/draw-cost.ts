const ROUNDS = 3
/** Between rounds, so the sample never takes more than one frame at a time from whatever is on screen. */
const REST_MS = 30
const GIVE_UP_MS = 1000

/**
 * Times a draw on the GPU without blocking, by waiting for a fence behind it, and takes off what an empty fence takes.
 * Calls `onCost` with the best figure so far (ms) after each round, `last` on the final one. Returns a cancel.
 */
export function sampleDrawCost(ctx: WebGL2RenderingContext, draw: () => void, onCost: (ms: number, last: boolean) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let sync: WebGLSync | null = null
  let empty = Infinity
  let drawn = Infinity

  const drop = () => {
    ctx.deleteSync(sync)
    sync = null
  }
  const waitForGpu = (then: (ms: number) => void) => {
    const from = performance.now()
    sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!sync) return
    ctx.flush()
    const check = () => {
      if (!sync) return
      const ms = performance.now() - from
      if (ctx.getSyncParameter(sync, ctx.SYNC_STATUS) === ctx.SIGNALED) {
        drop()
        then(ms)
      } else if (ms > GIVE_UP_MS) drop()
      else timer = setTimeout(check, 1)
    }
    timer = setTimeout(check, 1)
  }
  const round = (left: number) =>
    waitForGpu((idle) => {
      empty = Math.min(empty, idle)
      draw()
      waitForGpu((ms) => {
        drawn = Math.min(drawn, ms)
        onCost(Math.max(drawn - empty, 0), left === 1)
        if (left > 1) timer = setTimeout(() => round(left - 1), REST_MS)
      })
    })
  // The first wait only lets earlier work finish.
  waitForGpu(() => round(ROUNDS))

  return () => {
    clearTimeout(timer)
    if (sync) drop()
  }
}
