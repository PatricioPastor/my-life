import type { PaintId } from "../looks/paints"
import type { ShipId } from "../ships/catalog"
import { shipModel } from "../ships/models"
import { createShipPainter, shipSheet } from "../solid/ship-painter"

/** Seen from its front corner, where a ship tells itself apart from the others. */
const POSE = { heading: 0.62, pitch: 0.06, roll: 0 }
/** A ship seen from there, over its length; and the least and the most it is drawn at. */
const ACROSS = 1.1
const [LEAST, MOST] = [44, 64]

/** Draws every `canvas[data-mini]` inside `root`: a small ship, still, in this paint, as wide as its mark. */
export function drawMinis(root: HTMLElement, paint: PaintId): void {
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>("canvas[data-mini]")]
  const size = Math.min(Math.max(Math.round((canvases[0]?.parentElement?.clientWidth ?? 0) / ACROSS), LEAST), MOST)
  const sheet = shipSheet(root.ownerDocument, size, Math.min(window.devicePixelRatio || 1, 3), paint)
  if (!sheet) return
  for (const canvas of canvases) {
    createShipPainter(canvas, sheet, shipModel(canvas.dataset.mini as ShipId), size)?.draw(POSE, 0.2)
  }
}
