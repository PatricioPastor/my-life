import { RIVERS_APART } from "./far"
import type { SkyParams } from "./sky-params"
import type { Offset } from "./world"

const fract = (v: number) => v - Math.floor(v)
const smoothstep = (from: number, to: number, v: number) => {
  const x = Math.min(Math.max((v - from) / (to - from), 0), 1)
  return x * x * (3 - 2 * x)
}

// The shader's own noise (hash12, vnoise and fbm in shaders.ts), to know how much gas there is without asking the GPU.
function hash(x: number, y: number): number {
  let a = fract(x * 0.1031)
  let b = fract(y * 0.1031)
  let c = a
  const k = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33)
  a += k
  b += k
  c += k
  return fract((a + b) * c)
}
function noise(x: number, y: number): number {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = smoothstep(0, 1, x - i)
  const v = smoothstep(0, 1, y - j)
  const low = hash(i, j) * (1 - u) + hash(i + 1, j) * u
  const high = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u
  return low * (1 - v) + high * v
}
function fbm(px: number, py: number): number {
  let x = px
  let y = py
  let sum = 0
  let share = 0.5
  for (let i = 0; i < 5; i++) {
    sum += share * noise(x, y)
    const turned = (0.8 * x + 0.6 * y) * 2.03 + 17.1
    y = (0.8 * y - 0.6 * x) * 2.03 + 17.1
    x = turned
    share *= 0.5
  }
  return sum / 0.96875
}

const COLS = 24
const ROWS = 16
/** Where there is hardly any gas its few dots would all be "dense"; and past this it is dense whatever is around it. */
const LEAST = 0.09
const MOST = 0.42

/**
 * How dense the gas has to be, at this moment and on this screen, for half of its light to come from there or denser: the
 * film goes white around it. The sky drifts from banks of cloud to a thin veil, and with one fixed density a veil would
 * never be white. A few hundred samples of the view, which starts
 * at `from` (CSS px, y up); it changes as slowly as the gas, so a second apart is plenty.
 */
export function gasBody(time: number, width: number, height: number, p: SkyParams, from: Offset = { x: 0, y: 0 }): number {
  const side = Math.min(width, height)
  const t = time * p.drift
  const [alongX, alongY] = [Math.cos(p.bandAngle), Math.sin(p.bandAngle)]
  const light: { d: number; w: number }[] = []
  let total = 0
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const u = (((i + 0.5) / COLS - 0.5) * width + from.x) / side
      const v = (((j + 0.5) / ROWS - 0.5) * height + from.y) / side
      const [x, y] = [u * p.scale, v * p.scale]
      const qx = fbm(x, y + t * 0.7)
      const qy = fbm(x + 5.2 - t * 0.5, y + 1.3 - t * 0.5)
      const n = fbm(x + p.warp * qx + t * 0.4, y + p.warp * qy - t * 0.25)
      const along = u * alongX + v * alongY
      const wide = v * alongX - u * alongY - p.bandOffset - 0.22 * Math.sin(along * 2.3 + t * 3) - (qx - 0.5) * 0.35
      const across = wide - RIVERS_APART * Math.floor(wide / RIVERS_APART + 0.5)
      const river = Math.exp((-across * across) / (p.bandWidth * p.bandWidth))
      const d = smoothstep(p.threshold, p.threshold + p.softness, n + river * p.band * 0.5 + (p.density - 0.5) * 0.5)
      // A dot's light goes with its area, and the thinnest gas has a dot only now and then.
      const w = Math.min(d * p.levels, 1) * (p.dotMin + (p.dotMax - p.dotMin) * Math.sqrt(d)) ** 2
      total += w
      light.push({ d, w })
    }
  light.sort((a, b) => b.d - a.d)
  let sum = 0
  for (const { d, w } of light) {
    sum += w
    if (sum >= total / 2) return Math.min(Math.max(d, LEAST), MOST)
  }
  return LEAST
}
