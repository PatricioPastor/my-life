import type { GlyphSheet } from "./glyph-sheet"

/**
 * A square canvas for characters that are not in cells: what flies apart, falls back or sparkles. It is drawn again
 * whole, so it is only as large as what happens on it, and it is not in the page's picture while nothing does.
 */
export interface Stage {
  readonly element: HTMLCanvasElement
  /** Makes it this large (CSS px); nothing on it is kept. Asking for what it already is costs nothing. */
  fit(side: number, dpr: number): void
  /** Wipes what the last picture painted. */
  wipe(): void
  /** One character with its centre at (x, y), in CSS px from the centre of the stage. */
  stamp(sheet: GlyphSheet, glyph: number, tone: number, x: number, y: number): void
  /** The centre of the stage goes to this point of its host. */
  place(x: number, y: number): void
  show(on: boolean): void
  dispose(): void
}

/** A canvas over the sky, at the corner of its host: whoever owns it moves it with a transform. */
export function newLayer(doc: Document, part: string): HTMLCanvasElement {
  const canvas = doc.createElement("canvas")
  canvas.style.cssText = "position:absolute;left:0;top:0;max-width:none;pointer-events:none;display:none"
  canvas.setAttribute("aria-hidden", "true")
  canvas.dataset.part = part
  return canvas
}

/** Puts a layer's centre at a point, on whole device pixels: anywhere else its characters blur. */
export function createPlacer(canvas: HTMLCanvasElement): (x: number, y: number, width: number, height: number, dpr: number) => void {
  let [lastX, lastY] = [NaN, NaN]
  return (x, y, width, height, dpr) => {
    const [left, top] = [Math.round((x - width / 2) * dpr), Math.round((y - height / 2) * dpr)]
    if (left === lastX && top === lastY) return
    lastX = left
    lastY = top
    canvas.style.transform = `translate3d(${left / dpr}px, ${top / dpr}px, 0)`
  }
}

export function createStage(doc: Document, part: string): Stage {
  const element = newLayer(doc, part)
  const move = createPlacer(element)
  let ctx: CanvasRenderingContext2D | null = null
  let side = 0
  let density = 1
  let shown = false
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  return {
    element,
    fit(wanted, dpr) {
      if (wanted === side && dpr === density && ctx) return
      side = wanted
      density = dpr
      element.width = element.height = Math.round(side * dpr)
      element.style.width = element.style.height = `${side}px`
      ctx = element.getContext("2d")
      left = top = Infinity
      right = bottom = -Infinity
    },
    wipe() {
      if (right > left) ctx?.clearRect(left, top, right - left, bottom - top)
      left = top = Infinity
      right = bottom = -Infinity
    },
    stamp(sheet, glyph, tone, x, y) {
      if (!ctx) return
      const w = sheet.tileW
      const h = sheet.tileH
      const px = Math.round((x + side / 2) * density - w / 2)
      const py = Math.round((y + side / 2) * density - h / 2)
      if (px < 0 || py < 0 || px + w > element.width || py + h > element.height) return
      sheet.ready(glyph, tone)
      ctx.drawImage(sheet.canvas, glyph * w, tone * h, w, h, px, py, w, h)
      if (px < left) left = px
      if (py < top) top = py
      if (px + w > right) right = px + w
      if (py + h > bottom) bottom = py + h
    },
    place(x, y) {
      move(x, y, side, side, density)
    },
    show(on) {
      if (on === shown) return
      shown = on
      element.style.display = on ? "block" : "none"
    },
    dispose() {
      element.width = element.height = 0
      element.remove()
      ctx = null
    },
  }
}
