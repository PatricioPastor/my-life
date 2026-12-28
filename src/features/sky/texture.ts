/** How the gas is drawn. 0 is the published halftone; the other three are for the visitor's choice, and two go with this file. */
export const TEXTURES = { hoy: 0, "1": 1, "2": 2, "3": 3 } as const

export type SkyTexture = (typeof TEXTURES)[keyof typeof TEXTURES]

/**
 * The texture asked for in `?textura=1`, kept for the visit in a global (a capture may inject it) because the address
 * changes. Only a build made with NEXT_PUBLIC_SKY_LAB=1 listens: in any other the sky is the published one.
 */
export function chosenTexture(): SkyTexture {
  if (process.env.NEXT_PUBLIC_SKY_LAB !== "1" || typeof window === "undefined") return TEXTURES.hoy
  const lab = window as { __textura?: string }
  lab.__textura ??= new URLSearchParams(window.location.search).get("textura") ?? undefined
  const name = lab.__textura
  return name !== undefined && Object.hasOwn(TEXTURES, name) ? TEXTURES[name as keyof typeof TEXTURES] : TEXTURES.hoy
}
