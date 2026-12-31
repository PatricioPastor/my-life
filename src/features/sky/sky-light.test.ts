// @vitest-environment node
import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { worldAt } from "./far"
import { GALAXIES, galaxyUnit, RAMP_STEPS, RAMPS, rampIndex, type Galaxy } from "./galaxies"
import { buildCellFragment } from "./shaders"
import { SKY } from "./sky-params"
import { worldSize, type Size } from "./world"

/**
 * How much of the sky is void and how much light the galaxies give, over the whole resting view. The same arithmetic as the
 * shader's (gas-glsl.ts), which a test cannot run: the lines it copies are pinned below, so changing one there means
 * changing it here. What makes room in the gas (stars, names, planets) is left out: with it there is only more void.
 */
const TAU = 6.28318531
const PINNED = [
  "float way = (arms * (turned - uTime * 0.0200) + form.y * log(max(r, 0.03))) / TAU + form.w;",
  "float run = r + uTime * 0.0220 + form.w;",
  "float large = lumps(vec2(way * 2.0, run * 5.0), arms * 2.0);",
  "float small = lumps(vec2(way * 6.0 + 3.0, run * 15.0), arms * 6.0);",
  "float x = way - near + (large - 0.5) * 0.12;",
  "float wide = wides[arm] * mix(1.0, 0.78, r);",
  "float ahead = max(x, 0.0) / (wide * 0.3), behind = max(-x, 0.0) / (wide * (1.2 + 0.8 * small));",
  "float end = 1.0 - smoothstep(0.66, 1.02, r + (large - 0.5) * 0.3);",
  "float knot = smoothstep(0.3, 0.75, large * 0.6 + small * 0.5);",
  "float body = max(1.0 - ahead * ahead - pow(behind, 1.35), 0.0) * end * (0.6 + 0.4 * knot);",
  "float tone = body * (0.34 + 0.3 * knot + 0.34 * (1.0 - r)) - 0.1 * behind * end + (small - 0.5) * 0.12;",
  "float heart = length(vec2(q.x, q.y / mix(set.z, 1.0, 0.25))) / form.z;",
  "float core = exp(-heart * heart * 0.9);",
  "float glow = exp(-heart * 0.75);",
  "float lit = core * 0.62 + glow * (0.3 + 0.38 * body);",
  "if (lit > tone * 0.9) ramp = 0.0;",
  "body = max(body, core + glow * 0.75 * (0.45 + 0.55 * body));",
  "float bend = 0.045 * sin(TAU * at.x) + 0.03 * sin(2.0 * TAU * at.x);",
  "float up = at.x + at.y - 1.0 - bend;",
  "float middle = (0.075 - 0.012 * k) * sin(TAU * (u * (4.0 + k) + k * 0.37) + uTime * 0.05);",
  "float lump = lumps(vec2(u * 28.0 - t * 7.0, k * 9.0 + off * 9.0), 28.0);",
  "float fine = lumps(vec2(u * 90.0 - t * 22.0, k * 9.0 + off * 30.0), 90.0);",
  "float wide = (i == 0 ? 0.06 : 0.036) * (0.25 + 1.3 * lump);",
  "float body = max(1.0 - across * across, 0.0) * (0.22 + 0.78 * smoothstep(0.35, 0.85, lump * 0.45 + fine * 0.65)) * 0.85 * (1.0 - gas.held);",
  "gas = Gas(body, body * (i == 0 ? 0.56 : 0.76),",
  "if (body > 0.05 + 0.2 * dith) {",
  "look.side = clamp((0.2 + 0.74 * smoothstep(0.0, 0.85, body)) * (1.0 + near + 0.35 * push.z), 0.0, 0.96);",
  "float step = floor(clamp(gas.tone, 0.0, 1.0) * 7.0000 + dith);",
]
const fract = (v: number) => v - Math.floor(v)
const mod = (v: number, by: number) => v - by * Math.floor(v / by)
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (from: number, to: number, v: number) => {
  const x = Math.min(Math.max((v - from) / (to - from), 0), 1)
  return x * x * (3 - 2 * x)
}
function hash(x: number, y: number) {
  let [a, b, c] = [fract(x * 0.1031), fract(y * 0.1031), fract(x * 0.1031)]
  const k = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33)
  ;[a, b, c] = [a + k, b + k, c + k]
  return fract((a + b) * c)
}
function lumps(x: number, y: number, round: number) {
  const [cx, cy] = [Math.floor(x), Math.floor(y)]
  const [kx, ky] = [x - cx, y - cy].map((k) => k * k * (3 - 2 * k)) as [number, number]
  const [x0, x1, y0, y1] = [mod(cx, round), mod(cx + 1, round), mod(cy, 997), mod(cy + 1, 997)]
  return mix(mix(hash(x0, y0), hash(x1, y0), kx), mix(hash(x0, y1), hash(x1, y1), kx), ky)
}

