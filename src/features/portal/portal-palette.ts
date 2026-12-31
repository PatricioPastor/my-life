import { NEBULA, PALETTE } from "@/shared/lib/palette"

/** What a tunnel is painted with when it is given nothing else: the sky's own colors, darker toward the last ring for depth. */
export const PORTAL_PALETTE = {
  rings: [NEBULA.pearl, NEBULA.ice, "#EE6CC6", "#8F62D6"],
  /** The background it fades into, which is the sky's: crossing never changes the dark. */
  deep: PALETTE.void,
} as const
