import { bothSides, createMeshBuilder, type Mesh, type MeshBuilder, type Section, type Vec3 } from "../solid/mesh"
import type { ShipId } from "./catalog"

/** A ship's shape and where its engines push from, in ship units (x forward, y right, z up). */
export interface ShipModel {
  mesh: Mesh
  /** The mouth of each engine: exhaust starts here. */
  engines: readonly Vec3[]
  /** The tip of the nose: shots leave from here. */
  nose: Vec3
}

/** Cross-sections of a body with a blunt nose and tail: `nose` and `tail` are how much of the length each one takes. */
function body(
  from: number, to: number, ra: number, rb: number, { nose = 0.35, tail = 0.2, blunt = 0.45, n = 2, b = 0 } = {},
): Section[] {
  const length = to - from
  const profile = (u: number) => {
    const back = Math.min(u / tail, 1)
    const front = Math.min((1 - u) / nose, 1)
    return (blunt + (1 - blunt) * Math.sqrt(1 - (1 - back) ** 2)) * Math.sqrt(1 - (1 - front) ** 2)
  }
  return [0, tail * 0.4, tail, 0.5, 1 - nose, 1 - nose * 0.6, 1 - nose * 0.3, 1 - nose * 0.1, 0.995].map((u) => {
    const r = profile(u)
    return { at: from + length * u, ra: ra * r, rb: rb * r, n, b }
  })
}

/** The shuttle: a stout fuselage with a blunt nose, wide wings, a tail and two engines. */
function ballena(m: MeshBuilder): readonly Vec3[] {
  m.loft("x", body(-0.86, 1, 0.42, 0.44, { nose: 0.3, tail: 0.15, blunt: 0.86, n: 2.3 }), "hull", 16)
  bothSides((s) => {
    m.loft("y", [
      { at: s * 0.3, a: -0.26, b: -0.24, ra: 0.5, rb: 0.1, n: 2.8 },
      { at: s * 0.78, a: -0.44, b: -0.24, ra: 0.36, rb: 0.09, n: 2.8 },
    ], "hull", 10)
    m.loft("y", [
      { at: s * 0.78, a: -0.44, b: -0.24, ra: 0.37, rb: 0.1, n: 2.8 },
      { at: s * 1.04, a: -0.52, b: -0.22, ra: 0.27, rb: 0.08, n: 2.8 },
    ], "trim", 10)
    m.ellipsoid([-0.5, s * 1.02, -0.18], [0.14, 0.09, 0.1], "lamp", 6, 4)
    m.loft("x", [
      { at: -1.04, a: s * 0.22, ra: 0.18, rb: 0.18 }, { at: -0.7, a: s * 0.22, ra: 0.19, rb: 0.19 },
    ], "nozzle", 10)
  })
  m.loft("z", [
    { at: 0.36, a: -0.58, ra: 0.26, rb: 0.1 }, { at: 0.72, a: -0.76, ra: 0.18, rb: 0.08 },
  ], "trim", 8)
  m.ellipsoid([0.62, 0, 0.27], [0.23, 0.32, 0.19], "glass", 10, 5)
  m.ellipsoid([0.14, 0, 0.42], [0.12, 0.16, 0.06], "port", 8, 4)
  m.ellipsoid([-0.18, 0, 0.42], [0.12, 0.16, 0.06], "port", 8, 4)
  return [[-1.06, -0.22, 0], [-1.06, 0.22, 0]]
}