interface Gas {
  body: number
  tone: number
  ramp: number
  held: number
}
function spiral(dx: number, dy: number, R: number, g: Galaxy, seed: number, time: number, gas: Gas) {
  const [cs, sn] = [Math.cos(g.lean), Math.sin(g.lean)]
  const [qx, qy] = [(dx * cs + dy * sn) / R, (dy * cs - dx * sn) / R]
  const [ex, ey] = [qx, qy / g.open]
  const r = Math.hypot(ex, ey)
  if (r > 1.12) return
  gas.held = Math.max(gas.held, 1 - smooth(0.86, 1.12, r))
  const arms = g.arms.length
  const way = (arms * (Math.atan2(ey, ex) * g.spin - time * 0.02) + g.wind * Math.log(Math.max(r, 0.03))) / TAU + seed
  const run = r + time * 0.022 + seed
  const large = lumps(way * 2, run * 5, arms * 2)
  const small = lumps(way * 6 + 3, run * 15, arms * 6)
  const near = Math.floor(way + 0.5)
  const x = way - near + (large - 0.5) * 0.12
  const arm = g.arms[mod(near, arms)]!
  const wide = arm.wide * mix(1, 0.78, r)
  const [ahead, behind] = [Math.max(x, 0) / (wide * 0.3), Math.max(-x, 0) / (wide * (1.2 + 0.8 * small))]
  const end = 1 - smooth(0.66, 1.02, r + (large - 0.5) * 0.3)
  const knot = smooth(0.3, 0.75, large * 0.6 + small * 0.5)
  let body = Math.max(1 - ahead * ahead - behind ** 1.35, 0) * end * (0.6 + 0.4 * knot)
  let tone = body * (0.34 + 0.3 * knot + 0.34 * (1 - r)) - 0.1 * behind * end + (small - 0.5) * 0.12
  let ramp = rampIndex(arm.ramp)
  const heart = Math.hypot(qx, qy / mix(g.open, 1, 0.25)) / g.core
  const [core, glow] = [Math.exp(-heart * heart * 0.9), Math.exp(-heart * 0.75)]
  if (glow > 0.2) {
    const lit = core * 0.62 + glow * (0.3 + 0.38 * body)
    if (lit > tone * 0.9) ramp = 0
    tone = Math.max(tone, lit)
    body = Math.max(body, core + glow * 0.75 * (0.45 + 0.55 * body))
  }
  if (body > gas.body) Object.assign(gas, { body, tone, ramp })
}
function stream(u: number, v: number, world: { x: number; y: number }, unit: number, time: number, gas: Gas) {
  const bend = 0.045 * Math.sin(TAU * u) + 0.03 * Math.sin(2 * TAU * u)
  const slope = TAU * (0.045 * Math.cos(TAU * u) + 0.06 * Math.cos(2 * TAU * u))
  let up = u + v - 1 - bend
  up -= Math.floor(up + 0.5)
  const off = up / Math.hypot((1 - slope) / world.x, 1 / world.y) / unit
  if (Math.abs(off) > 0.2) return
  const t = time * 0.022
  for (let k = 0; k < 3; k++) {
    const middle = (0.075 - 0.012 * k) * Math.sin(TAU * (u * (4 + k) + k * 0.37) + time * 0.05)
    const lump = lumps(u * 28 - t * 7, k * 9 + off * 9, 28)
    const fine = lumps(u * 90 - t * 22, k * 9 + off * 30, 90)
    const across = (off - middle) / ((k === 0 ? 0.06 : 0.036) * (0.25 + 1.3 * lump))
    const body = Math.max(1 - across * across, 0) * (0.22 + 0.78 * smooth(0.35, 0.85, lump * 0.45 + fine * 0.65)) * 0.85 * (1 - gas.held)
    if (body > gas.body) Object.assign(gas, { body, tone: body * (k === 0 ? 0.56 : 0.76), ramp: rampIndex(k === 0 ? "ice" : k === 1 ? "rose" : "cyan") })
  }
}
/** The gas at a place of the sky (CSS px, y up). */
function gasAt(x: number, y: number, size: Size, time: number): Gas {
  const [world, unit, home] = [worldSize(size), galaxyUnit(size), worldAt({ x: 0, y: 0 }, size)]
  const gas = { body: 0, tone: 0, ramp: 0, held: 0 }
  const near = (d: number, round: number) => d - round * Math.round(d / round)
  GALAXIES.forEach((g, i) => spiral(near(x - g.x * size.width, world.x), near(y - g.y * size.height, world.y), g.radius * unit, g, i * 17.3, time, gas))
  stream(home[0] + x / world.x, home[1] + y / world.y, world, unit, time, gas)
  return gas
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lightOf = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(linear) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const LIGHT = Object.values(RAMPS).map((ramp) => ramp.map(lightOf))
/** Over the resting view: how much of it is void, how much is a tone near white, and the light of it all. */
function measure(size: Size, time: number) {
  const [cols, rows] = [Math.ceil(size.width / SKY.pixel), Math.ceil(size.height / SKY.pixel)]
  const sum = { drawn: 0, white: 0, light: 0, most: 0 }
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const gas = gasAt((col + 0.5) * SKY.pixel, (row + 0.5) * SKY.pixel, size, time)
      const dith = (BAYER[(col % 4) + (row % 4) * 4]! + 0.5) / 16
      const body = Math.min(gas.body, 1)
      if (body <= 0.05 + 0.2 * dith) continue
      const area = Math.max(Math.round(Math.min(0.2 + 0.74 * smooth(0, 0.85, body), 0.96) * SKY.pixel), 1) ** 2 / SKY.pixel ** 2
      const light = LIGHT[gas.ramp]![Math.floor(Math.min(Math.max(gas.tone, 0), 1) * (RAMP_STEPS - 1) + dith)]!
      sum.drawn += area
      sum.light += area * light
      if (light > 0.5) sum.white += area
      sum.most = Math.max(sum.most, light)
    }
  const all = cols * rows
  return { void: 1 - sum.drawn / all, white: sum.white / all, light: sum.light / all, most: sum.most }
}

