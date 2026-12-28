import { hexToRgb } from "@/shared/lib/color"

/**
 * Colours by how they look (OKLCH): light from 0 to 1, how much colour, and which one in degrees. Steps that are even
 * here look even, which steps between two hex colours do not.
 */
export type Oklch = readonly [light: number, colour: number, hue: number]

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

function toOklab(hex: string): readonly [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** On a screen, 0 to 1 per channel; outside that where the screen cannot show it. */
function fromOklab(light: number, a: number, b: number): readonly number[] {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toScreen)
}

const hexOf = (rgb: readonly number[]) =>
  `#${rgb.map((v) => Math.round(Math.min(Math.max(v, 0), 1) * 255).toString(16).padStart(2, "0")).join("")}`

export function toOklch(hex: string): Oklch {
  const [l, a, b] = toOklab(hex)
  return [l, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}

const SHOWN = 1e-3
/** What a screen cannot show loses colour until it can: its light and its hue stay. */
export function fromOklch(light: number, colour: number, hue: number): string {
  const turn = (hue * Math.PI) / 180
  const at = (c: number) => fromOklab(light, c * Math.cos(turn), c * Math.sin(turn))
  const fits = (rgb: readonly number[]) => rgb.every((v) => v >= -SHOWN && v <= 1 + SHOWN)
  if (fits(at(colour))) return hexOf(at(colour))
  let [low, high] = [0, colour]
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2
    if (fits(at(middle))) low = middle
    else high = middle
  }
  return hexOf(at(low))
}

/** One colour toward another, evenly to the eye and with no detour through other hues. */
export function blend(from: string, to: string, share: number): string {
  const [p, q] = [toOklab(from), toOklab(to)]
  const [l, a, b] = p.map((v, i) => v + (q[i] - v) * share)
  return hexOf(fromOklab(l, a, b))
}
