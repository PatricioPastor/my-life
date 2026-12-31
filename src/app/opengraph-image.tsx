import { ImageResponse } from "next/og"
import { NEBULA, PALETTE } from "@/shared/lib/palette"

export const alt = "patriciopastor"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const STAR = "M50 0 L56 44 L100 50 L56 56 L50 100 L44 56 L0 50 L44 44 Z"

// Four-point star: two thin diamonds crossed, with the colors of the sky at its edges.
function Star({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="-6 -6 112 112">
      <path d={STAR} fill={NEBULA.ice} transform="translate(-4 -2)" />
      <path d={STAR} fill={NEBULA.orchid} transform="translate(0 4)" />
      <path d={STAR} fill={NEBULA.hot} transform="translate(4 -1)" />
      <path d={STAR} fill={PALETTE.ink} />
    </svg>
  )
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 40,
          background: PALETTE.void,
          color: PALETTE.ink,
        }}
      >
        <Star px={160} />
        <div style={{ fontSize: 84, letterSpacing: 6 }}>patriciopastor</div>
      </div>
    ),
    { ...size },
  )
}
