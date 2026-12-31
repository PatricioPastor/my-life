import { EMBER_GAS, NEBULA, PALETTE, PORTAL } from "@/shared/lib/palette"

/** The colours a visitor can give the ship. Each one is a few of them; every tone of the hull lies between two. */
export const PAINT_IDS = ["nacar", "brasa", "marea", "jade", "cereza", "noche"] as const
export type PaintId = (typeof PAINT_IDS)[number]

export interface Paint {
  /** Six characters at most: six of them share a phone's width. */
  name: string
  /** The side away from the light: faint, and never black. */
  shadow: string
  /** What it is painted with, seen at half light. */
  body: string
  /** Where the light falls full on it. */
  hull: string
  /** The wings, the tail and the spine. */
  accent: string
  /** What the engines blow, from the mouth to the end. */
  trail: readonly [string, string, string, string]
}

const [GOLD, CLAY, SANDY, BRONZE] = PORTAL.rings

export const PAINTS: Record<PaintId, Paint> = {
  // The sky's own light: white, and then what a galaxy makes of it on its way out.
  nacar: {
    name: "Nácar", shadow: "#2A3040", body: "#9FB2CE", hull: PALETTE.ink, accent: NEBULA.ice,
    trail: [PALETTE.ink, NEBULA.ice, NEBULA.blush, NEBULA.hot],
  },
  // As it was when the sky was embers.
  brasa: { name: "Brasa", shadow: EMBER_GAS.dusk, body: CLAY, hull: PALETTE.ink, accent: SANDY, trail: [PALETTE.ink, GOLD, SANDY, BRONZE] },
  marea: { name: "Marea", shadow: "#1C2470", body: "#2F62F5", hull: "#C4D9FF", accent: "#5FE6FF", trail: ["#F2FBFF", "#7FE6FF", "#4C8DFF", "#3B48D6"] },
  jade: { name: "Jade", shadow: "#0D3D38", body: "#12A67A", hull: "#C6FBDD", accent: "#DDF56A", trail: ["#F6FFE3", "#CDF36B", "#3CCB8C", "#157A6A"] },
  cereza: { name: "Cereza", shadow: "#5A1632", body: "#EA2A5C", hull: "#FFCDD8", accent: "#FFF1E2", trail: ["#FFF6F0", "#FFA9B8", "#F2476F", "#971D4B"] },
  noche: { name: "Noche", shadow: "#2E2B40", body: "#55506B", hull: "#CFC9E4", accent: "#9458FF", trail: ["#FBF4FF", "#D7A8FF", "#9B6BFF", "#5636C2"] },
}

export const DEFAULT_PAINT: PaintId = "nacar"
export const isPaintId = (value: unknown): value is PaintId => PAINT_IDS.includes(value as PaintId)
