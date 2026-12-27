import { vi } from "vitest"

/** A WebGL2 stand-in for tests: it records draws and what is created and deleted, and lets a test decide the outcomes. */
export interface FakeGl {
  gl: WebGL2RenderingContext
  /** Every drawArrays, with the fragment source of its program and where it drew. */
  draws: { fragment: string; offscreen: boolean; width: number; height: number; at: number }[]
  /** Fragment sources sent to compile, in order. */
  compiled: string[]
  /** Sizes given to textures. */
  textures: { width: number; height: number }[]
  /** Objects alive by kind: created minus deleted. */
  alive: Record<string, number>
  /** The last value each uniform was given, by name (array uniforms without their index). */
  uniforms: Record<string, number[]>
  /** Names of the queries that would have waited for the driver. */
  waits: string[]
  outcome: { parallel: boolean; linked: boolean; valid: (fragment: string) => boolean; framebuffer: boolean; lost: boolean; gpuMs: number }
}

type Res = { kind: string; text?: string; fragment?: string; done?: number }

export function fakeGl(): FakeGl {
  const outcome: FakeGl["outcome"] = {
    parallel: true, linked: true, valid: () => true, framebuffer: true, lost: false, gpuMs: 1,
  }
  const draws: FakeGl["draws"] = []
  const compiled: string[] = []
  const textures: FakeGl["textures"] = []
  const alive: Record<string, number> = {}
  const waits: string[] = []
  const uniforms: FakeGl["uniforms"] = {}
  let program: Res | null = null
  let framebuffer: Res | null = null
  let view = [0, 0]
  let busyUntil = 0

  const make = (kind: string) => (): Res => {
    alive[kind] = (alive[kind] ?? 0) + 1
    return { kind }
  }
  const drop = (kind: string) => (r: Res | null) => {
    if (r) alive[kind] -= 1
  }
  const uniform = (at: { name: string }, ...v: (number | ArrayLike<number>)[]) => {
    uniforms[at.name] = v.flatMap((x) => (typeof x === "number" ? [x] : Array.from(x)))
  }
  const calls: Record<string, unknown> = {
    uniform1f: uniform, uniform1i: uniform, uniform2f: uniform, uniform3f: uniform, uniform4f: uniform, uniform4fv: uniform,
    uniform2fv: uniform,
    createShader: make("shader"), deleteShader: drop("shader"),
    createProgram: make("program"), deleteProgram: drop("program"),
    createTexture: make("texture"), deleteTexture: drop("texture"),
    createFramebuffer: make("framebuffer"), deleteFramebuffer: drop("framebuffer"),
    createVertexArray: make("vao"), deleteVertexArray: drop("vao"),
    shaderSource: (s: Res, text: string) => {
      s.text = text
    },
    attachShader: (p: Res, s: Res) => {
      if (!s.text?.includes("gl_VertexID")) p.fragment = s.text
    },
    linkProgram: (p: Res) => compiled.push(p.fragment ?? ""),
    getProgramParameter: (p: Res, name: string) => {
      if (name === "COMPLETION_STATUS_KHR") return outcome.linked || outcome.lost
      waits.push(name)
      return !outcome.lost && outcome.valid(p.fragment ?? "")
    },
    getShaderParameter: (_: Res, name: string) => {
      waits.push(name)
      return !outcome.lost
    },
    getProgramInfoLog: () => "log",
    getShaderInfoLog: () => "log",
    getExtension: (name: string) =>
      name === "KHR_parallel_shader_compile" && outcome.parallel ? { COMPLETION_STATUS_KHR: "COMPLETION_STATUS_KHR" } : null,
    isContextLost: () => outcome.lost,
    getUniformLocation: (_: Res, name: string) => ({ name }),
    useProgram: (p: Res) => {
      program = p
    },
    bindFramebuffer: (_: string, f: Res | null) => {
      framebuffer = f
    },
    checkFramebufferStatus: () => (outcome.framebuffer ? "FRAMEBUFFER_COMPLETE" : "FRAMEBUFFER_UNSUPPORTED"),
    texImage2D: (...a: unknown[]) => textures.push({ width: a[3] as number, height: a[4] as number }),
    viewport: (_x: number, _y: number, w: number, h: number) => {
      view = [w, h]
    },
    drawArrays: () => {
      busyUntil = Math.max(busyUntil, performance.now()) + (framebuffer ? 0 : outcome.gpuMs)
      draws.push({
        fragment: program?.fragment ?? "", offscreen: framebuffer !== null, width: view[0], height: view[1],
        at: performance.now(),
      })
    },
    fenceSync: () => ({ ...make("sync")(), done: Math.max(busyUntil, performance.now()) }),
    deleteSync: drop("sync"),
    getSyncParameter: (s: Res) => (performance.now() >= (s.done ?? 0) ? "SIGNALED" : "UNSIGNALED"),
  }
  const gl = new Proxy(calls, {
    // Constants answer with their own name; any other call is accepted and ignored.
    get: (target, name: string) => target[name] ?? (/^[A-Z0-9_]+$/.test(name) ? name : () => undefined),
  }) as unknown as WebGL2RenderingContext
  return { gl, draws, compiled, textures, alive, uniforms, waits, outcome }
}

/** A canvas of a given CSS size whose WebGL2 context is the fake one. */
export function fakeCanvas(fake: FakeGl, width: number, height: number) {
  const canvas = document.createElement("canvas")
  const size = { width, height }
  Object.defineProperty(canvas, "clientWidth", { get: () => size.width })
  Object.defineProperty(canvas, "clientHeight", { get: () => size.height })
  vi.spyOn(canvas, "getContext").mockReturnValue(fake.gl as never)
  return { canvas, size }
}
