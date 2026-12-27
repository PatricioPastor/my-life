import { chosenShip, subscribeShip } from "../remembered"
import type { ShipId } from "../ships/catalog"
import { shipModel } from "../ships/models"
import { createShipPainter, shipFrame, shipSheet, type ShipPainter } from "../solid/ship-painter"

/** One turn in about fifteen seconds. */
const TURN_PER_S = 0.42
/** How a parked ship is seen: from its front corner. */
const PARKED = { heading: 0.62, pitch: 0.06, roll: 0 }
/** The turn changes characters a few times per second; drawing more often would show the same picture. */
const FRAME_MS = 1000 / 30
const GLOW = 0.35
const MAX_SIZE = 108
const MIN_SIZE = 60

interface Berth {
  id: ShipId
  canvas: HTMLCanvasElement
  painter: ShipPainter | null
  heading: number
}

/** Draws every `[data-ship]` of the group into its canvas and turns the chosen one while it is in sight. */
export function showShips(group: HTMLElement): () => void {
  const reduce = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
  const berths: Berth[] = [...group.querySelectorAll<HTMLElement>("[data-ship]")].map((node) => ({
    id: node.dataset.ship as ShipId, canvas: node.querySelector("canvas")!, painter: null, heading: PARKED.heading,
  }))
  let size = 0
  let raf = 0
  let last = 0
  let inSight = true

  const draw = (b: Berth) => b.painter?.draw({ ...PARKED, heading: b.heading }, GLOW)

  /** As large as the berth allows. */
  function fit() {
    const width = berths[0]?.canvas.parentElement?.clientWidth || shipFrame(MAX_SIZE).width
    const wanted = Math.round(Math.min(Math.max((width / shipFrame(MAX_SIZE).width) * MAX_SIZE, MIN_SIZE), MAX_SIZE) / 4) * 4
    if (wanted === size) return
    size = wanted
    const sheet = shipSheet(document, size, Math.min(window.devicePixelRatio || 1, 3))
    for (const b of berths) {
      b.painter = sheet && createShipPainter(b.canvas, sheet, shipModel(b.id), size)
      draw(b)
    }
  }

  function tick(now: number) {
    raf = requestAnimationFrame(tick)
    if (now - last < FRAME_MS - 2) return
    const elapsed = Math.min((now - last) / 1000, 0.1)
    last = now
    const chosen = berths.find((b) => b.id === chosenShip())
    if (!chosen) return
    chosen.heading += TURN_PER_S * elapsed
    draw(chosen)
  }
  function run() {
    cancelAnimationFrame(raf)
    raf = 0
    if (reduce?.matches || document.hidden || !inSight || !berths[0]?.painter) return
    last = performance.now()
    raf = requestAnimationFrame(tick)
  }

  fit()
  run()
  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(() => (fit(), run())) : null
  resized?.observe(group)
  const seen =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([entry]) => {
          inSight = entry.isIntersecting
          run()
        })
      : null
  seen?.observe(group)
  reduce?.addEventListener("change", run)
  document.addEventListener("visibilitychange", run)
  const stopHearing = subscribeShip(run)
  return () => {
    cancelAnimationFrame(raf)
    resized?.disconnect()
    seen?.disconnect()
    reduce?.removeEventListener("change", run)
    document.removeEventListener("visibilitychange", run)
    stopHearing()
  }
}
