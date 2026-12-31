import type { Chance } from "@/features/ship/particles/emitters"
import { BLANK, holdLevel, type GlyphCells } from "@/features/ship/solid/glyph-cells"
import type { CellFrame } from "@/features/ship/solid/cell-canvas"
import { createDrops, FARTHEST } from "./drops"
import { CRESTS, THICK, WARP_TONES, warpGlyph } from "./looks"
import { SPARK_S, WIDEST } from "./mouth"

/** How it looks at one moment. */
export interface LiquidLook {
  /** From 0 to `WIDEST`, how far from round, and the spark of its beginning or its end (see `Mouth`). */
  size: number
  torn: number
  spark: number
  /** Where it faces: a way on the screen, as long as it leans. 0 is seen from the front, 1 is as flat as it gets. */
  leanX: number
  leanY: number
  /** How strongly something near calls it, from 0 to 1, and which way that is. */
  pull: number
  to: number
}

export interface Liquid {
  /** It moves on its own: arms, edge and drops. */
  step(dt: number, look: Readonly<LiquidLook>): void
  draw(cells: GlyphCells, look: Readonly<LiquidLook>): void
}

/** Room around it for its widest moment and the drops that leave it, in radii. */
export const ROOM = Math.max(WIDEST * 1.16, 1 + FARTHEST)
/** How narrow it gets when it leans all the way, and how near the eye is, in radii. */
const FLAT = 0.6
const EYE = 3.6
const LEAN_STEPS = 40
/** A disc smaller than this has two arms and a thicker rim: more would be noise. */
const SMALL_CELLS = 19
/** How far its rim swells toward what calls it, in radii. */
const SWELL = 0.3
/** How soft two parts that meet are: a drop leaves the rim with a neck. */
const GOO = 0.1

const GLYPH = { thick: THICK.map(warpGlyph), crest: CRESTS.map(warpGlyph), star: warpGlyph("*"), plus: warpGlyph("+"), dot: warpGlyph(".") }
const TONES = WARP_TONES.length
const TOP = TONES - 1
const NONE = 9

const smooth = (from: number, to: number, v: number) => {
  const t = (v - from) / (to - from)
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)
}

/** The rim is worked out at this many angles, and in between it is one of them. */
const ANGLES = 256
const TURN = ANGLES / (Math.PI * 2)

