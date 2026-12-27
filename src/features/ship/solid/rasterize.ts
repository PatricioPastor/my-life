import type { Mesh } from "./mesh"
import { CAMERA_DISTANCE, viewMatrix, type Pose } from "./projection"

/** Samples per character cell: enough to tell which way an edge crosses it. */
export const SAMPLES_X = 4
export const SAMPLES_Y = 5

/** Where the light comes from, seen from the camera: up, left and in front. Fixed in the sky, so turning changes it. */
const LIGHT = normalize(-0.5, -0.62, 0.6)
/** What reaches a surface that faces away from the light. */
const AMBIENT = 0.15
/** How far the light reaches past the edge of the shadow. */
const WRAP = 0.28
const EMPTY = 255

function normalize(x: number, y: number, z: number) {
  const length = Math.hypot(x, y, z)
  return [x / length, y / length, z / length] as const
}

/**
 * One picture of the ship in samples: how near, how lit, of what and of which solid. Reused from pose to pose; where
 * `near` is 0 there is nothing, whatever the others still say.
 */
export interface Raster {
  readonly cols: number
  readonly rows: number
  readonly width: number
  readonly height: number
  /** Scale of the nearest surface; 0 where there is none. */
  readonly near: Float32Array
  readonly light: Float32Array
  readonly material: Uint8Array
  readonly solid: Uint8Array
  /** The samples the ship may cover, as left, top, right and bottom (the last two outside it). Beyond them all is empty. */
  readonly area: Int32Array
}

export function createRaster(cols: number, rows: number): Raster {
  const [width, height] = [cols * SAMPLES_X, rows * SAMPLES_Y]
  const size = width * height
  return {
    cols, rows, width, height,
    near: new Float32Array(size), light: new Float32Array(size),
    material: new Uint8Array(size).fill(EMPTY), solid: new Uint8Array(size).fill(EMPTY), area: new Int32Array(4),
  }
}

export interface Rasterizer {
  /** Draws the mesh into the raster. `unitX` and `unitY` are samples per ship unit. */
  draw(raster: Raster, pose: Pose, unitX: number, unitY: number): void
}

export function createRasterizer(mesh: Mesh): Rasterizer {
  const count = mesh.positions.length / 3
  const [sx, sy, sn, sl] = [
    new Float32Array(count), new Float32Array(count), new Float32Array(count), new Float32Array(count),
  ]

  // Written plainly, without destructuring: these loops run for every vertex and every sample of every pose.
  function transform(raster: Raster, pose: Pose, unitX: number, unitY: number) {
    const m = viewMatrix(pose)
    const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8]
    // The light, turned into the ship's own space once instead of turning every normal.
    const lx = m0 * LIGHT[0] + m3 * LIGHT[1] + m6 * LIGHT[2]
    const ly = m1 * LIGHT[0] + m4 * LIGHT[1] + m7 * LIGHT[2]
    const lz = m2 * LIGHT[0] + m5 * LIGHT[1] + m8 * LIGHT[2]
    const p = mesh.positions
    const n = mesh.normals
    const cx = raster.width / 2
    const cy = raster.height / 2
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const x = p[j], y = p[j + 1], z = p[j + 2]
      const near = CAMERA_DISTANCE / (CAMERA_DISTANCE - (m6 * x + m7 * y + m8 * z))
      const px = cx + (m0 * x + m1 * y + m2 * z) * near * unitX
      const py = cy + (m3 * x + m4 * y + m5 * z) * near * unitY
      sx[i] = px
      sy[i] = py
      sn[i] = near
      if (px < left) left = px
      if (px > right) right = px
      if (py < top) top = py
      if (py > bottom) bottom = py
      // Light wraps a little past the edge of the shadow, which is what makes a volume look round.
      const wrapped = (n[j] * lx + n[j + 1] * ly + n[j + 2] * lz + WRAP) / (1 + WRAP)
      sl[i] = AMBIENT + (1 - AMBIENT) * (wrapped > 0 ? wrapped : 0)
    }
    raster.area[0] = Math.max(Math.floor(left), 0)
    raster.area[1] = Math.max(Math.floor(top), 0)
    raster.area[2] = Math.min(Math.ceil(right) + 1, raster.width)
    raster.area[3] = Math.min(Math.ceil(bottom) + 1, raster.height)
  }

  function draw(raster: Raster, pose: Pose, unitX: number, unitY: number) {
    const width = raster.width, height = raster.height
    const near = raster.near, light = raster.light, material = raster.material, solid = raster.solid
    const triangles = mesh.triangles, materials = mesh.materials, solids = mesh.solids
    near.fill(0)
    transform(raster, pose, unitX, unitY)
    for (let t = 0, i = 0; t < materials.length; t++, i += 3) {
      const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2]
      const ax = sx[a], ay = sy[a], bx = sx[b], by = sy[b], cx = sx[c], cy = sy[c]
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      // Facing away from the camera.
      if (area <= 0) continue
      const x0 = Math.max(Math.ceil(Math.min(ax, bx, cx) - 0.5), 0)
      const x1 = Math.min(Math.floor(Math.max(ax, bx, cx) - 0.5), width - 1)
      const y0 = Math.max(Math.ceil(Math.min(ay, by, cy) - 0.5), 0)
      const y1 = Math.min(Math.floor(Math.max(ay, by, cy) - 0.5), height - 1)
      if (x0 > x1 || y0 > y1) continue
      const ub = (cy - ay) / area, uc = (ay - by) / area
      const vb = (ax - cx) / area, vc = (bx - ax) / area
      const na = sn[a], nb = sn[b] - na, nc = sn[c] - na
      const la = sl[a], lb = sl[b] - la, lc = sl[c] - la
      const kind = materials[t], part = solids[t]
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5 - ay
        let wb = (x0 + 0.5 - ax) * ub + py * vb
        let wc = (x0 + 0.5 - ax) * uc + py * vc
        for (let at = y * width + x0, end = y * width + x1; at <= end; at++, wb += ub, wc += uc) {
          if (wb < -1e-4 || wc < -1e-4 || wb + wc > 1.0001) continue
          // A perspective scale is linear across the screen, so it is the depth to compare.
          const depth = na + wb * nb + wc * nc
          if (depth <= near[at]) continue
          near[at] = depth
          light[at] = la + wb * lb + wc * lc
          material[at] = kind
          solid[at] = part
        }
      }
    }
  }

  return { draw }
}
