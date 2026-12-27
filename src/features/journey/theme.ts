import type { CSSProperties } from "react"
import { rgba } from "@/shared/lib/color"
import { PALETTE } from "@/shared/lib/palette"
import type { SkyParams } from "@/features/sky"

/** CSS custom properties behind the `ink`, `signal` and `void` Tailwind colors, from the sky preset. */
export function themeVars(p: SkyParams): CSSProperties {
  return {
    "--void": p.voidColor,
    "--ink": p.starColor,
    "--ink-muted": rgba(p.starColor, 0.68),
    "--ink-faint": rgba(p.starColor, 0.24),
    "--ink-dim": rgba(p.starColor, 0.28),
    // School Bus Yellow is for UI details only, so it never follows the sky's gold.
    "--signal": PALETTE.signal,
    "--scrim": rgba(p.voidColor, 0.86),
    // White gas is as light as the ink: a name over it stands on a soft patch of void. The other skies need none.
    "--name-ground": p.film ? rgba(p.voidColor, 0.72) : "transparent",
    // A star's name and its place's title take the color the sky draws it in, by its tint.
    ...Object.fromEntries(p.starTints.map((hex, i) => [`--star-${i}`, hex])),
  } as CSSProperties
}
