import type { ReactNode } from "react"
import { NEBULA } from "@/shared/lib/palette"
import type { AuraId } from "../looks/auras"
import { PAINTS, type PaintId } from "../looks/paints"
import { flameOf, TRAILS, type TrailId } from "../looks/trails"

/** A paint as the ship wears it: the hull from shadow to light, its wings and its glass. */
export function PaintMark({ id }: { id: PaintId }) {
  const { shadow, body, hull, accent, glass } = PAINTS[id]
  return (
    <svg width="36" height="14" viewBox="0 0 36 14" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h5v14H0z" fill={shadow} />
      <path d="M5 0h8v14H5z" fill={body} />
      <path d="M13 0h5v14h-5z" fill={hull} />
      <path d="M20 1h8v12h-8z" fill={accent} />
      <path d="M30 3h6v8h-6z" fill={glass} />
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

/** What goes round the ship, which is the square in it. */
const AURA_MARKS: Record<AuraId, ReactNode> = {
  ninguna: null,
  halo: <path d={round(8.6, 12).map(([x, y]) => `M${(x - 0.9).toFixed(2)} ${(y - 0.9).toFixed(2)}h1.8v1.8h-1.8z`).join("")} fill="currentColor" stroke="none" />,
  orbita: <ellipse cx="12" cy="12" rx="11" ry="4.2" transform="rotate(-20 12 12)" />,
  prisma: (
    <>
      <path d={arc(7, -2.7, -0.7)} stroke={NEBULA.cyan} />
      <path d={arc(9, -0.5, 1.5)} stroke={NEBULA.ice} />
      <path d={arc(10.8, 1.7, 3.7)} stroke={NEBULA.hot} />
    </>
  ),
  corona: <path d="M12 1l2 5 4.5-3L17 8l6 1-5 3 5 4-6 .5 1 5-4.5-3L12 23l-1.5-4.5-5 3 1-5L.5 16l5-4-5-3 6-1-1.5-5L10 6z" />,
  rayos: <path d="M2 14l3-5-1-4 5 1 2-4 3 3 4-1M22 10l-3 4 2 4-5 1-1 4-4-3-4 1" />,
  lunas: (
    <>
      <circle cx="20" cy="6" r="3.4" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="18" r="2.2" fill="currentColor" stroke="none" />
      <path d="M6 5.5a9 9 0 0 1 8-3M18 18.5a9 9 0 0 1-9 2" strokeDasharray="1 2.5" />
    </>
  ),
  eco: <path d="M1 8.5h5M1 11.5h5M1 14.5h5M18 8.5h5M18 11.5h5M18 14.5h5" />,
}
export function AuraMark({ id }: { id: AuraId }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" stroke="none" />
      {AURA_MARKS[id]}
    </svg>
  )
}

type Square = readonly [x: number, y: number, size: number, color: string]
/** Those of one colour are one shape. */
function squares(list: readonly Square[]) {
  const shapes = new Map<string, string>()
  for (const [x, y, size, color] of list) shapes.set(color, `${shapes.get(color) ?? ""}M${x} ${y}h${size}v${size}h${-size}z`)
  return [...shapes].map(([color, d]) => <path key={color} d={d} fill={color} />)
}
/** A shape made of small squares, drawn as it would be typed: each character is one of its colours, by number. */
const drawn = (rows: readonly string[], colors: readonly string[], left: number, top: number, size = 2): Square[] =>
  rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === " " ? [] : [[left + x * size, top + y * size, size, colors[Number(c)]] as const])))
const FLAKE = ["1 1 1", " 101 ", "10001", " 101 ", "1 1 1"]
const BUBBLE = [" 01 ", "0  1", "1  2", " 12 "]
const STAR = ["  1  ", "  0  ", "10001", "  0  ", "  1  "]

/** What goes out behind the ship, which flies to the right: in its own form and its own colours. */
function trailMark(id: TrailId, paint: PaintId): ReactNode {
  const [hot, warm, cool, cold] = flameOf(paint, id)
  const { tints } = TRAILS[id]
  switch (id) {
    case "juego":
      return squares([[37, 5, 6, hot], [29, 5, 6, warm], [21, 6, 5, cool], [14, 7, 4, cool], [8, 7, 3, cold], [3, 8, 2, cold]])
    case "fuego":
      return (
        <>
          <path d="M43 3v10H30l-6 2 2-3-9 1 4-3-13 .5 9-3L7 5l12-.5L15 2l12 1z" fill={cold} />
          <path d="M43 4v8H31l-5 1 2-3-8-.5 5-1.5-6-2h8l-2-2z" fill={cool} />
          <path d="M43 6v4h-9l-4-2 4-2z" fill={warm} />
        </>
      )
    case "hielo":
      return squares([...drawn(FLAKE, tints, 32, 3), ...drawn(FLAKE, tints.slice(1), 17, 1), [10, 11, 3, tints[2]], [4, 6, 2, tints[3]], [26, 13, 2, tints[2]]])
    case "iris":
      return [...tints].reverse().map((color, i) => <rect key={color} x={Math.abs(i - 2) * 5 + 2} y={1 + i * 3} width={42 - Math.abs(i - 2) * 5} height="2" fill={color} />)
    case "burbujas":
      return squares([...drawn(BUBBLE, tints, 34, 6), ...drawn(BUBBLE, tints, 21, 1), ...drawn(BUBBLE, tints.slice(1), 9, 7), [3, 4, 2, tints[3]], [30, 13, 2, tints[1]]])
    case "estrellas":
      return squares([...drawn(STAR, tints, 33, 1), ...drawn(STAR, tints.slice(1), 16, 5), [28, 12, 2, tints[1]], [9, 3, 2, tints[2]], [4, 11, 2, tints[3]]])
    case "pixeles":
      return squares([[36, 1, 7, tints[0]], [36, 9, 6, tints[0]], [28, 5, 7, tints[1]], [20, 1, 6, tints[2]], [20, 9, 6, tints[2]], [12, 6, 5, tints[3]], [6, 2, 4, tints[4]], [2, 11, 3, tints[4]]])
    case "trenza":
      return (
        <g fill="none" strokeWidth="2">
          <path d="M43 8C38 15 33 15 28.5 8S19 1 14.5 8 6 15 2 9" stroke={tints[3]} />
          <path d="M43 8C38 1 33 1 28.5 8S19 15 14.5 8 6 1 2 7" stroke={tints[0]} />
        </g>
      )
  }
}
export function TrailMark({ id, paint }: { id: TrailId; paint: PaintId }) {
  return (
    <svg width="44" height="16" viewBox="0 0 44 16" aria-hidden="true">
      {trailMark(id, paint)}
    </svg>
  )
}
