import { describe, expect, it } from "vitest"
import { buildScreenFragment } from "./shaders"
import { SKY } from "./sky-params"

/**
 * The most light each texture can give: its drawing at the thickest gas there is, over all of the screen. The same
 * arithmetic as `woven` in shaders.ts, which a test cannot run; the lines it copies are pinned below, so changing one
 * there means changing it here.
 */
type Color = readonly [number, number, number]
const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Color
const mix = (a: Color, b: Color, k: number) => a.map((v, i) => v + (b[i] - v) * k) as unknown as Color
const fract = (v: number) => v - Math.floor(v)
const VOID = rgb(SKY.voidColor)
const WHITE = rgb(SKY.starColor)
const TINTS = SKY.starTints.map(rgb)
/** The lightest color the film has before it goes white. */
const DOTS = rgb(SKY.filmLeafColor)
const PX = SKY.pixel

type Draw = (x: number, y: number, apart: number) => Color
const PINNED: Record<number, readonly string[]> = {
  1: [
    "vec3 air = mix(uVoidColor, look.dots, 0.04 * light * light);",
    "float on = 1.5 - abs(at - id) * apart;",
    "float own = fract(id * 0.59375);",
    "on = clamp(on - 0.65 + 0.65 * own * own, 0.0, 1.0) * clamp((light - own * 0.7) * 3.3, 0.0, 1.0) * (0.5 + 0.5 * own);",
    "vec3 tone = own > 0.87 ? mix(look.dots, uStarColor, clamp(light * 2.0 - 0.7, 0.0, 0.9)) : own > 0.77 ? uStarTints[2] * 0.92 : look.dots;",
  ],
  2: [
    "float ink(float dist){ return clamp(1.05 - dist, 0.0, 1.0); }",
    "if (which < 9.5) return ink(min(abs(a.x - 1.8), abs(a.y - 1.8))) * step(max(a.x, a.y), 4.2);",
    "mix(look.dots, uStarColor, which > 8.5 ? 0.92 : 0.5);",
    "glyph(which, q) * (which < 1.5 ? 0.6 : which < 2.5 ? 0.75 : 0.95));",
  ],
  3: [
    "float strong = light * (fract(id * 0.25) < 0.1 ? 1.0 : 0.55);",
    "float s = (id - at) * max(apart / (9.0 + 18.0 * strong), 1.39);",
    "float r = (0.285 - 0.13 * s) * (0.6 + 0.4 * light) * min(1.9 - apart * 0.02, 1.0);",
    "vec3 tone = uStarTints[s < 0.14 ? 3 : s < 0.38 ? 0 : s < 0.62 ? 1 : 2];",
    "return mix(air, s < 0.14 ? tone : tone * (0.35 + 0.65 * tone), 0.3 + 0.62 * strong);",
  ],
}
const AIR = mix(VOID, DOTS, 0.04)
// Lines run at 30 degrees, `apart` px from one to the next.
const across = (x: number, y: number, apart: number) => (x * 0.5 + y * 0.866) / apart
const DRAW: Record<number, Draw> = {
  1: (x, y, apart) => {
    const at = across(x, y, apart)
    const id = Math.floor(at + 0.5)
    const near = 1.5 - Math.abs(at - id) * apart
    if (near <= 0) return AIR
    const own = fract(id * 0.59375)
    const on = clamp(near - 0.65 + 0.65 * own * own) * clamp((1 - own * 0.7) * 3.3) * (0.5 + 0.5 * own)
    const pink = TINTS[2].map((v) => v * 0.92) as unknown as Color
    return mix(AIR, own > 0.87 ? mix(DOTS, WHITE, 0.9) : own > 0.77 ? pink : DOTS, on)
  },
  // Nothing but #, the heaviest of them.
  2: (x, y) => {
    const a = [x, y].map((v) => Math.abs((((v % (2 * PX)) + 2 * PX) % (2 * PX)) - PX))
    const ink = Math.max(...a) <= 4.2 ? clamp(1.05 - Math.min(Math.abs(a[0] - 1.8), Math.abs(a[1] - 1.8))) : 0
    return mix(VOID, mix(DOTS, WHITE, 0.92), ink * 0.95)
  },
  3: (x, y, apart) => {
    const half = PX / 2
    const [cx, cy] = [(Math.floor(x / half) + 0.5) * half, (Math.floor(y / half) + 0.5) * half]
    const at = across(cx, cy, apart)
    const id = Math.ceil(at)
    const strong = fract(id * 0.25) < 0.1 ? 1 : 0.55
    const s = (id - at) * Math.max(apart / (9 + 18 * strong), 1.39)
    const r = (0.285 - 0.13 * s) * Math.min(1.9 - apart * 0.02, 1)
    if (s > 1 || r < 0 || Math.hypot(x - cx, y - cy) / PX > r) return AIR
    const tone = TINTS[s < 0.14 ? 3 : s < 0.38 ? 0 : s < 0.62 ? 1 : 2]
    const deep = tone.map((v) => v * (0.35 + 0.65 * v)) as unknown as Color
    return mix(AIR, s < 0.14 ? tone : deep, 0.3 + 0.62 * strong)
  },
}
/** The published halftone where its gas is thickest: white dots of the largest size. */
const TODAY: Draw = (x, y) =>
  Math.hypot(fract(x / PX) - 0.5, fract(y / PX) - 0.5) <= SKY.dotMax ? rgb(SKY.filmPearlColor) : mix(VOID, rgb(SKY.filmPearlColor), SKY.filmGlow)

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** Over 48 by 48 cells: the mean light, and the share of cells that are near-white (light, and hardly any color). */
function measure(draw: Draw, apart: number) {
  const cells = 48
  const steps = 12
  let light = 0
  let white = 0
  for (let cell = 0; cell < cells * cells; cell++) {
    const sum = [0, 0, 0]
    for (let k = 0; k < steps * steps; k++) {
      const x = ((cell % cells) + ((k % steps) + 0.5) / steps) * PX
      const y = (Math.floor(cell / cells) + (Math.floor(k / steps) + 0.5) / steps) * PX
      draw(x, y, apart).forEach((v, i) => (sum[i] += linear(v) / (steps * steps)))
    }
    const y = 0.2126 * sum[0] + 0.7152 * sum[1] + 0.0722 * sum[2]
    light += y / (cells * cells)
    if (y > 0.2 && Math.min(...sum) / Math.max(...sum) > 0.75) white += 1 / (cells * cells)
  }
  return { light, white }
}

// From lines pinched together in a fold to a few loose ones. On a desk they are mostly 8 to 14 px apart.
const APART = [4, 6, 8, 10, 14, 20, 32, 48]

describe("the light a texture can give", () => {
  const today = measure(TODAY, 10)

  it("is copied here from what the shader does", () => {
    for (const texture of [1, 2, 3]) {
      const shader = buildScreenFragment(undefined, texture)
      for (const line of PINNED[texture]) expect(shader).toContain(line)
    }
  })

  it("today is a white area where the gas is thick", () => {
    expect(today.white).toBeCloseTo(1)
    expect(today.light).toBeGreaterThan(0.4)
  })

  it.each([1, 2, 3])("texture %i gives under a quarter of today's light and hardly any white, however thick the gas and close the lines", (texture) => {
    for (const apart of APART) {
      const { light, white } = measure(DRAW[texture], apart)
      expect(light, `light, ${apart} px apart`).toBeLessThan(today.light / 4)
      expect(white, `white cells, ${apart} px apart`).toBeLessThan(0.2)
    }
  })
})