const SIZES: Size[] = [[1440, 900], [1920, 1080], [1024, 768], [390, 844]].map(([width, height]) => ({ width: width!, height: height! }))

describe("the light of the galaxies", () => {
  it("is copied here from what the shader does", () => {
    const shader = buildCellFragment()
    for (const line of PINNED) expect(shader).toContain(line)
  })

  // The white cloud there was once was white in every cell where it was thick.
  it.each(SIZES)("leaves most of the resting view to the void at $width x $height, and never burns, at any moment of an hour", (size) => {
    for (const time of [14, 75, 400, 1333, 3000]) {
      const found = measure(size, time)
      expect(found.void, `void at ${time}`).toBeGreaterThan(0.8)
      expect(found.white, `near white at ${time}`).toBeLessThan(0.025)
      expect(found.light, `light at ${time}`).toBeLessThan(0.045)
      // It is a galaxy, and not a mist.
      expect(found.void, `void at ${time}`).toBeLessThan(0.92)
      expect(found.most, `core at ${time}`).toBeGreaterThan(0.75)
    }
  })

  it("comes round with the world without a seam: every place is as it was, one world over", () => {
    for (const size of SIZES) {
      const world = worldSize(size)
      for (let i = 0; i < 400; i++) {
        const [x, y] = [hash(i, 3) * world.x, hash(i, 8) * world.y]
        const here = gasAt(x, y, size, 30)
        for (const [m, n] of [[1, 0], [0, -1], [-1, 1]] as const) {
          const there = gasAt(x + m * world.x, y + n * world.y, size, 30)
          expect(there.body).toBeCloseTo(here.body, 4)
          expect(there.tone).toBeCloseTo(here.tone, 4)
        }
      }
    }
  })
})
