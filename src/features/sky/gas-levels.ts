import { RIVERS_APART } from "./far"
import { CONTRAST } from "./shaders"
import type { SkyParams } from "./sky-params"
import type { Offset } from "./world"

const fract = (v: number) => v - Math.floor(v)

// The shader's own noise (hash12, vnoise and swell in shaders.ts), to know how much gas there is without asking the GPU.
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
  const [cx, cy] = [Math.floor(x + 0.5), Math.floor(y + 0.5)]
  const weights = (f: number) => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2]
  const [across, up] = [weights(x - cx), weights(y - cy)]
  let sum = 0
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) sum += up[j] * across[i] * hash(cx + i - 1, cy + j - 1)
  return 0.5 + (sum - 0.5) * CONTRAST
}
const swell = (x: number, y: number) =>
  (noise(x, y) + 0.5 * noise((0.8 * x + 0.6 * y) * 2.03 + 17.1, (0.8 * y - 0.6 * x) * 2.03 + 17.1)) / 1.5

const COLS = 24
const ROWS = 16
/** Where the gas is nearly even, the film still goes from void to lit over this much of it, and not at a step. */
const LEAST_SPAN = 0.12

/**
 * From how much gas the film is lit, and at how much it is all lit, at this moment and on this screen: what the thickest
 * shares of the view (`lit` and `thick`) have. The sky drifts from banks of cloud to hardly any, and with fixed levels it
 * would now be full and now empty; this way there is always a veil, and always calm void around it. A few hundred samples
 * of the view, which starts at `view` (CSS px, y up); it changes as slowly as the gas, so a second apart is plenty.
 */
export function gasLevels(time: number, width: number, height: number, p: SkyParams, view: Offset = { x: 0, y: 0 }): [from: number, to: number] {
  const side = Math.min(width, height)
  const t = time * p.drift
  const [alongX, alongY] = [Math.cos(p.bandAngle), Math.sin(p.bandAngle)]
  const gas: number[] = []
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const u = (((i + 0.5) / COLS - 0.5) * width + view.x) / side
      const v = (((j + 0.5) / ROWS - 0.5) * height + view.y) / side
      const [x, y] = [u * p.scale, v * p.scale]
      const qx = swell(x, y + t * 0.7)
      const qy = swell(x + 5.2 - t * 0.5, y + 1.3 - t * 0.5)
      const n = swell(x + p.warp * qx + t * 0.4, y + p.warp * qy - t * 0.25)
      const along = u * alongX + v * alongY
      const far = v * alongX - u * alongY - p.bandOffset - 0.22 * Math.sin(along * 2.3 + t * 3) - (qx - 0.5) * 0.35
      const across = far - Math.floor(far / RIVERS_APART + 0.5) * RIVERS_APART
      const river = Math.exp((-across * across) / (p.bandWidth * p.bandWidth))
      gas.push(n + river * p.band * 0.5)
    }
  gas.sort((a, b) => b - a)
  const [from, to] = [gas[Math.floor(gas.length * p.lit)], gas[Math.floor(gas.length * p.thick)]]
  return [Math.min(from, to - LEAST_SPAN), to]
}
