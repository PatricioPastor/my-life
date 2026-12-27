import { PALETTE, PRISM } from "@/shared/lib/palette"

/** What a tunnel is painted with when it is given nothing else: the sky's prism, darker toward the last ring for depth. */
export const PORTAL_PALETTE = {
  rings: [PRISM.pearl, PRISM.sky, "#8FDDBE", "#F09BC2"],
  /** The background it fades into, which is the sky's: crossing never changes the dark. */
  deep: PALETTE.void,
} as const