/** The scout: a round egg that is mostly window, two short fins and one large engine. */
function grillo(m: MeshBuilder): readonly Vec3[] {
  m.loft("x", body(-0.66, 0.84, 0.56, 0.5, { nose: 0.6, tail: 0.4, blunt: 0.5 }), "hull", 16)
  m.ellipsoid([0.36, 0, 0.22], [0.38, 0.38, 0.33], "glass", 12, 6)
  m.loft("x", [{ at: -0.98, ra: 0.33, rb: 0.33 }, { at: -0.55, ra: 0.22, rb: 0.22 }], "nozzle", 12)
  // Their roots are deep inside the egg, so they grow out of it from every side.
  bothSides((s) => {
    m.loft("y", [
      { at: s * 0.2, a: -0.2, b: 0, ra: 0.42, rb: 0.17 },
      { at: s * 0.58, a: -0.32, b: 0.03, ra: 0.34, rb: 0.14 },
      { at: s * 0.94, a: -0.48, b: 0.08, ra: 0.23, rb: 0.1 },
    ], "trim", 10)
    m.ellipsoid([-0.48, s * 0.93, 0.1], [0.14, 0.09, 0.1], "lamp", 6, 4)
  })
  return [[-1.02, 0, 0]]
}

/** The freighter: a long cabin carried between two engine pods by one broad, thick wing. */
function mula(m: MeshBuilder): readonly Vec3[] {
  const out = 0.66
  bothSides((s) => {
    const pod = body(-0.84, 0.44, 0.25, 0.26, { nose: 0.3, tail: 0.15, blunt: 0.85 })
    m.loft("x", pod.map((section) => ({ ...section, a: s * out })), "hull", 10)
    m.loft("x", [
      { at: -1, a: s * out, ra: 0.23, rb: 0.23 }, { at: -0.78, a: s * out, ra: 0.18, rb: 0.18 },
    ], "nozzle", 8)
    m.ellipsoid([0.18, s * (out + 0.06), 0.24], [0.12, 0.09, 0.08], "lamp", 6, 4)
  })
  m.loft("y", [
    { at: -0.62, a: -0.2, b: 0.04, ra: 0.38, rb: 0.16, n: 3 }, { at: 0.62, a: -0.2, b: 0.04, ra: 0.38, rb: 0.16, n: 3 },
  ], "trim", 10)
  m.loft("x", body(-0.66, 0.96, 0.3, 0.32, { nose: 0.3, tail: 0.15, blunt: 0.85, n: 3, b: 0.06 }), "hull", 12)
  m.ellipsoid([0.56, 0, 0.27], [0.24, 0.26, 0.16], "glass", 10, 5)
  return [[-1.02, -out, 0], [-1.02, out, 0]]
}

/** The ring: a wide hoop with a bubble at its centre, held by one spine. */
function aro(m: MeshBuilder): readonly Vec3[] {
  m.ring([0, 0, 0], 0.8, [0.18, 0.16], "hull", 22, 7)
  m.loft("x", [{ at: -0.75, ra: 0.15, rb: 0.1 }, { at: 0.75, ra: 0.15, rb: 0.1 }], "trim", 8)
  m.ellipsoid([0, 0, 0.02], [0.38, 0.36, 0.26], "hull", 12, 6)
  m.ellipsoid([0.06, 0, 0.2], [0.28, 0.27, 0.22], "glass", 10, 6)
  bothSides((s) => {
    m.loft("x", [
      { at: -1.04, a: s * 0.34, ra: 0.15, rb: 0.15 }, { at: -0.6, a: s * 0.34, ra: 0.17, rb: 0.17 },
    ], "nozzle", 8)
    m.ellipsoid([0, s * 0.84, 0.13], [0.14, 0.1, 0.09], "lamp", 6, 4)
  })
  return [[-1.06, -0.34, 0], [-1.06, 0.34, 0]]
}

const NOSES: Record<ShipId, Vec3> = { ballena: [1, 0, 0], grillo: [0.86, 0, 0], mula: [0.98, 0, 0.06], aro: [1, 0, 0] }
const BUILD: Record<ShipId, (m: MeshBuilder) => readonly Vec3[]> = { ballena, grillo, mula, aro }
const built = new Map<ShipId, ShipModel>()

/** Built the first time it is asked for, then shared. */
export function shipModel(id: ShipId): ShipModel {
  const known = built.get(id)
  if (known) return known
  const builder = createMeshBuilder()
  const engines = BUILD[id](builder)
  const model = { mesh: builder.build(), engines, nose: NOSES[id] }
  built.set(id, model)
  return model
}
