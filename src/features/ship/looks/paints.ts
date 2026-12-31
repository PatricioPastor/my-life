import { PALETTE } from "@/shared/lib/palette"

/** The colours a visitor can give the ship. Each one is a few of them; every tone of the ship comes from these. */
export const PAINT_IDS = ["nacar", "brasa", "marea", "jade", "cereza", "noche"] as const
export type PaintId = (typeof PAINT_IDS)[number]

export interface Paint {
  /** Six characters at most: six of them share a phone's width. */
  name: string
  /** The side of the hull away from the light: deep, and full of colour. */
  shadow: string
  /** What the hull is painted with, seen at half light. */
  body: string
  /** Where the light falls full on it. */
  hull: string
  /** The wings, the tail and the spine. */
  accent: string
  /** The glass of the cockpit. */
  glass: string
  /** What the engines blow, from the mouth to the end; their rims are the last but one. */
  trail: readonly [string, string, string, string]
}

const { ink: INK } = PALETTE

export const PAINTS: Record<PaintId, Paint> = {
  nacar: {
    name: "Nácar", shadow: "#3A34E0", body: "#B0C8FF", hull: INK, accent: "#FF5A1F", glass: "#19D8FF",
    trail: [INK, "#8CF3FF", "#1FB6FF", "#4A4DFF"],
  },
  brasa: {
    name: "Brasa", shadow: "#A3230A", body: "#FF7A14", hull: "#FFE6A0", accent: "#FF3A22", glass: "#4DEBFF",
    trail: [INK, "#FFE07A", "#FF9A1F", "#F0420C"],
  },
  marea: {
    name: "Marea", shadow: "#0F2BB8", body: "#1676FF", hull: "#BFF6FF", accent: "#FF7440", glass: PALETTE.signal,
    trail: ["#F2FFFF", "#7DF0FF", "#1E9BFF", "#2340F0"],
  },
  jade: {
    name: "Jade", shadow: "#04566E", body: "#00AFC0", hull: "#D2FBFF", accent: "#FFB01F", glass: "#FF7F5C",
    trail: ["#F4FFFF", "#8DF5F5", "#00C2CF", "#056F8E"],
  },
  cereza: {
    name: "Cereza", shadow: "#8A0A22", body: "#F5122E", hull: "#FFC2AC", accent: "#FFE7A6", glass: "#6FE9FF",
    trail: ["#FFFAF2", "#FFC98F", "#FF5140", "#C20A2E"],
  },
  noche: {
    name: "Noche", shadow: "#3418B4", body: "#6A35FF", hull: "#DCD2FF", accent: "#22F0FF", glass: "#FF6AD5",
    trail: ["#FFFFFF", "#D9C2FF", "#9A5CFF", "#5A22E8"],
  },
}

export const DEFAULT_PAINT: PaintId = "nacar"
export const isPaintId = (value: unknown): value is PaintId => PAINT_IDS.includes(value as PaintId)
