import { rgba } from "@/shared/lib/color"
import type { BlendCache } from "./color-blend"
import { CHARS, FIELDS } from "./tunnel-frames"
import { sizeCanvas, type TunnelPainter, type TunnelView } from "./tunnel-painter"

/**
 * Paints the tunnel with fillText on a 2D canvas: the fallback where WebGL2 is missing, lost or emulated in software.
 * `bloom` gets a half-resolution copy that CSS blurs and screen-blends over it. Null when there is no 2D canvas.
 */
export function createCanvasPainter(
  canvas: HTMLCanvasElement,
  bloom: HTMLCanvasElement | null,
  colors: BlendCache,
  deep: string,
): TunnelPainter | null {
  const ctx = canvas.getContext("2d", { alpha: false })
  if (!ctx) return null
  const bloomCtx = bloom ? bloom.getContext("2d", { alpha: false }) : null
  const clear = rgba(deep, 0)
  const edge = rgba(deep, 0.72)
  let view: TunnelView | null = null
  // The glyphs of a frame in color order, so fillStyle changes once per color: a counting sort over the color keys.
  const starts = new Uint32Array(colors.count + 1)
  let order = new Uint16Array(0)

  return {
    ready: () => true,

    resize(next) {
      view = next
      const w = Math.floor(next.width * next.dpr)
      const h = Math.floor(next.height * next.dpr)
      sizeCanvas(canvas, w, h)
      if (bloom) sizeCanvas(bloom, Math.max(Math.floor(w / 2), 1), Math.max(Math.floor(h / 2), 1))
    },

    paint(frame) {
      if (!view) return
      const { width: W, height: H, dpr, grid } = view
      const { cells, count, cx, cy, reach, glow, glowR, strength } = frame
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = "source-over"
      ctx.fillStyle = deep
      ctx.fillRect(0, 0, W, H)

      if (order.length < count) order = new Uint16Array(cells.length / FIELDS)
      starts.fill(0)
      for (let n = 0; n < count; n++) starts[cells[n * FIELDS + 3] + 1]++
      for (let key = 0; key < colors.count; key++) starts[key + 1] += starts[key]
      // Placing a glyph moves its color's start forward, so afterwards starts[key] is where that color ends.
      for (let n = 0; n < count; n++) order[starts[cells[n * FIELDS + 3]]++] = n

      ctx.font = view.font
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      let n = 0
      for (let key = 0; key < colors.count; key++) {
        if (n === starts[key]) continue
        ctx.fillStyle = colors.colorOf(key)
        for (; n < starts[key]; n++) {
          const at = order[n] * FIELDS
          ctx.fillText(CHARS[cells[at + 2]], cells[at] * grid.cw + grid.cw / 2, cells[at + 1] * grid.ch + grid.ch / 2)
        }
      }

      // Vignette: the edges sink into the dark, which sells the depth.
      const vig = ctx.createRadialGradient(cx, cy, reach * 0.35, cx, cy, reach)
      vig.addColorStop(0, clear)
      vig.addColorStop(1, edge)
      ctx.fillStyle = vig
      ctx.fillRect(0, 0, W, H)

      ctx.globalCompositeOperation = "lighter"
      const tint = (alpha: number) => `rgba(${glow[0]}, ${glow[1]}, ${glow[2]}, ${alpha})`
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR)
      grad.addColorStop(0, tint(Math.min(strength, 0.95)))
      grad.addColorStop(0.35, tint(strength * 0.4))
      grad.addColorStop(1, tint(0))
      ctx.fillStyle = grad
      ctx.fillRect(cx - glowR, cy - glowR, glowR * 2, glowR * 2)
      ctx.globalCompositeOperation = "source-over"

      // Bloom: one half-resolution copy; CSS blurs it and screen-blends it back over the tunnel.
      if (bloom && bloomCtx) {
        bloomCtx.drawImage(canvas, 0, 0, bloom.width, bloom.height)
        bloom.style.opacity = String(frame.bloom)
      }
    },

    dispose() {},
  }
}
