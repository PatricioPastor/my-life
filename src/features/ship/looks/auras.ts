/** What a ship may wear around it: words and numbers only. How each one is drawn is in ../aura. */
export const AURA_IDS = ["ninguna", "halo", "orbita", "prisma", "corona", "rayos", "lunas", "eco"] as const
export type AuraId = (typeof AURA_IDS)[number]

export interface AuraInfo {
  name: string
  /** How far from the ship's centre it gets at rest, as a share of the ship's length; 0 is no aura. */
  reach: number
}

export const AURAS: Record<AuraId, AuraInfo> = {
  ninguna: { name: "Sin aura", reach: 0 },
  halo: { name: "Halo", reach: 0.8 },
  orbita: { name: "Órbita", reach: 0.8 },
  prisma: { name: "Prisma", reach: 0.8 },
  corona: { name: "Corona", reach: 0.8 },
  rayos: { name: "Rayos", reach: 0.8 },
  lunas: { name: "Lunas", reach: 0.8 },
  eco: { name: "Eco", reach: 0.8 },
}

export const DEFAULT_AURA: AuraId = "ninguna"
export const isAuraId = (value: unknown): value is AuraId => AURA_IDS.includes(value as AuraId)
