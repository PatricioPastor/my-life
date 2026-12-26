import { SKY_VERTEX } from "./shaders"

const POLL_MS = 12
/** Without the extension the only question left is one that waits for the driver, so it is given a head start first. */
const BLIND_WAIT_MS = 120

/**
 * Compiles and links one program per fragment source without blocking the page: the driver works in parallel and is only
 * asked for the result once it has one. Calls `done` with the programs, or with null if any of them failed. Returns a
 * cancel that releases everything; after `done` with programs, they belong to the caller.
 */
export function linkPrograms(
  ctx: WebGL2RenderingContext,
  fragments: readonly string[],
  done: (programs: WebGLProgram[] | null) => void,
): () => void {
  const parallel = ctx.getExtension("KHR_parallel_shader_compile")
  const shader = (type: number, text: string) => {
    const sh = ctx.createShader(type)
    if (sh) {
      ctx.shaderSource(sh, text)
      ctx.compileShader(sh)
    }
    return sh
  }
  const vertex = shader(ctx.VERTEX_SHADER, SKY_VERTEX)
  const jobs = fragments.map((text) => {
    const fragment = shader(ctx.FRAGMENT_SHADER, text)
    const program = ctx.createProgram()
    if (program && vertex && fragment) {
      ctx.attachShader(program, vertex)
      ctx.attachShader(program, fragment)
      ctx.linkProgram(program)
    }
    return { program, fragment }
  })
  let timer: ReturnType<typeof setTimeout> | undefined

  const release = (keepPrograms: boolean) => {
    clearTimeout(timer)
    timer = undefined
    ctx.deleteShader(vertex)
    for (const { program, fragment } of jobs) {
      ctx.deleteShader(fragment)
      if (!keepPrograms) ctx.deleteProgram(program)
    }
  }
  const linked = ({ program, fragment }: (typeof jobs)[number]) => {
    if (!program || !vertex || !fragment) return false
    if (ctx.getProgramParameter(program, ctx.LINK_STATUS)) return true
    if (!ctx.isContextLost()) {
      const logs = [ctx.getProgramInfoLog(program), ctx.getShaderInfoLog(vertex), ctx.getShaderInfoLog(fragment)]
      console.error("sky program:", ...logs)
    }
    return false
  }
  const check = () => {
    // A lost context answers "complete", so this never waits forever.
    const pending =
      parallel && jobs.some((j) => j.program && !ctx.getProgramParameter(j.program, parallel.COMPLETION_STATUS_KHR))
    if (pending) {
      timer = setTimeout(check, POLL_MS)
      return
    }
    const ok = jobs.every(linked)
    release(ok)
    done(ok ? jobs.map((j) => j.program as WebGLProgram) : null)
  }
  timer = setTimeout(check, parallel ? POLL_MS : BLIND_WAIT_MS)
  return () => {
    // Once `check` has settled there is nothing left to release here.
    if (timer !== undefined) release(false)
  }
}
