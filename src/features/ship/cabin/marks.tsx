import { NEBULA } from "@/shared/lib/palette"
import type { AuraId } from "../looks/auras"
import { PAINTS, type PaintId } from "../looks/paints"

/** A paint as the ship wears it: the hull from shadow to light, its wings, its glass, and the trail that goes out behind. */
export function PaintMark({ id }: { id: PaintId }) {
  const { shadow, body, hull, accent, glass, trail } = PAINTS[id]
  const squares = [[40, 5, trail[1]], [48, 4, trail[2]], [55, 3, trail[3]]] as const
  return (
    <svg width="58" height="12" viewBox="0 0 58 12" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h5v12H0z" fill={shadow} />
      <path d="M5 0h8v12H5z" fill={body} />
      <path d="M13 0h6v12h-6z" fill={hull} />
      <path d="M21 2h8v8h-8z" fill={accent} />
      <path d="M31 4h5v5h-5z" fill={glass} />
      {squares.map(([x, size, color]) => (
        <rect key={x} x={x} y={6 - Math.ceil(size / 2)} width={size} height={size} fill={color} />
      ))}
    </svg>
  )
}

/** Dots at a distance from the middle of a mark of 24 px. */
const round = (radius: number, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2
    return [12 + Math.cos(angle) * radius, 12 + Math.sin(angle) * radius] as const
  })
const arc = (radius: number, from: number, to: number) => {
  const at = (a: number) => `${(12 + Math.cos(a) * radius).toFixed(2)} ${(12 + Math.sin(a) * radius).toFixed(2)}`
  return `M${at(from)}A${radius} ${radius} 0 0 1 ${at(to)}`
}

/** What goes round the ship, and the ship as a dot in it. */
export function AuraMark({ id }: { id: AuraId }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" stroke="none" />
      {id === "halo" && round(8.6, 12).map(([x, y]) => <rect key={`${x} ${y}`} x={x - 0.9} y={y - 0.9} width="1.8" height="1.8" fill="currentColor" stroke="none" />)}
      {id === "orbita" && <ellipse cx="12" cy="12" rx="11" ry="4.2" transform="rotate(-20 12 12)" />}
      {id === "prisma" && (
        <>
          <path d={arc(7, -2.7, -0.7)} stroke={NEBULA.cyan} />
          <path d={arc(9, -0.5, 1.5)} stroke={NEBULA.ice} />
          <path d={arc(10.8, 1.7, 3.7)} stroke={NEBULA.hot} />
        </>
      )}
    </svg>
  )
}
