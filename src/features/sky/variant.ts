import type { SkyPresetName } from "./sky-params"

/** The three directions of the prismatic sky, for the visitor's choice; the two not chosen go away with this file. */
export const SKY_VARIANTS = { A: "prisma", B: "nacar", C: "aurora" } as const satisfies Record<string, SkyPresetName>

const DEFAULT_SKY: SkyPresetName = SKY_VARIANTS.A

/**
 * What is asked for: "A", "B", "C" or "hoy", in a global a capture injects or in `?cielo=B`, kept there for the visit
 * because the address changes. Only a lab build listens.
 */
function asked(): string | undefined {
  if (process.env.NEXT_PUBLIC_SKY_LAB !== "1" || typeof window === "undefined") return undefined
  const lab = window as { __sky?: string }
  lab.__sky ??= new URLSearchParams(window.location.search).get("cielo") ?? undefined
  return lab.__sky
}

/** The sky to draw. Without NEXT_PUBLIC_SKY_LAB=1 at build time it is always the default. */
export function chosenSky(): SkyPresetName {
  const name = asked()
  if (name === "hoy") return "ember"
  return name !== undefined && Object.hasOwn(SKY_VARIANTS, name) ? SKY_VARIANTS[name as keyof typeof SKY_VARIANTS] : DEFAULT_SKY
}

/** Whether the entry portal shows the proposal that goes with these skies. Only in a lab build, until it is accepted. */
export const prismaticPortal = () => process.env.NEXT_PUBLIC_SKY_LAB === "1" && chosenSky() !== "ember"
