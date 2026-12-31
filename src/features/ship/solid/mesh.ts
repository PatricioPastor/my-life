/**
 * Small closed solids, built from round cross-sections. Ship space, in units of half a ship: x forward, y to the pilot's
 * right, z up.
 */

export type Vec3 = readonly [number, number, number]

/** What a surface is made of; each one has its own light and its own characters (glyph-cells.ts). */
export const MATERIALS = ["hull", "trim", "glass", "nozzle", "port", "lamp"] as const
export type Material = (typeof MATERIALS)[number]
export const MATERIAL_ID: Record<Material, number> = { hull: 0, trim: 1, glass: 2, nozzle: 3, port: 4, lamp: 5 }

export interface Mesh {
  positions: Float32Array
  normals: Float32Array
  triangles: Uint16Array
  /** Per triangle: its material, and the solid it belongs to (two solids that meet draw a crease). */
  materials: Uint8Array
  solids: Uint8Array
  /** The farthest vertex from the ship's centre. */
  radius: number
}

/** A cross-section: where it is on the axis, the offset of its centre and its half sizes across the other two axes. */
export interface Section {
  at: number
  a?: number
  b?: number
  ra: number
  rb: number
  /** Superellipse exponent: 2 is an ellipse, 4 a rounded box. */
  n?: number
}

export type Axis = "x" | "y" | "z"

export interface MeshBuilder {
  /** A solid through its cross-sections along an axis. The other two axes, in order, are `a` and `b`. */
  loft(axis: Axis, sections: readonly Section[], material: Material, around?: number): void
  ellipsoid(center: Vec3, radii: Vec3, material: Material, around?: number, along?: number): void
  /** A ring lying flat around `center`; `tube` is its half width and half height. */
  ring(center: Vec3, radius: number, tube: readonly [number, number], material: Material, around?: number, along?: number): void
  /** Any surface round the centre, as points and the triangles between them. It may be open: the centre is its inside. */
  surface(points: readonly Vec3[], faces: readonly Vec3[], material: Material): void
  build(): Mesh
}

/** Everything added inside `add` twice, on both sides of the ship. */
export type Side = 1 | -1
export const bothSides = (add: (side: Side) => void) => {
  add(1)
  add(-1)
}

const AXES: Record<Axis, readonly [number, number, number]> = { x: [0, 1, 2], y: [1, 0, 2], z: [2, 0, 1] }

export function createMeshBuilder(): MeshBuilder {
  const positions: number[] = []
  const normals: number[] = []
  const triangles: number[] = []
  const materials: number[] = []
  const solids: number[] = []
  let solid = 0

  /** Closes a solid: faces outward whatever the winding it was written with, with one smooth normal per vertex. */
  function add(points: readonly Vec3[], faces: readonly Vec3[], material: Material) {
    const base = positions.length / 3
    let volume = 0
    for (const [i, j, k] of faces) {
      const [p, q, r] = [points[i], points[j], points[k]]
      volume +=
        p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])
    }
    const smooth = points.map(() => [0, 0, 0])
    for (const face of faces) {
      const [i, j, k] = volume < 0 ? [face[0], face[2], face[1]] : face
      const [p, q, r] = [points[i], points[j], points[k]]
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]
      const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      if (Math.hypot(n[0], n[1], n[2]) < 1e-9) continue
      for (const index of [i, j, k]) for (let c = 0; c < 3; c++) smooth[index][c] += n[c]
      triangles.push(base + i, base + j, base + k)
      materials.push(MATERIAL_ID[material])
      solids.push(solid)
    }
    for (const p of points) positions.push(p[0], p[1], p[2])
    for (const n of smooth) {
      const length = Math.hypot(n[0], n[1], n[2]) || 1
      normals.push(n[0] / length, n[1] / length, n[2] / length)
    }
    solid++
  }

  function loft(axis: Axis, sections: readonly Section[], material: Material, around = 12) {
    const [along, first, second] = AXES[axis]
    const points: Vec3[] = []
    const faces: Vec3[] = []
    const place = (at: number, a: number, b: number): Vec3 => {
      const p: [number, number, number] = [0, 0, 0]
      p[along] = at
      p[first] = a
      p[second] = b
      return p
    }
    for (const { at, a = 0, b = 0, ra, rb, n = 2 } of sections) {
      for (let k = 0; k < around; k++) {
        const angle = (k / around) * Math.PI * 2
        const [c, s] = [Math.cos(angle), Math.sin(angle)]
        const reach = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n)
        points.push(place(at, a + ra * c * reach, b + rb * s * reach))
      }
    }
    const last = sections.length - 1
    for (let i = 0; i < last; i++) {
      for (let k = 0; k < around; k++) {
        const [p, q] = [i * around + k, i * around + ((k + 1) % around)]
        faces.push([p, q, q + around], [p, q + around, p + around])
      }
    }
    // The ends are closed with a point in their middle.
    for (const end of [0, last]) {
      const { at, a = 0, b = 0 } = sections[end]
      const middle = points.push(place(at, a, b)) - 1
      for (let k = 0; k < around; k++) {
        const [p, q] = [end * around + k, end * around + ((k + 1) % around)]
        faces.push(end === 0 ? [middle, q, p] : [middle, p, q])
      }
    }
    add(points, faces, material)
  }

  function ellipsoid(center: Vec3, radii: Vec3, material: Material, around = 12, along = 7) {
    const sections: Section[] = []
    for (let i = 0; i <= along; i++) {
      // The poles are nearly points: the end caps close them.
      const angle = Math.PI * (0.04 + 0.92 * (i / along))
      const r = Math.sin(angle)
      sections.push({ at: center[0] - radii[0] * Math.cos(angle), a: center[1], b: center[2], ra: radii[1] * r, rb: radii[2] * r })
    }
    loft("x", sections, material, around)
  }

  function ring(
    center: Vec3, radius: number, tube: readonly [number, number], material: Material, around = 24, along = 8,
  ) {
    const points: Vec3[] = []
    const faces: Vec3[] = []
    for (let i = 0; i < around; i++) {
      const turn = (i / around) * Math.PI * 2
      for (let k = 0; k < along; k++) {
        const angle = (k / along) * Math.PI * 2
        const reach = radius + tube[0] * Math.cos(angle)
        points.push([
          center[0] + reach * Math.cos(turn), center[1] + reach * Math.sin(turn), center[2] + tube[1] * Math.sin(angle),
        ])
        const [next, up] = [((i + 1) % around) * along, (k + 1) % along]
        faces.push([i * along + k, next + k, next + up], [i * along + k, next + up, i * along + up])
      }
    }
    add(points, faces, material)
  }

  function build(): Mesh {
    let radius = 0
    for (let i = 0; i < positions.length; i += 3) {
      radius = Math.max(radius, Math.hypot(positions[i], positions[i + 1], positions[i + 2]))
    }
    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      triangles: new Uint16Array(triangles),
      materials: new Uint8Array(materials),
      solids: new Uint8Array(solids),
      radius,
    }
  }

  return { loft, ellipsoid, ring, surface: add, build }
}
