import { PALETTE } from "@/shared/lib/palette"

/** The colours a visitor can give the ship. Each one is a few of them; every tone of the ship comes from these. */
export const PAINT_IDS = [
  "nacar", "brasa", "marea", "jade", "cereza", "noche", "onix", "rally", "chicle", "monte", "cromo", "dulce",
] as const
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
  /** How suddenly the light turns \`body\` into \`hull\`: 1 unless it is said, more is lacquer or metal. */
  gloss?: number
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
  // Black lacquer: the light on it, the wings and the flame are gold.
  onix: {
    name: "Ónix", shadow: "#3A3158", body: "#4E4472", hull: "#FFDF98", accent: "#F2AC32", glass: "#FF4B3A", gloss: 2.4,
    trail: [INK, "#FFE6A8", "#EDA83A", "#96501A"],
  },
  // A racer of the sixties: cream, with royal blue wings.
  rally: {
    name: "Rally", shadow: "#8A4420", body: "#F6CE96", hull: "#FFF8E6", accent: "#4C7EFF", glass: "#FF4A2A",
    trail: ["#FFFDF2", "#FFD9A0", "#FF6A3C", "#2A3FD0"],
  },
  chicle: {
    name: "Chicle", shadow: "#A80F7C", body: "#FFC2EA", hull: INK, accent: "#FF1F9C", glass: "#5AF0FF",
    trail: [INK, "#FFB8E8", "#FF4FB4", "#B0127E"],
  },
  // A field coat: khaki, and orange to be found by.
  monte: {
    name: "Monte", shadow: "#5A3F0E", body: "#A98F3C", hull: "#F6ECBE", accent: "#FF6A14", glass: "#3F9DFF",
    trail: ["#FFFDF0", "#F2DC96", "#D99A2E", "#8A5210"],
  },
  // Steel: a dark hull that shines all at once, bright wings, and a neon in its glass.
  cromo: {
    name: "Cromo", shadow: "#2A3654", body: "#5C7099", hull: "#FFFFFF", accent: "#A8C2F0", glass: "#FF3DE0", gloss: 1.7,
    trail: ["#FFFFFF", "#FFB3F5", "#F53DDB", "#7A2BD0"],
  },
  // Cotton candy: pink that turns cream in the light, with sky blue wings.
  dulce: {
    name: "Dulce", shadow: "#A82E72", body: "#FF7FA6", hull: "#FFF2CC", accent: "#3FC4FF", glass: "#FFE66B",
    trail: ["#FFFDF2", "#FFD3DC", "#FF86AE", "#7A5CF0"],
  },
}

export const DEFAULT_PAINT: PaintId = "nacar"
export const isPaintId = (value: unknown): value is PaintId => PAINT_IDS.includes(value as PaintId)
