import { describe, expect, it } from "vitest"
import { FILM } from "./film-push"
import { buildCellFragment } from "./shaders"
import { SKY } from "./sky-params"
import { createStir, type Stir } from "./stir"

/**
 * How far the film is moved at a place, as `pushed` and `swells` do in shaders.ts, which a test cannot run: the lines are
 * pinned below. What matters is that the push never folds it: where neighbours keep their order, a band can bend, and
 * cannot break, close into a loop or knot.
 */
type Ring = readonly [x: number, y: number, at: number, strength: number]
const smooth = (from: number, to: number, v: number) => {
  const x = Math.min(Math.max((v - from) / (to - from), 0), 1)
  return x * x * (3 - 2 * x)
}
function pushed(x: number, y: number, now: number, stir: Pick<Stir, "at" | "drag" | "energy" | "rings">, ripples: readonly Ring[]) {
  const [ox, oy] = [x - stir.at.x, y - stir.at.y]
  const hold = Math.exp(-(ox * ox + oy * oy) / FILM.reach ** 2)
  const moved = [stir.drag.x * hold + ox * hold * stir.energy * FILM.bulge, stir.drag.y * hold + oy * hold * stir.energy * FILM.bulge]
  const sum = [0, 0, 0]
  const swells = ([rx, ry, at, strength]: Ring, speed: number, lasts: number) => {
    const age = now - at
    if (strength <= 0 || age < 0 || age > lasts) return
    const dist = Math.hypot(x - rx, y - ry)
    const w = FILM.ringWide * (1 + (0.5 * age) / lasts)
    const q = (dist - age * speed) / w
    const k = Math.exp(-q * q) * (1 - age / lasts) ** 2 * smooth(0, 0.2, age) * strength
    sum[0] += ((x - rx) / Math.max(dist, w)) * k
    sum[1] += ((y - ry) / Math.max(dist, w)) * k
    sum[2] += k
  }
  for (let i = 0; i < FILM.rings; i++) swells(Array.from(stir.rings.slice(i * 4, i * 4 + 4)) as unknown as Ring, FILM.ringSpeed, FILM.ringLasts)
  ripples.forEach((r) => swells(r, SKY.rippleSpeed, 2.4))
  const most = Math.max(sum[2], 1)
  return [moved[0] + (sum[0] / most) * FILM.ringPush, moved[1] + (sum[1] / most) * FILM.ringPush]
}
/** The least a small square of film is left of its size, over a field of 900 by 700 around the middle. 0 is a fold. */
function least(now: number, stir: Stir, ripples: readonly Ring[] = []) {
  const e = 0.5
  let found = 1
  for (let x = 0; x <= 900; x += 15)
    for (let y = 0; y <= 700; y += 15) {
      const [a, b, c] = [pushed(x, y, now, stir, ripples), pushed(x + e, y, now, stir, ripples), pushed(x, y + e, now, stir, ripples)]
      const [xx, yx, xy, yy] = [1 - (b[0] - a[0]) / e, -(b[1] - a[1]) / e, -(c[0] - a[0]) / e, 1 - (c[1] - a[1]) / e]
      found = Math.min(found, xx * yy - xy * yx)
    }
  return found
}
const PATHS = {
  slow: (t: number) => [150 + 120 * t, 350] as const,
  fast: (t: number) => [450 + 380 * Math.sin(t * 5), 350] as const,
  circles: (t: number) => [450 + 170 * Math.cos(t * 4), 350 + 120 * Math.sin(t * 4)] as const,
  shaken: (t: number) => [450 + 60 * Math.sign(Math.sin(t * 25)), 350 + 60 * Math.sign(Math.cos(t * 19))] as const,
}

describe("what moves the film", () => {
  it("is copied here from what the shader does", () => {
    const cells = buildCellFragment()
    for (const line of [
      "vec2 moved = uStir.xy * hold + off * hold * uStir.z *",
      "float w = wide * (1.0 + 0.5 * age / lasts);",
      "float k = exp(-q * q) * left * left * smoothstep(0.0, 0.2, age) * ring.w;",
      "sum += vec3(off / max(dist, w), k) * vec3(k, k, 1.0);",
      "sum /= max(sum.z, 1.0);",
      "vec2 uv = (pos - push.xy - 0.5 * resCss) / minSide;",
    ]) expect(cells).toContain(line)
  })

  it("never folds it, however the hand goes", () => {
    for (const [name, path] of Object.entries(PATHS)) {
      const stir = createStir()
      for (let i = 0; i < 180; i++) {
        stir.step(1 / 60, i / 60, ...path(i / 60), true)
        if (i % 12 === 0) expect(least(i / 60, stir), `${name} at ${i / 60}`).toBeGreaterThan(0.1)
      }
    }
  })

  it("nor when a star is pressed under a moving hand, or several at once", () => {
    const stir = createStir()
    for (let i = 0; i < 120; i++) {
      stir.step(1 / 60, i / 60, ...PATHS.circles(i / 60), true)
      const ripples: Ring[] = [[450, 350, 0.5, 1], [520, 380, 0.6, 1], [400, 300, 0.7, 0.4], [470, 330, 0.8, 1]]
      if (i % 6 === 0) expect(least(i / 60, stir, ripples), `at ${i / 60}`).toBeGreaterThan(0.05)
    }
  })

  it("a shot opens a way without folding it either: it moves nothing on the way itself, and less than its width beside it", () => {
    expect(buildCellFragment()).toContain("sum += vec3(q * k, k);")
    // The steepest slope of q exp(-q²) is 1, on the way itself, where the film spreads; the most it gathers is 0.45, beside it.
    expect(FILM.partPush / FILM.partWide).toBeLessThan(1)
  })
})
