import { prismaticPortal } from "@/features/sky/variant"
import { PORTAL } from "@/shared/lib/palette"

/** The portal's palette now lives in shared/lib so the portals and the sky read the same constants. */
export { PORTAL }

/** The proposal that goes with a prismatic sky: its pearl, light blue, green and pink, darker toward the end for depth. */
export const PRISM_PORTAL = {
  rings: ["#F1F5FC", "#A9DBFF", "#8FDDBE", "#F09BC2"],
  deep: "#07070B",
} as const

/** What a tunnel is painted with when it is not given a palette. */
export const defaultPortal = () => (prismaticPortal() ? PRISM_PORTAL : PORTAL)
