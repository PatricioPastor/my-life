import { PALETTE } from "@/shared/lib/palette"
import type { Point } from "@/features/ship/flight/flight"
import { createChance } from "@/features/ship/particles/emitters"
import { cellFrame, createCellCanvas, type CellCanvas, type CellFrame } from "@/features/ship/solid/cell-canvas"
import { createCells, type GlyphCells } from "@/features/ship/solid/glyph-cells"
import { createGlyphSheet, type GlyphSheet } from "@/features/ship/solid/glyph-sheet"
import { createPlacer, newLayer } from "@/features/ship/solid/stage-canvas"
import type { ShipSound } from "@/features/ship/sound/ship-sound"
import { createLiquid, ROOM, type Liquid, type LiquidLook } from "./liquid"
import { WARP_GLYPHS, WARP_TONES } from "./looks"
import { createMouth, type MouthState } from "./mouth"

export interface WarpOptions {
  /** How wide it is when it is open and seen from the front, in CSS px: from 44 to about 220. */
  size: number
  dpr?: number
  seed?: number
  reduced?: boolean
  /** The ship's own sound: it is heard through its level and its limiter, or not at all. */
  sound?: Pick<ShipSound, "play">
}

export interface Warp {
  readonly state: MouthState
  /** How open it is now, from 0 to 1. */
  readonly openness: number
  readonly size: number
  /** It tears open from a point. Nothing if it is open already. */
  open(): void
  close(): void
  /** Gone at once, in silence. */
  clear(): void
  resize(size: number, dpr: number): void
  /** Its centre, in px of its host. */
  at(x: number, y: number): void
  /** It leans to face this point of its host, more the farther it is. Null is seen from the front. */
  face(to: Readonly<Point> | null): void
  /** How strongly something near calls it, from 0 to 1, and where that is: it turns faster and its drops reach for it. */
  pull(amount: number, from?: Readonly<Point> | null): void
  /** One frame, at `now` (ms). False when nothing here moves: no more frames are needed until something else changes. */
  frame(now: number): boolean
  setReduced(reduced: boolean): void
  /** 0 is all of it; 1 and 2 are drawn less often. */
  setQuality(level: number): void
  /** Out of sight it is not drawn, and it goes on where it was when it comes back. */
  show(on: boolean): void
  dispose(): void
}

const CELL = { w: 5, h: 6, font: 8.2 }
const FINE_DPR = 1.5
/** Its characters are smaller in a smaller one, so it is always made of enough of them. */
function scaleOf(size: number, dpr: number): number {
  const scale = Math.min(Math.max(0.6 + (size - 44) / 260, 0.6), 1.1)
  return dpr >= FINE_DPR ? scale * 0.92 : Math.max(scale, 0.66)
}
/** Its characters are chosen again at most this often, by quality; while it opens and closes, twice as often. */
const PICTURE_MS = [33, 48, 70] as const
/** How soon it turns to face something, and how soon it answers to its call, per second. */
const TURNS = 5
const ANSWERS = 6
/** As far as this many times its size it leans all it can, and never nearer than so many px: a small one would lie flat. */
const FAR = 2.6
const FAR_PX = 460
const FADE_S = 0.18
/** Less motion: always this same moment of it. */
const STILL_S = 2.2

