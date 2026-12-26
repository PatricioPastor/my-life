import type { Grid } from "./glyphs"
import type { TunnelFrame } from "./tunnel-frames"

/** The size a painter draws at: CSS px, the capped pixel ratio, and the backing store both give. */
export interface TunnelView {
  width: number
  height: number
  dpr: number
  grid: Grid
  /** The CSS font of the glyphs, at the grid's size. */
  font: string
  /** False while the real font is still on its way; the same `font` string then draws with a fallback. */
  fontReady: boolean
}

/** Puts frames on screen. One draws with WebGL2, the other with a 2D canvas; both show the same tunnel. */
export interface TunnelPainter {
  /** False while the painter cannot draw yet; the tunnel waits for it instead of playing unseen. */
  ready: () => boolean
  resize: (view: TunnelView) => void
  paint: (frame: TunnelFrame) => void
  dispose: () => void
}

/** Sizes a canvas's backing store; setting it clears the canvas, so an unchanged size is left alone. */
export function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number): void {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
}
