import { PALETTE } from "@/shared/lib/palette"
import { createGlyphSheet, type GlyphSheet } from "../solid/glyph-sheet"
import type { PaintId } from "../looks/paints"
import { DEFAULT_TRAIL, type TrailId } from "../looks/trails"
import { PARTICLE_GLYPHS, trailGrounds, trailTones } from "./particles"

/** For a ship of the desktop size; the trail of a smaller one is finer, down to a point. */
const CELL = { cellW: 7, cellH: 9, fontPx: 10 }
const FULL_SHIP = 108
const MIN_SCALE = 0.78
/** The trail covers the whole view: past this density it costs memory and nobody sees it. */
const MAX_DPR = 2
/** Round the blocks of a flame there is a thin line of night, as round the ship. */
const INSET = 0.14

/** Some characters to draw, each with its tone. */
export interface Characters {
  readonly alive: number
  each(draw: (x: number, y: number, glyph: number, tone: number) => void): void
}

/** The canvas the trail is drawn on. With nothing alive it is not in the page's picture at all. */
export interface ParticleLayer {
  resize(width: number, height: number, dpr: number, shipSize: number): void
  /** `loose` are the ship's own, away from its hull, with the sheet they are in. */
  draw(flying: readonly Characters[], loose?: Characters, looseSheet?: GlyphSheet | null): void
  setLook(paint: PaintId, trail: TrailId): void
  dispose(): void
}

export function createParticleLayer(canvas: HTMLCanvasElement, paint: PaintId, trail: TrailId = DEFAULT_TRAIL): ParticleLayer {
  let ctx: CanvasRenderingContext2D | null = null
  let sheet: GlyphSheet | null = null
  let size = { width: 0, height: 0, dpr: 1, scale: 1 }
  let sheetScale = 0
  let shown = false
  canvas.style.display = "none"
  /** What the last frame painted, in device px, so only that is wiped. */
  const dirty = { left: 0, top: 0, right: 0, bottom: 0 }

  function wipe() {
    if (dirty.right > dirty.left) ctx?.clearRect(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top)
    dirty.left = dirty.top = Infinity
    dirty.right = dirty.bottom = -Infinity
  }

  /** The memory is taken with the first particle, not when the page loads. */
  function ready(): boolean {
    const [w, h] = [Math.round(size.width * size.dpr), Math.round(size.height * size.dpr)]
    if (w === 0 || h === 0) return false
    if (canvas.width !== w || canvas.height !== h || !ctx) {
      canvas.width = w
      canvas.height = h
      canvas.style.width = `${size.width}px`
      canvas.style.height = `${size.height}px`
      ctx = canvas.getContext("2d")
      dirty.right = dirty.left
    }
    if (sheet?.dpr !== size.dpr || sheetScale !== size.scale) {
      const { dpr, scale } = size
      const cell = { cellW: CELL.cellW * scale, cellH: CELL.cellH * scale, fontPx: CELL.fontPx * scale }
      sheet = createGlyphSheet(canvas.ownerDocument, { glyphs: PARTICLE_GLYPHS, tones: trailTones(paint, trail), ...cell, ground: trailGrounds(paint, trail), inset: INSET, edge: PALETTE.void }, dpr)
      sheetScale = scale
    }
    return ctx !== null && sheet !== null
  }

  /** Copies some characters from their sheet, which may be of a finer screen than the layer. */
  function stamp(target: CanvasRenderingContext2D, some: Characters, from: GlyphSheet) {
    if (some.alive === 0) return
    const { tileW, tileH, canvas: tiles } = from
    const { dpr } = size
    const [w, h] = [(tileW * dpr) / from.dpr, (tileH * dpr) / from.dpr]
    let [l, t, r, b] = [dirty.left, dirty.top, dirty.right, dirty.bottom]
    some.each((x, y, glyph, tone) => {
      const left = Math.round(x * dpr - w / 2)
      const top = Math.round(y * dpr - h / 2)
      if (left < -w || top < -h || left > canvas.width || top > canvas.height) return
      from.ready(glyph, tone)
      target.drawImage(tiles, glyph * tileW, tone * tileH, tileW, tileH, left, top, w, h)
      if (left < l) l = left
      if (top < t) t = top
      if (left + w > r) r = left + w
      if (top + h > b) b = top + h
    })
    dirty.left = l
    dirty.top = t
    dirty.right = Math.ceil(r)
    dirty.bottom = Math.ceil(b)
  }

  return {
    resize(width, height, dpr, shipSize) {
      const scale = Math.min(Math.max(shipSize / FULL_SHIP, MIN_SCALE), 1)
      size = { width, height, dpr: Math.min(dpr, MAX_DPR), scale }
    },
    draw(flying, loose, looseSheet) {
      if (!loose?.alive && flying.every((some) => some.alive === 0)) {
        if (!shown) return
        wipe()
        shown = false
        canvas.style.display = "none"
        return
      }
      if (!ready() || !ctx || !sheet) return
      if (!shown) {
        shown = true
        canvas.style.display = "block"
      }
      wipe()
      for (const some of flying) stamp(ctx, some, sheet)
      if (loose && looseSheet) stamp(ctx, loose, looseSheet)
    },
    setLook(nextPaint, nextTrail) {
      if (nextPaint === paint && nextTrail === trail) return
      paint = nextPaint
      trail = nextTrail
      sheet = null
    },
    dispose() {
      canvas.width = canvas.height = 0
      if (sheet) sheet.canvas.width = 0
      ctx = null
      sheet = null
    },
  }
}