/** A portal that opens in the sky, inside `host`: a disc of thick green light. Nothing is made until it opens. */
export function createWarp(host: HTMLElement, { size: wide, dpr: density = 1, seed = 1, reduced: calm = false, sound }: WarpOptions): Warp {
  const doc = host.ownerDocument
  const mouth = createMouth()
  const look: LiquidLook = { size: 0, torn: 0, spark: -1, leanX: 0, leanY: 0, pull: 0, to: 0 }
  let [size, dpr, reduced, visible] = [wide, density, calm, true]
  let quality = 0
  let made: { canvas: HTMLCanvasElement; frame: CellFrame; sheet: GlyphSheet; paper: CellCanvas; cells: GlyphCells; liquid: Liquid } | null = null
  let canvas: HTMLCanvasElement | null = null
  let move: ReturnType<typeof createPlacer> | null = null
  const centre: Point = { x: 0, y: 0 }
  const facing: Point = { x: 0, y: 0 }
  let faces = false
  let called = 0
  let last: number | null = null
  let owed = 0
  let picturedAt = -Infinity
  let shown = false
  /** With less motion it only comes and goes: how much of it there is, and where that is going. */
  let fade = 0
  let fading = 0
  let drawn = false

  function make() {
    if (made) return made
    canvas ??= newLayer(doc, "warp")
    move ??= createPlacer(canvas)
    const scale = scaleOf(size, dpr)
    const [cellW, cellH] = [CELL.w * scale, CELL.h * scale]
    const frame = cellFrame(size * ROOM + cellW * 4, size * ROOM + cellH * 4, cellW, cellH)
    const sheet = createGlyphSheet(doc, { glyphs: WARP_GLYPHS, tones: WARP_TONES, cellW, cellH, fontPx: CELL.font * scale, ground: PALETTE.void }, dpr)
    const paper = sheet && createCellCanvas(canvas, sheet, frame)
    if (!sheet || !paper) return null
    made = { canvas, frame, sheet, paper, cells: createCells(frame.cols, frame.rows), liquid: createLiquid(frame, size / 2, createChance(seed * 53 + 11)) }
    drawn = false
    picturedAt = -Infinity
    return made
  }
  function put(on: boolean) {
    if (!canvas || on === shown) return
    shown = on
    if (on && !canvas.isConnected) host.append(canvas)
    canvas.style.display = on ? "block" : "none"
  }
  function drop() {
    if (made) made.sheet.canvas.width = 0
    if (canvas) {
      canvas.width = canvas.height = 0
      canvas.remove()
    }
    made = canvas = move = null
    shown = false
  }

  const isClosed = () => mouth.state === "closed"

  /** Where it should lean now, from what it faces. */
  function wantLean(out: Point) {
    out.x = out.y = 0
    if (!faces) return
    const [dx, dy] = [facing.x - centre.x, facing.y - centre.y]
    const distance = Math.hypot(dx, dy)
    if (distance < 1) return
    const much = Math.min(distance / Math.max(size * FAR, FAR_PX), 1)
    out.x = (dx / distance) * much
    out.y = (dy / distance) * much
  }
  const wanted: Point = { x: 0, y: 0 }

  function still(dt: number): boolean {
    fade = fading > fade ? Math.min(fade + dt / FADE_S, fading) : Math.max(fade - dt / FADE_S, fading)
    if (fade === 0 && fading === 0) {
      mouth.set(false)
      put(false)
      return false
    }
    const it = make()
    if (!it) return false
    if (!drawn) {
      wantLean(wanted)
      Object.assign(look, { size: 1, torn: 0, spark: -1, leanX: wanted.x, leanY: wanted.y, pull: 0 })
      it.liquid.step(STILL_S, look)
      it.liquid.draw(it.cells, look)
      it.paper.paint(it.cells, null)
      drawn = true
    }
    it.canvas.style.opacity = String(Math.round(fade * 20) / 20)
    move?.(centre.x, centre.y, it.frame.width, it.frame.height, dpr)
    put(true)
    return fade !== fading
  }

  return {
    get state() {
      return mouth.state
    },
    get openness() {
      return reduced ? fade : Math.min(mouth.size, 1)
    },
    get size() {
      return size
    },
    open() {
      if (reduced) {
        // Also while it fades out: until that is over it still counts as open.
        mouth.set(true)
        fading = 1
        return
      }
      if (mouth.state === "open" || mouth.state === "opening") return
      if (mouth.state === "closed") {
        wantLean(wanted)
        look.leanX = wanted.x
        look.leanY = wanted.y
      }
      mouth.open()
      sound?.play("tear", 0.4 + size / 500)
    },
    close() {
      if (mouth.state === "closed" || mouth.state === "closing") return
      if (reduced) {
        fading = 0
        return
      }
      mouth.close()
      sound?.play("seal", 0.4 + size / 500)
    },
    clear() {
      mouth.set(false)
      fade = fading = 0
      last = null
      put(false)
    },
    resize(next, density) {
      if (next === size && density === dpr) return
      size = next
      dpr = density
      if (made) drop()
    },
    at(x, y) {
      centre.x = x
      centre.y = y
      if (made && shown) move?.(x, y, made.frame.width, made.frame.height, dpr)
    },
    face(to) {
      faces = to !== null
      if (!to) return
      facing.x = to.x
      facing.y = to.y
    },
    pull(amount, from) {
      called = Math.min(Math.max(amount, 0), 1)
      if (from) look.to = Math.atan2(from.y - centre.y, from.x - centre.x)
    },
    frame(now) {
      const dt = last === null ? 0 : Math.min(Math.max((now - last) / 1000, 0), 0.1)
      last = now
      if (!visible) return false
      if (reduced) return still(dt)
      if (isClosed()) {
        put(false)
        last = null
        return false
      }
      const it = make()
      if (!it) return false
      mouth.step(dt)
      if (isClosed()) {
        put(false)
        last = null
        return false
      }
      owed += dt
      const every = PICTURE_MS[quality] / (mouth.state === "open" ? 1 : 2)
      if (now - picturedAt < every - 4) return true
      wantLean(wanted)
      const turned = 1 - Math.exp(-TURNS * owed)
      look.leanX += (wanted.x - look.leanX) * turned
      look.leanY += (wanted.y - look.leanY) * turned
      look.pull += (called - look.pull) * (1 - Math.exp(-ANSWERS * owed))
      if (look.pull < 0.004 && called === 0) look.pull = 0
      look.size = mouth.size
      look.torn = mouth.torn
      look.spark = mouth.spark
      it.liquid.step(owed, look)
      it.liquid.draw(it.cells, look)
      it.paper.paint(it.cells, null)
      owed = 0
      picturedAt = now
      it.canvas.style.opacity = "1"
      move?.(centre.x, centre.y, it.frame.width, it.frame.height, dpr)
      put(true)
      return true
    },
    setReduced(next) {
      if (next === reduced) return
      reduced = next
      const on = mouth.state === "open" || mouth.state === "opening"
      mouth.set(on)
      fade = fading = on ? 1 : 0
      drawn = false
      if (!on) put(false)
    },
    setQuality(level) {
      quality = Math.min(Math.max(Math.round(level), 0), PICTURE_MS.length - 1)
    },
    show(on) {
      if (on === visible) return
      visible = on
      last = null
      if (!on) put(false)
    },
    dispose() {
      mouth.set(false)
      fade = fading = 0
      drop()
    },
  }
}
