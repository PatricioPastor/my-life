import { hexToRgb } from "@/shared/lib/color"
import type { BlendCache } from "./color-blend"
import { ATLAS_INKS, PHASES, atlasLayout, drawAtlas, inkBoxes, measureGlyphs } from "./glyph-atlas"
import { CHARS, FIELDS, type TunnelFrame } from "./tunnel-frames"
import { sizeCanvas, type TunnelPainter, type TunnelView } from "./tunnel-painter"

/** The bloom is a copy this many times smaller per side; its blur is far wider than one of its texels. */
const BLOOM_SCALE = 4
/** The blur of the CSS bloom it reproduces, in CSS px. */
const BLOOM_SIGMA = 10

/* The bloom the background and the glyphs are screened with. `uv` runs from the bottom left. */
const BLOOM = `
uniform float uBloom;
uniform sampler2D uBlurred;
vec3 bloomAt(vec2 uv) { return textureLod(uBlurred, uv, 0.0).rgb * uBloom; }
`

const FULL_VERT = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`

const BACK_FRAG = `#version 300 es
precision highp float;
${BLOOM}
uniform vec2 uView;
uniform vec2 uToCss;
uniform vec2 uCenter;
uniform vec3 uDeep;
uniform vec3 uGlow;
uniform float uGlowR;
uniform float uStrength;
out vec4 outColor;
void main() {
  float t = distance(vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) * uToCss, uCenter) / uGlowR;
  float hot = min(uStrength, 0.95);
  float mid = uStrength * 0.4;
  float a = t < 0.35 ? mix(hot, mid, t / 0.35) : mid * max(1.0 - (t - 0.35) / 0.65, 0.0);
  vec3 c = min(uDeep + uGlow * a, 1.0);
  outColor = vec4(c + bloomAt(gl_FragCoord.xy / uView) * (1.0 - c), 1.0);
}`

/*
 * One quad per glyph. The rasterizer places text on quarter pixels across and whole pixels down, so the quad does the
 * same: it sits on a whole pixel and the atlas row holds the quarter. Every texel then lands on one pixel, untouched.
 * The vignette and the bloom barely change across a glyph, so its corners carry them.
 */
const GLYPH_VERT = `#version 300 es
precision highp float;
precision highp int;
${BLOOM}
layout(location = 0) in uvec4 aCell;
uniform vec2 uCell;
uniform vec2 uCanvas;
uniform float uDpr;
uniform float uHalf[${CHARS.length}];
uniform float uBaseline;
uniform vec2 uTile;
uniform vec2 uOrigin;
uniform vec2 uAtlasSize;
uniform vec4 uInk[${CHARS.length}];
uniform bool uWhole;
uniform vec2 uCenter;
uniform float uReach;
uniform sampler2D uColors;
uniform vec3 uDeep;
out vec2 vUv;
out vec3 vColor;
flat out float vGain;
void main() {
  int glyph = int(aCell.z);
  int level = int(aCell.w & 1u);
  // The small copy for the bloom takes the whole tile: a glyph's ink alone would fall between its pixels.
  vec4 box = uWhole ? vec4(0.0, 0.0, uTile) : uInk[glyph];
  vec2 corner = mix(box.xy, box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  vec2 at = (vec2(aCell.xy) + 0.5) * uCell * uDpr;
  float quarters = floor((at.x - uHalf[glyph]) * ${PHASES}.0 + 0.5);
  float left = floor(quarters / ${PHASES}.0);
  vec2 pen = vec2(left, floor(at.y + uBaseline + 0.5));
  float row = quarters - left * ${PHASES}.0 + float(level * ${PHASES});
  vec2 px = pen - uOrigin + corner;
  vec2 p = px / uCanvas;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  vUv = (vec2(float(glyph), row) * uTile + corner) / uAtlasSize;
  // What the glyph adds to the background under it; the tunnel never draws darker than its own dark.
  vec3 color = max(texelFetch(uColors, ivec2(int(aCell.w), 0), 0).rgb - uDeep, 0.0);
  float vignette = 0.72 * clamp((distance(px / uDpr, uCenter) / uReach - 0.35) / 0.65, 0.0, 1.0);
  vColor = color * (1.0 - vignette) * (1.0 - bloomAt(vec2(p.x, 1.0 - p.y)));
  vGain = level == 0 ? ${(255 / ATLAS_INKS[0]).toFixed(6)} : ${(255 / ATLAS_INKS[1]).toFixed(6)};
}`

const GLYPH_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uAtlas;
in vec2 vUv;
in vec3 vColor;
flat in float vGain;
out vec4 outColor;
void main() {
  // One coverage per color channel: the atlas keeps the subpixel antialiasing of real text.
  outColor = vec4(min(texture(uAtlas, vUv).rgb * vGain, 1.0) * vColor, 0.0);
}`

/**
 * One direction of a gaussian blur. Neighbouring texels are read in pairs, and whatever lies outside counts as nothing:
 * alpha ends up as how much of the blur fell inside, since CSS fades the edges of a blurred element. The second pass
 * finishes the 2D painter's CSS filter, more contrast and then brighter, where there are few pixels to do it on.
 */
const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uStep;
uniform float uSigma;
uniform bool uFinish;
out vec4 outColor;
vec4 read(vec2 uv) {
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture(uImage, uv) * inside.x * inside.y;
}
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uImage, 0));
  vec4 sum = read(uv);
  float total = 1.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i * 2 + 1);
    float wa = exp(-0.5 * a * a / (uSigma * uSigma));
    float wb = exp(-0.5 * (a + 1.0) * (a + 1.0) / (uSigma * uSigma));
    float w = wa + wb;
    if (w < 0.0005) break;
    vec2 off = uStep * (a + wb / w);
    sum += (read(uv + off) + read(uv - off)) * w;
    total += 2.0 * w;
  }
  outColor = sum / total;
  if (uFinish) {
    vec3 c = clamp((outColor.rgb / max(outColor.a, 0.004) - 0.5) * 1.5 + 0.5, 0.0, 1.0);
    outColor.rgb = min(c * 1.3, 1.0) * outColor.a;
  }
}`

interface Program {
  program: WebGLProgram
  at: (name: string) => WebGLUniformLocation | null
}

/** Texture units, fixed for the life of the context. */
const UNIT = { atlas: 0, colors: 1, blurred: 2, image: 3 } as const

export interface GlPainterOptions {
  colors: BlendCache
  deep: string
  /** Wait for the shaders instead of drawing nothing at first: a still portal has only one frame to draw. */
  wait: boolean
  /** The context is gone; this painter will never draw again. */
  onLost: () => void
}

/**
 * Paints the tunnel with WebGL2 on `canvas`: a small copy of the frame, blurred for the bloom, then the background and
 * every glyph in one instanced call each. Null when the browser gives no accelerated context.
 */
export function createGlPainter(canvas: HTMLCanvasElement, options: GlPainterOptions): TunnelPainter | null {
  const { colors, wait, onLost } = options
  let context: WebGL2RenderingContext | null = null
  try {
    context = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      failIfMajorPerformanceCaveat: true,
    }) as WebGL2RenderingContext | null
  } catch {
    // Some browsers throw where others return null.
  }
  if (!context) return null
  const gl = context
  const lose = gl.getExtension("WEBGL_lose_context")
  const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null
  // Everything made on the context, undone in one place.
  const made: (() => void)[] = []

  const texture = (unit: number, filter: number) => {
    const t = gl.createTexture()
    made.push(() => gl.deleteTexture(t))
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }

  // Compiling is only asked for here; the driver works on it while the page goes on.
  const start = (vert: string, frag: string): Program => {
    const program = gl.createProgram()!
    made.push(() => gl.deleteProgram(program))
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      // Flagged now, freed with the program.
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    const found = new Map<string, WebGLUniformLocation | null>()
    return {
      program,
      at: (name) => {
        if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name))
        return found.get(name)!
      },
    }
  }

  const back = start(FULL_VERT, BACK_FRAG)
  const glyphs = start(GLYPH_VERT, GLYPH_FRAG)
  const blur = start(FULL_VERT, BLUR_FRAG)
  const programs = [back, glyphs, blur]

  const deep = hexToRgb(options.deep)
  let linked = false
  let gone = false
  let view: TunnelView | null = null
  let atlasFor = ""
  let bloomW = 1
  let bloomH = 1

  const instances = gl.createBuffer()
  made.push(() => gl.deleteBuffer(instances))
  const quads = gl.createVertexArray()
  made.push(() => gl.deleteVertexArray(quads))
  gl.bindVertexArray(quads)
  gl.bindBuffer(gl.ARRAY_BUFFER, instances)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribIPointer(0, FIELDS, gl.UNSIGNED_SHORT, 0, 0)
  gl.vertexAttribDivisor(0, 1)

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  const atlas = texture(UNIT.atlas, gl.LINEAR_MIPMAP_NEAREST)
  const colorTexture = texture(UNIT.colors, gl.NEAREST)
  const colorBytes = new Uint8Array(colors.count * 4)
  for (let key = 0; key < colors.count; key++) {
    const rgb = hexToRgb(colors.colorOf(key))
    for (let c = 0; c < 3; c++) colorBytes[key * 4 + c] = Math.round(rgb[c] * 255)
    colorBytes[key * 4 + 3] = 255
  }
  gl.bindTexture(gl.TEXTURE_2D, colorTexture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, colors.count, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colorBytes)

  // The bloom's two sides: the copy (and the finished blur), and the blur halfway.
  const sides = [0, 1].map(() => {
    const image = texture(UNIT.image, gl.LINEAR)
    const target = gl.createFramebuffer()
    made.push(() => gl.deleteFramebuffer(target))
    return { image, target }
  })

  const bind = (unit: number, image: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, image)
  }

  /** 1 linked, 0 still compiling, -1 failed. */
  const link = (block: boolean): number => {
    if (linked) return 1
    if (!block && parallel && !programs.every((p) => gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR))) return 0
    if (!programs.every((p) => gl.getProgramParameter(p.program, gl.LINK_STATUS))) return -1
    linked = true
    gl.useProgram(back.program)
    gl.uniform1i(back.at("uBlurred"), UNIT.blurred)
    gl.uniform3fv(back.at("uDeep"), deep)
    gl.useProgram(glyphs.program)
    gl.uniform1i(glyphs.at("uBlurred"), UNIT.blurred)
    gl.uniform1i(glyphs.at("uAtlas"), UNIT.atlas)
    gl.uniform1i(glyphs.at("uColors"), UNIT.colors)
    gl.uniform3fv(glyphs.at("uDeep"), deep)
    gl.useProgram(blur.program)
    gl.uniform1i(blur.at("uImage"), UNIT.image)
    return 1
  }

  /** The atlas follows the font (size and arrival) and the pixel ratio, and nothing else. */
  const refreshAtlas = (v: TunnelView) => {
    const wanted = `${v.font}|${v.dpr}|${v.fontReady}`
    if (wanted === atlasFor) return
    const sheet = document.createElement("canvas")
    // Opaque, like the 2D painter's canvas: that is what lets the browser antialias text per subpixel.
    const ctx = sheet.getContext("2d", { alpha: false })
    if (!ctx) return
    const { glyphs: metrics, baseline } = measureGlyphs(ctx, CHARS, v.font, v.grid.font)
    const layout = atlasLayout(metrics, v.dpr)
    sheet.width = layout.width
    sheet.height = layout.height
    drawAtlas(ctx, CHARS, v.font, layout, v.dpr)
    bind(UNIT.atlas, atlas)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.useProgram(glyphs.program)
    gl.uniform1fv(glyphs.at("uHalf"), metrics.map((m) => (m.width / 2) * v.dpr))
    gl.uniform1f(glyphs.at("uBaseline"), baseline * v.dpr)
    gl.uniform2f(glyphs.at("uTile"), layout.tileW, layout.tileH)
    gl.uniform2f(glyphs.at("uOrigin"), layout.originX, layout.originY)
    gl.uniform2f(glyphs.at("uAtlasSize"), layout.width, layout.height)
    gl.uniform4fv(glyphs.at("uInk"), inkBoxes(metrics, layout, v.dpr))
    atlasFor = wanted
  }

  /** The background and the glyphs, into whatever is bound, `w` by `h` pixels, under `bloom` of the blurred copy. */
  const scene = (v: TunnelView, frame: TunnelFrame, w: number, h: number, bloom: number) => {
    gl.viewport(0, 0, w, h)
    for (const p of [back, glyphs]) {
      gl.useProgram(p.program)
      gl.uniform2f(p.at("uCenter"), frame.cx, frame.cy)
      gl.uniform1f(p.at("uBloom"), bloom)
    }
    gl.uniform1i(glyphs.at("uWhole"), w < canvas.width ? 1 : 0)
    gl.uniform1f(glyphs.at("uReach"), frame.reach)
    gl.uniform2f(glyphs.at("uCell"), v.grid.cw, v.grid.ch)
    gl.uniform2f(glyphs.at("uCanvas"), canvas.width, canvas.height)
    gl.uniform1f(glyphs.at("uDpr"), v.dpr)
    gl.useProgram(back.program)
    gl.uniform2f(back.at("uView"), w, h)
    gl.uniform2f(back.at("uToCss"), canvas.width / v.dpr / w, canvas.height / v.dpr / h)
    gl.uniform3f(back.at("uGlow"), frame.glow[0] / 255, frame.glow[1] / 255, frame.glow[2] / 255)
    gl.uniform1f(back.at("uGlowR"), Math.max(frame.glowR, 0.001))
    gl.uniform1f(back.at("uStrength"), frame.strength)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.useProgram(glyphs.program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, frame.count)
  }

  const onContextLost = () => {
    if (gone) return
    gone = true
    onLost()
  }
  canvas.addEventListener("webglcontextlost", onContextLost)

  return {
    ready() {
      if (gone) return false
      const state = link(wait)
      if (state < 0) {
        gone = true
        onLost()
      }
      return state > 0
    },

    resize(next) {
      view = next
      const w = Math.floor(next.width * next.dpr)
      const h = Math.floor(next.height * next.dpr)
      sizeCanvas(canvas, w, h)
      bloomW = Math.max(Math.round(w / BLOOM_SCALE), 1)
      bloomH = Math.max(Math.round(h / BLOOM_SCALE), 1)
      for (const side of sides) {
        bind(UNIT.image, side.image)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bloomW, bloomH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        gl.bindFramebuffer(gl.FRAMEBUFFER, side.target)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, side.image, 0)
      }
    },

    paint(frame) {
      if (!view || gone || !linked) return
      refreshAtlas(view)
      gl.bufferData(gl.ARRAY_BUFFER, frame.cells, gl.STREAM_DRAW, 0, frame.count * FIELDS)

      // A small copy of the frame without bloom, blurred across and then down.
      const [copy, half] = sides
      bind(UNIT.blurred, half.image)
      gl.bindFramebuffer(gl.FRAMEBUFFER, copy.target)
      scene(view, frame, bloomW, bloomH, 0)
      gl.disable(gl.BLEND)
      gl.useProgram(blur.program)
      gl.uniform1f(blur.at("uSigma"), (BLOOM_SIGMA * view.dpr) / BLOOM_SCALE)
      bind(UNIT.blurred, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, half.target)
      bind(UNIT.image, copy.image)
      gl.uniform2f(blur.at("uStep"), 1 / bloomW, 0)
      gl.uniform1i(blur.at("uFinish"), 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, copy.target)
      bind(UNIT.image, half.image)
      gl.uniform2f(blur.at("uStep"), 0, 1 / bloomH)
      gl.uniform1i(blur.at("uFinish"), 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      bind(UNIT.blurred, copy.image)
      scene(view, frame, canvas.width, canvas.height, frame.bloom)
    },

    dispose() {
      gone = true
      canvas.removeEventListener("webglcontextlost", onContextLost)
      made.forEach((undo) => undo())
      // Browsers keep only so many contexts alive, and collecting an unused one can take minutes.
      lose?.loseContext()
    },
  }
}
