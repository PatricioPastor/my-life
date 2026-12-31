import { NEBULA, PALETTE } from "@/shared/lib/palette"
import { PAINTS, type PaintId } from "./paints"

/** What a ship may leave behind it: words and colours only. The form of each one is in ../particles. */
export const TRAIL_IDS = ["juego", "fuego", "hielo", "iris", "burbujas", "estrellas", "pixeles", "trenza"] as const
export type TrailId = (typeof TRAIL_IDS)[number]

/** From the mouth of an engine to the end. The shots and the sparks burn in it too. */
export type Flame = readonly [string, string, string, string]

export interface TrailInfo {
  /** Nine characters at most: four of them share a phone's width. */
  name: string
  /** Null: the one of the paint. */
  flame: Flame | null
  /** The colours of its own form, six at most. */
  tints: readonly string[]
}

const { ink: INK } = PALETTE

export const TRAILS: Record<TrailId, TrailInfo> = {
  juego: { name: "A juego", flame: null, tints: [] },
  fuego: { name: "Fuego", flame: ["#FFFBE8", "#FFCB3D", "#FF5A14", "#B8120E"], tints: [] },
  hielo: { name: "Hielo", flame: ["#FFFFFF", "#CFEFFF", "#6FC3FF", "#2F5FD8"], tints: ["#FFFFFF", "#CFEFFF", "#8FD2FF", "#5C93FF"] },
  // The lights of the sky side by side, each one next to its neighbours: never cyan beside pink.
  iris: {
    name: "Iris", flame: [INK, "#8FE9FF", "#A77BFF", "#D9308F"],
    tints: ["#4FDCF5", "#4C8DFF", "#9A5CFF", "#F04BC8", "#FF8A5C"],
  },
  burbujas: { name: "Burbujas", flame: [INK, "#FFD0F4", "#C98BFF", "#6A48E0"], tints: [INK, "#FFC4F0", "#D79BFF", "#9A7BFF"] },
  estrellas: { name: "Astros", flame: [INK, "#FFEDB0", "#FFB84D", "#D9582A"], tints: ["#FFF6D8", "#FFD468", "#FFB84D", NEBULA.amber] },
  pixeles: { name: "Píxeles", flame: [INK, "#FFF07A", "#FF3D8B", "#5B2BFF"], tints: ["#FFF07A", "#FF9A4D", "#FF3D8B", "#B52BE8", "#5B2BFF"] },
  trenza: { name: "Trenza", flame: [INK, "#9CEBFF", "#FF7A62", "#B0264E"], tints: ["#8CEBFF", "#2E9BE8", "#FF8A66", "#D93A5C"] },
}

export const DEFAULT_TRAIL: TrailId = "juego"
export const isTrailId = (value: unknown): value is TrailId => TRAIL_IDS.includes(value as TrailId)

/** What burns behind a ship of a paint that leaves this trail. */
export const flameOf = (paint: PaintId, trail: TrailId = DEFAULT_TRAIL): Flame => TRAILS[trail].flame ?? PAINTS[paint].trail
