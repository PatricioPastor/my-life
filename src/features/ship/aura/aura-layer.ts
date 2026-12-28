import { PALETTE } from "@/shared/lib/palette"
import type { AuraId } from "../looks/auras"
import type { PaintId } from "../looks/paints"
import { createCellCanvas, type CellCanvas } from "../solid/cell-canvas"
import { GLYPHS } from "../solid/glyph-shapes"
import { createGlyphSheet, type GlyphSheet } from "../solid/glyph-sheet"
import type { ShipPainter } from "../solid/ship-painter"
import { auraFrame, auraGlyphs, auraTones, createAura, type Aura, type Weather } from "./aura"

/** The aura on the page: its canvas, there only while one is worn, and the characters of it that changed. */
export interface AuraLayer {
  readonly worn: boolean
  readonly stirred: boolean
  /** Another aura, paint, ship or size: made again round the picture of `painter`. */
  fit(id: AuraId, paint: PaintId, painter: ShipPainter | null, size: number, dpr: number): void
  step(dt: number, weather: Weather): void
  shot(): void
  /** `turned`: the ship's own picture is another one. */
  draw(turned: boolean, zoom: number): void
  /** Where the ship is, and how much of it shows; 0 is nothing. */
  place(x: number, y: number, opacity: number): void
  dispose(): void
}

export function createAuraLayer(host: HTMLElement, newCanvas: () => HTMLCanvasElement): AuraLayer {
  let canvas: HTMLCanvasElement | null = null
  let paper: CellCanvas | null = null
  let aura: Aura | null = null
  let sheet: GlyphSheet | null = null
  let sheetOf = ""
  let half = { x: 0, y: 0 }
  let [wrappedAt, stale] = [-1, true]

  function takeOff() {
    aura = null
    paper = null
    if (sheet) sheet.canvas.width = 0
    sheet = null
    sheetOf = ""
    if (canvas) canvas.width = canvas.height = 0
    canvas?.remove()
    canvas = null
  }

  return {
    get worn() {
      return aura !== null
    },
    get stirred() {
      return aura?.stirred ?? false
    },
    fit(id, paint, painter, size, dpr) {
      if (id === "ninguna" || !painter) return takeOff()
      const { cellW, cellH, fontPx, ...frame } = auraFrame(size)
      const wanted = [id, paint, cellW, dpr].join()
      if (wanted !== sheetOf) {
        sheetOf = wanted
        if (sheet) sheet.canvas.width = 0
        const tones = auraTones(id, paint)
        // The orbit crosses the hull, which it has to hide; the prism is thin lines, over whatever is there. The halo is
        // light and nothing else: with a ground it would be a dark fringe over the gas.
        sheet = createGlyphSheet(
          host.ownerDocument, { glyphs: GLYPHS, tones, cellW, cellH, fontPx, ground: id === "halo" ? undefined : PALETTE.void, soft: id !== "orbita" }, dpr,
        )
        for (const glyph of auraGlyphs(id)) for (let tone = 0; tone < tones.length; tone++) sheet?.ready(glyph, tone)
      }
      if (!sheet) return takeOff()
      if (!canvas) {
        canvas = newCanvas()
        canvas.dataset.part = "aura"
        host.append(canvas)
      }
      paper = createCellCanvas(canvas, sheet, { cellW, cellH, ...frame })
      aura = createAura(id, size, painter.frame, painter.cells, painter.nearAt)
      half = { x: frame.width / 2, y: frame.height / 2 }
      stale = true
    },
    step: (dt, weather) => aura?.step(dt, weather),
    shot: () => aura?.shot(),
    draw(turned, zoom) {
      if (!aura) return
      if (turned || stale || zoom !== wrappedAt) aura.wrap(zoom)
      stale = false
      wrappedAt = zoom
      aura.fill(zoom)
      paper?.paint(aura.cells, null)
    },
    place(x, y, opacity) {
      if (!canvas) return
      canvas.style.visibility = opacity > 0 ? "visible" : "hidden"
      canvas.style.opacity = String(Math.round(opacity * 100) / 100)
      const snap = (v: number) => Math.round(v * (sheet?.dpr ?? 1)) / (sheet?.dpr ?? 1)
      canvas.style.transform = `translate3d(${snap(x - half.x)}px, ${snap(y - half.y)}px, 0)`
    },
    dispose: takeOff,
  }
}
