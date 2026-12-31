import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { buildScreenFragment } from "./shaders"
import { SKY } from "./sky-params"

/**
 * The most light the veil can give: its bands at the thickest gas there is, over all of the screen. The same arithmetic as
 * `veil` in shaders.ts, which a test cannot run; the lines it copies are pinned below, so changing one there means
 * changing it here.
 */
type Color = readonly number[]
const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
const smooth = (from: number, to: number, v: number) => {
  const x = clamp((v - from) / (to - from))
  return x * x * (3 - 2 * x)
}
const mix = (a: Color, b: Color, k: number): Color => a.map((v, i) => v + (b[i] - v) * k)
const VOID = hexToRgb(SKY.voidColor)
const TINTS = SKY.starTints.map((hex) => hexToRgb(hex))
const PX = SKY.pixel
const PINNED = [
  "vec3 airOf(float light){ return mix(uVoidColor, uStarTints[0], 0.035 * light * light); }",
  "return k < 0.5 ? 1.0 : k > 1.5 && k < 2.5 ? 0.55 : 0.34;",
  "return min((9.0 + 18.0 * strong) * narrow, apart * 0.74);",
  "float s = (id - there) * apart / bandWidth(strong, apart, narrow);",
  "float r = (0.29 - 0.06 * s) * px * (0.62 + 0.38 * shine) * (1.0 - smoothstep(31.0, 56.0, apart * (0.7 + 0.45 * s)));",
  "vec3 tone = uStarTints[s < 0.36 ? 0 : s < 0.62 ? 1 : 2];",
  "float deep = s < 0.62 ? 0.65 : 0.4;",
  "col = mix(air, tone * (1.0 - deep + deep * tone), dot1 * (0.3 + 0.62 * strong) * min(shine * 8.0, 1.0));",
  "float line = 0.7 + 2.5 * strong * narrow;",
  "return mix(col, mix(uStarTints[0], uStarTints[3], 0.35 + 0.65 * strong), on * seen * (0.22 + 0.78 * strong) * min(light * 6.0, 1.0));",
]
const weight = (id: number) => [1, 0.34, 0.55, 0.34][((id % 4) + 4) % 4]
// Bands run at 30 degrees, `apart` px from one to the next, all lit.
function veil(x: number, y: number, apart: number): Color {
  const across = (px: number, py: number) => (px * 0.5 + py * 0.866) / apart
  let col = mix(VOID, TINTS[0], 0.035)
  const half = PX / 2
  const [cx, cy] = [(Math.floor(x / half) + 0.5) * half, (Math.floor(y / half) + 0.5) * half]
  const there = across(cx, cy)
  let strong = weight(Math.ceil(there))
  const s = ((Math.ceil(there) - there) * apart) / Math.min(9 + 18 * strong, apart * 0.74)
  if (s < 1) {
    const r = (0.29 - 0.06 * s) * PX * (1 - smooth(31, 56, apart * (0.7 + 0.45 * s)))
    const deep = s < 0.62 ? 0.65 : 0.4
    const tone = TINTS[s < 0.36 ? 0 : s < 0.62 ? 1 : 2].map((v) => v * (1 - deep + deep * v))
    col = mix(col, tone, clamp(r - Math.hypot(x - cx, y - cy) + 0.5) * clamp(r * 1.5 - 0.5) * (0.3 + 0.62 * strong))
  }
  const here = across(x, y)
  const edge = Math.floor(here + 0.5)
  strong = weight(edge)
  const into = (edge - here) * apart
  const on = clamp(into + 0.8) * clamp(0.7 + 2.5 * strong - into + 0.5) * (1 - smooth(48, 120, apart))
  return mix(col, mix(TINTS[0], TINTS[3], 0.35 + 0.65 * strong), on * (0.22 + 0.78 * strong))
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** Over 48 by 48 cells: the mean light, and the share of cells that are near-white (light, and hardly any color). */
function measure(apart: number) {
  const [cells, steps] = [48, 12]
  let [light, white] = [0, 0]
  for (let cell = 0; cell < cells * cells; cell++) {
    const sum = [0, 0, 0]
    for (let k = 0; k < steps * steps; k++) {
      const x = ((cell % cells) + ((k % steps) + 0.5) / steps) * PX
      const y = (Math.floor(cell / cells) + (Math.floor(k / steps) + 0.5) / steps) * PX
      veil(x, y, apart).forEach((v, i) => (sum[i] += linear(v) / (steps * steps)))
    }
    const y = 0.2126 * sum[0] + 0.7152 * sum[1] + 0.0722 * sum[2]
    light += y / (cells * cells)
    if (y > 0.2 && Math.min(...sum) / Math.max(...sum) > 0.75) white += 1 / (cells * cells)
  }
  return { light, white }
}

describe("the light the veil can give", () => {
  it("is copied here from what the shader does", () => {
    const shader = buildScreenFragment()
    for (const line of PINNED) expect(shader).toContain(line)
  })

  // The white cloud it replaced gave 0.76 where it was thick, and every cell of it was white.
  it("never burns, however thick the gas and close the bands", () => {
    for (const apart of [6, 8, 12, 16, 24, 32, 48]) {
      const { light, white } = measure(apart)
      // Under 12 px they are pinched in a fold, a few of them and never an area.
      expect(light, `light, ${apart} px apart`).toBeLessThan(apart < 12 ? 0.28 : 0.2)
      expect(white, `white cells, ${apart} px apart`).toBeLessThan(apart < 12 ? 0.4 : 0.16)
    }
  })
})