/** The thick liquid of a portal on a grid of characters, for a disc of `radius` px. */
export function createLiquid({ cols, rows, cellW, cellH }: CellFrame, radius: number, chance: Chance): Liquid {
  const count = cols * rows
  const plain = (radius * 2) / cellW < SMALL_CELLS
  const drops = createDrops(plain ? 7 : 16, chance)
  drops.spread()
  /** Where each cell is on the plane of the disc: across it, how far, the angle, and how deep in its spiral. */
  const [px, py, far, angle, wound] = Array.from({ length: 5 }, () => new Float32Array(count))
  /** How deep in the liquid each cell is, in radii, and how high the liquid is there. */
  const depth = new Float32Array(count)
  const height = new Float32Array(count)
  /** Where the liquid is a drop and not the disc. */
  const loose = new Uint8Array(count)
  /** How far the rim is now, all round. */
  const rims = new Float32Array(ANGLES)
  let leaned = ""
  let [c, s, dx, dy] = [1, 0, 1, 0]
  let [first, last] = [0, rows - 1]
  const start = chance() * 40
  let flow = start
  let time = start
  /** What bends its edge now. */
  let [size, torn, pull, to, live] = [0, 0, 0, 0, 1]

  /** The plane it lies on, seen in perspective: the side toward where it faces is the far one. */
  function lean(x: number, y: number) {
    const steps = `${Math.round(x * LEAN_STEPS)},${Math.round(y * LEAN_STEPS)}`
    if (steps === leaned) return
    leaned = steps
    const much = Math.min(Math.hypot(x, y), 1)
    ;[dx, dy] = much > 0.01 ? [x / Math.hypot(x, y), y / Math.hypot(x, y)] : [1, 0]
    c = 1 - (1 - FLAT) * much
    s = Math.sqrt(1 - c * c)
    ;[first, last] = [rows, -1]
    for (let row = 0, i = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        const [sx, sy] = [((col + 0.5 - cols / 2) * cellW) / radius, ((row + 0.5 - rows / 2) * cellH) / radius]
        const [along, across] = [sx * dx + sy * dy, sy * dx - sx * dy]
        const room = EYE * c - along * s
        const p = room > 0.3 ? (along * EYE) / room : NONE
        const q = (across * (EYE + p * s)) / EYE
        px[i] = p * dx - q * dy
        py[i] = p * dy + q * dx
        far[i] = Math.hypot(px[i], py[i])
        if (far[i] > ROOM) continue
        angle[i] = Math.atan2(py[i], px[i])
        wound[i] = Math.log(far[i] + 0.09)
        first = Math.min(first, row)
        last = Math.max(last, row)
      }
    }
  }

  /** Where the rim is, at an angle: it breathes, it is never round, and it swells toward what calls it. */
  function edge(a: number): number {
    const waves = 0.036 * Math.sin(3 * a + time * 1.1) + 0.026 * Math.sin(5 * a - time * 1.7) + 0.016 * Math.sin(8 * a + time * 2.3)
    const breath = 0.018 * Math.sin(time * 1.9)
    const toward = pull > 0 ? pull * SWELL * Math.max(Math.cos(a - to), 0) ** 7 : 0
    return size * (0.965 + (waves + breath) * live + toward + torn * Math.cos(2 * (a - 0.7)))
  }

  /** The disc, and the drops that stick to it. */
  function pour() {
    depth.fill(-NONE)
    loose.fill(0)
    for (let k = 0; k < ANGLES; k++) rims[k] = edge(k / TURN)
    const most = size * (1.12 + pull * SWELL + Math.abs(torn)) + 0.05
    for (let i = first * cols; i < (last + 1) * cols; i++) if (far[i] < most) depth[i] = rims[Math.round(angle[i] * TURN) & (ANGLES - 1)] - far[i]
    if (size < 0.5) return
    for (const drop of drops.all) {
      const wide = drop.radius + GOO
      const along = drop.x * dx + drop.y * dy
      const across = drop.y * dx - drop.x * dy
      const close = EYE / (EYE + along * s)
      const [ax, ay] = [along * c * close, across * close]
      const [sx, sy] = [(ax * dx - ay * dy) * radius, (ax * dy + ay * dx) * radius]
      const x0 = Math.max(Math.floor((sx - wide * radius * 1.3) / cellW + cols / 2), 0)
      const x1 = Math.min(Math.ceil((sx + wide * radius * 1.3) / cellW + cols / 2), cols - 1)
      const y0 = Math.max(Math.floor((sy - wide * radius * 1.3) / cellH + rows / 2), 0)
      const y1 = Math.min(Math.ceil((sy + wide * radius * 1.3) / cellH + rows / 2), rows - 1)
      for (let row = y0; row <= y1; row++) {
        for (let i = row * cols + x0; i <= row * cols + x1; i++) {
          const own = drop.radius - Math.hypot(px[i] - drop.x, py[i] - drop.y)
          const other = depth[i]
          const near = Math.max(GOO - Math.abs(own - other), 0) / GOO
          depth[i] = Math.max(own, other) + near * near * GOO * 0.25
          if (depth[i] > 0 && other < own + GOO * 0.4) loose[i] = 1
        }
      }
    }
  }

  /** Its arms: three spirals, each at its own pace, that melt into one another from the middle to the rim. */
  function stir() {
    for (let i = first * cols; i < (last + 1) * cols; i++) {
      if (depth[i] <= 0) {
        height[i] = 0
        continue
      }
      // As it opens, its arms open with it.
      const r = far[i] / Math.max(size, 0.2)
      const w = wound[i]
      const a = angle[i] + 0.3 * Math.sin(4.6 * r - flow * 0.7)
      const inside = 1 - smooth(0.2, 0.58, r)
      const outside = smooth(0.5, 0.92, r)
      let h: number
      if (plain) h = (1 - outside) * Math.sin(2 * a + 4.4 * w - flow * 2.1) + outside * Math.sin(2 * a + 4.4 * w - flow * 1.2)
      else {
        const edging = outside * (1 - inside)
        const middle = 1 - inside - edging
        h = 0.16 * Math.sin(7 * a - 9 * r + flow * 1.3)
        if (inside > 0) h += inside * Math.sin(2 * a + 5 * w - flow * 2.7)
        if (middle > 0) h += middle * Math.sin(3 * a + 6.4 * w - flow * 1.7)
        if (edging > 0) h += edging * Math.sin(4 * a + 8 * w - flow * 1.05)
      }
      height[i] = smooth(-0.8, 0.5, h)
    }
  }

  const put = (cells: GlyphCells, x: number, y: number, glyph: number, tone: number) => {
    const [col, row] = [Math.floor(cols / 2 + x), Math.floor(rows / 2 + y)]
    if (col < 0 || row < 0 || col >= cols || row >= rows) return
    cells.glyphs[row * cols + col] = glyph
    cells.tones[row * cols + col] = Math.min(Math.max(Math.round(tone), 0), TOP)
  }
  /** A star with four points, and what flies off it. */
  function flash(cells: GlyphCells, t: number) {
    const open = Math.sin(Math.PI * Math.min(t * 1.15 + 0.12, 1))
    const arm = Math.round(open * Math.min(3 + radius / 24, 7))
    for (let k = arm; k >= 1; k--) {
      const tone = TOP - (k / (arm + 1)) * 8
      put(cells, k, 0, GLYPH.crest[0], tone)
      put(cells, -k, 0, GLYPH.crest[0], tone)
      put(cells, 0, k, GLYPH.crest[2], tone)
      put(cells, 0, -k, GLYPH.crest[2], tone)
    }
    put(cells, 0, 0, open > 0.3 ? GLYPH.star : GLYPH.plus, TOP)
    const out = (1 - (1 - t) ** 3) * (radius * 0.42 + 8)
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + start + (k % 3) * 0.21
      const r = out * (0.62 + 0.38 * ((k * 5) % 9) / 8)
      put(cells, (Math.cos(a) * r) / cellW, (Math.sin(a) * r) / cellH, t < 0.5 ? GLYPH.thick[5] : GLYPH.dot, TOP - 2 - t * 8)
    }
  }

  return {
    step(dt, look) {
      ;({ size, torn, pull, to } = look)
      // It turns faster while it opens and closes, and as something comes near.
      const hurry = 1 + 1.5 * look.pull + 2.6 * Math.abs(1 - look.size)
      flow += dt * hurry
      time += dt * (1 + 0.7 * look.pull)
      drops.step(dt * (1 + 0.5 * look.pull), edge, look.pull, look.to)
    },
    draw(cells, look) {
      ;({ size, torn, pull, to } = look)
      lean(look.leanX, look.leanY)
      live = 1 + 1.6 * Math.min(Math.abs(1 - size), 1)
      const { glyphs, tones } = cells
      if (size > 0) {
        pour()
        stir()
      } else depth.fill(-NONE)
      // Closing, all its light goes with it into the point.
      const hot = size < 1 ? (1 - size) * 0.55 : 0
      const rim = plain ? 0.16 : 0.115
      const skin = (0.45 * Math.max(cellW, cellH)) / radius
      // Its outer rows stay empty: every cell of it has neighbours.
      for (let i = cols; i < count - cols; i++) {
        const d = depth[i]
        if (d <= (glyphs[i] === BLANK ? 0.2 * skin : 0)) {
          glyphs[i] = BLANK
          continue
        }
        const h = height[i]
        const gx = height[i + 1] - height[i - 1]
        const gy = height[i + cols] - height[i - cols]
        const r = far[i] / Math.max(size, 0.2)
        const heart = 1 - smooth(0.08, 0.36, r + 0.05 * Math.sin(2 * angle[i] - flow * 2.7))
        // Thick: what faces up and left shines, and just inside the rim there is a dark groove.
        const wall = smooth(0, skin, d) * (1 - smooth(rim * 0.62, rim * 1.25, d))
        const groove = smooth(rim * 0.9, rim * 1.5, d) * (1 - smooth(rim * 1.5, rim * 3.4, d))
        let light = 0.17 + 0.52 * h * (1 - 0.6 * groove) + 0.24 * (gx + gy) * (1 - wall)
        light += (1 - light) * heart * 0.95
        const lip = 0.76 + 0.1 * Math.sin(2 * angle[i] - time * 1.4) + 0.1 * (-px[i] - py[i])
        light = light + (lip - light) * wall
        if (d < skin * 0.8) light = Math.min(light, 0.4)
        if (loose[i]) light = Math.min(0.5 + (d / skin) * 0.22, 0.86)
        light = Math.min(Math.max(light * (plain ? 1.14 : 1.03) + hot, 0), 1)
        const was = glyphs[i]
        tones[i] = holdLevel(light * TONES - 0.5, was === BLANK ? -1 : tones[i], TONES)
        const steep = Math.abs(gx) + Math.abs(gy)
        if (loose[i]) glyphs[i] = GLYPH.thick[Math.min(5 + Math.floor((d / skin) * 2.4), 9)]
        else if (d < skin * 1.3 && !plain) glyphs[i] = along(angle[i])
        else if (steep > 0.62 && light < 0.62) glyphs[i] = crest(gx, gy)
        else glyphs[i] = GLYPH.thick[holdLevel((0.12 + 0.94 * light) * THICK.length - 0.5, GLYPH.thick.indexOf(was), THICK.length)]
      }
      if (look.spark >= 0) flash(cells, look.spark / SPARK_S)
    },
  }

  /** The line a crest runs along: across the way it rises. */
  function crest(gx: number, gy: number): number {
    const turn = Math.round(Math.atan2(gx / cellW, -gy / cellH) / (Math.PI / 4))
    return GLYPH.crest[((turn % 4) + 4) % 4]
  }
  /** Round the rim, the line that follows it. */
  function along(a: number): number {
    const [x, y] = [Math.cos(a), Math.sin(a)]
    const [p, q] = [(x * dx + y * dy) * c, y * dx - x * dy]
    // Its normal on the screen, of an ellipse that is narrow along (dx, dy).
    const [nx, ny] = [p / (c * c) * dx - q * dy, p / (c * c) * dy + q * dx]
    return crest(nx * cellW, ny * cellH)
  }
}
