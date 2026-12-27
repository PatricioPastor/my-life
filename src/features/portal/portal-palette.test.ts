import { describe, expect, it } from "vitest"
import { hexToRgb } from "@/shared/lib/color"
import { PALETTE, PRISM } from "@/shared/lib/palette"
import { PORTAL_PALETTE } from "./portal-palette"

const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe("PORTAL_PALETTE", () => {
  it("opens onto the sky's own void", () => {
    expect(PORTAL_PALETTE.deep).toBe(PALETTE.void)
  })

  it("rings in the prism's four colors, darker toward the last for depth", () => {
    expect(PORTAL_PALETTE.rings).toHaveLength(4)
    expect(PORTAL_PALETTE.rings.slice(0, 2)).toEqual([PRISM.pearl, PRISM.sky])
    const light = PORTAL_PALETTE.rings.map(lum)
    expect([...light].sort((a, b) => b - a)).toEqual(light)
    expect(PORTAL_PALETTE.rings).not.toContain(PALETTE.signal)
  })
})
