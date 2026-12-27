import type { CSSProperties } from "react"

/** Its rings, from the middle out: how far from it, and how many characters go round. */
const RINGS = [
  { radius: 7, count: 6, glyph: ":" },
  { radius: 14, count: 12, glyph: "=" },
  { radius: 21, count: 20, glyph: "-" },
] as const

/** The way out as the ship sees it: three rings of characters beside the way back. Flying into it is pressing that. */
export function GlyphPortal() {
  return (
    <span data-ship-portal aria-hidden="true" className="ship-portal">
      {RINGS.map(({ radius, count, glyph }, i) => (
        <span key={radius} className="ship-portal-ring" style={{ "--ring": i } as CSSProperties}>
          {Array.from({ length: count }, (_, k) => (
            <i key={k} style={{ transform: `translate(-50%, -50%) rotate(${(k * 360) / count}deg) translateY(${-radius}px)` }}>
              {glyph}
            </i>
          ))}
        </span>
      ))}
    </span>
  )
}
