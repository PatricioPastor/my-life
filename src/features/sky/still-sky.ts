import { NEBULA } from "@/shared/lib/palette"
import { GALAXIES, RAMP_STEPS, RAMPS, type Ramp } from "./galaxies"

/** The screen it is drawn for, in cells: whatever the real one, it is covered from the middle. */
const COLS = 240
const ROWS = 150

/**
 * A still stand-in for the shader when WebGL2 is unavailable: the galaxy the sky rests on, wound from the same numbers, and
 * its dark planet, in square cells of flat tones. An image to lay over the void.
 */
export function stillSky(): string {
  const { x, y, lean, open, wind, arms, core } = GALAXIES[0]!
  const [cx, cy, radius] = [x * COLS, (1 - y) * ROWS, 92]
  const cells = new Map<number, { size: number; tone: string }>()
  const put = (px: number, py: number, size: number, ramp: Ramp, light: number) => {
    const [col, row] = [Math.floor(px), Math.floor(py)]
    if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return
    const at = row * COLS + col
    const dither = [0.1, 0.6, 0.85, 0.35][(col % 2) + (row % 2) * 2]!
    const tone = RAMPS[ramp][Math.min(Math.max(Math.floor(light * (RAMP_STEPS - 1) + dither), 0), RAMP_STEPS - 1)]!
    if ((cells.get(at)?.size ?? 0) < size) cells.set(at, { size, tone })
  }
  const [cs, sn] = [Math.cos(lean), Math.sin(lean)]
  /** A place of the disc: how far from the core and which way. */
  const seat = (r: number, angle: number) => {
    const [u, v] = [Math.cos(angle) * r * radius, Math.sin(angle) * r * radius * open]
    return [cx + u * cs - v * sn, cy - u * sn - v * cs] as const
  }
  arms.forEach(({ ramp, wide }, arm) => {
    for (let r = 0.14; r < 0.98; r += 0.004) {
      for (let across = 0; across < 1; across += 0.07) {
        const angle = ((arm - 0.4 - across * wide * 0.8) * Math.PI * 2 - wind * Math.log(r)) / arms.length
        const body = (1 - across) * (1 - r ** 4)
        if (body > 0.12) put(...seat(r, angle), 0.25 + 0.65 * body, ramp, body * (0.75 - 0.35 * r))
      }
    }
  })
  for (let r = 0; r < core * 1.3; r += 0.006) for (let a = 0; a < 6.283; a += 0.04) put(...seat(r, a), 1, "rose", 1 - (r / core) * 0.42)
  const paths = new Map<string, string>()
  cells.forEach(({ size, tone }, at) => {
    const side = Math.round(size * 6) / 6
    const from = (1 - side) / 2
    const square = `M${+((at % COLS) + from).toFixed(2)} ${+(Math.floor(at / COLS) + from).toFixed(2)}h${+side.toFixed(2)}v${+side.toFixed(2)}h${-side.toFixed(2)}z`
    paths.set(tone, (paths.get(tone) ?? "") + square)
  })
  const planet = `<circle cx="208" cy="120" r="10.5" fill="${NEBULA.pearl}"/><circle cx="209.2" cy="121" r="10" fill="#211745"/>`
  const drawn = [...paths].map(([tone, d]) => `<path fill="${tone}" d="${d}"/>`).join("")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${COLS} ${ROWS}" width="${COLS * 6}" height="${ROWS * 6}" shape-rendering="crispEdges">${drawn}${planet}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
