import { ImageResponse } from "next/og"
import { PALETTE, PRISM } from "@/shared/lib/palette"

export const size = { width: 64, height: 64 }
export const contentType = "image/png"

const STAR = "M50 8 L58 42 L92 50 L58 58 L50 92 L42 58 L8 50 L42 42 Z"

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: PALETTE.void }}>
        {/* White light, split at its edges. */}
        <svg width="64" height="64" viewBox="0 0 100 100">
          <path d={STAR} fill={PRISM.sky} transform="translate(-6 -3)" />
          <path d={STAR} fill={PRISM.rose} transform="translate(6 3)" />
          <path d={STAR} fill={PALETTE.ink} />
        </svg>
      </div>
    ),
    { ...size },
  )
}
