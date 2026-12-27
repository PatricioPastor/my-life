import { createGlyphSheet, type GlyphSheet } from "../solid/glyph-sheet"
import { PARTICLE_GLYPHS, PARTICLE_TONES, type Pool } from "./particles"

/** For a ship of the desktop size; the trail of a smaller one is finer, down to a point. */
const CELL = { cellW: 7, cellH: 9, fontPx: 10 }
const FULL_SHIP = 108
const MIN_SCALE = 0.78
/** The trail covers the whole view: past this density it costs memory and nobody sees it. */
const MAX_DPR = 2

/** The canvas the trail is drawn on. Without particles it is not in the page's picture at all. */
export interface ParticleLayer {
  resize(width: number, height: number, dpr: number, shipSize: number): void
  draw(pool: Pool): void
  dispose(): void
}

export function createParticleLayer(canvas: HTMLCanvasElement): ParticleLayer {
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
      sheet = createGlyphSheet(canvas.ownerDocument, { glyphs: PARTICLE_GLYPHS, tones: PARTICLE_TONES, ...cell }, dpr)
      sheetScale = scale
    }
    return ctx !== null && sheet !== null
  }

  return {
    resize(width, height, dpr, shipSize) {
      const scale = Math.min(Math.max(shipSize / FULL_SHIP, MIN_SCALE), 1)
      size = { width, height, dpr: Math.min(dpr, MAX_DPR), scale }
    },
    draw(pool) {
      if (pool.alive === 0) {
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
      const { tileW, tileH, dpr, canvas: tiles } = sheet
      const [from, target] = [sheet, ctx]
      pool.each((x, y, glyph, tone) => {
        const left = Math.round(x * dpr - tileW / 2)
        const top = Math.round(y * dpr - tileH / 2)
        if (left < -tileW || top < -tileH || left > canvas.width || top > canvas.height) return
        from.ready(glyph, tone)
        target.drawImage(tiles, glyph * tileW, tone * tileH, tileW, tileH, left, top, tileW, tileH)
        dirty.left = Math.min(dirty.left, left)
        dirty.top = Math.min(dirty.top, top)
        dirty.right = Math.max(dirty.right, left + tileW)
        dirty.bottom = Math.max(dirty.bottom, top + tileH)
      })
    },
    dispose() {
      canvas.width = canvas.height = 0
      if (sheet) sheet.canvas.width = 0
      ctx = null
      sheet = null
    },
  }
}
