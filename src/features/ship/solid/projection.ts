import type { Vec3 } from "./mesh"

/**
 * How a ship is turned, in radians. `heading` 0 points right on the screen and grows clockwise, like a canvas angle;
 * `pitch` lifts the nose; `roll` drops the right wing.
 */
export interface Pose {
  heading: number
  pitch: number
  roll: number
}

/** The camera looks down at the plane the ship flies in, this far above the horizon. */
export const CAMERA_TILT = 0.98
/** Distance from the camera to the ship's centre, in ship units: near enough for the far wing to look smaller. */
export const CAMERA_DISTANCE = 5.2

/** Ship space to view space: x right, y down the screen, z toward the camera. Row by row. */
export type ViewMatrix = readonly [number, number, number, number, number, number, number, number, number]

export function viewMatrix({ heading, pitch, roll }: Pose, tilt = CAMERA_TILT): ViewMatrix {
  const [ch, sh, cp, sp, cr, sr] = [
    Math.cos(heading), Math.sin(heading), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll),
  ]
  // The ship's three axes in its flying plane: roll about its length, then pitch, then heading.
  const forward: Vec3 = [cp * ch, cp * sh, sp]
  const right: Vec3 = [-sp * -sr * ch - cr * sh, -sp * -sr * sh + cr * ch, cp * -sr]
  const up: Vec3 = [-sp * cr * ch - sr * sh, -sp * cr * sh + sr * ch, cp * cr]
  const [st, ct] = [Math.sin(tilt), Math.cos(tilt)]
  const row = (f: (axis: Vec3) => number) => [f(forward), f(right), f(up)] as const
  return [
    ...row((v) => v[0]),
    ...row((v) => v[1] * st - v[2] * ct),
    ...row((v) => v[1] * ct + v[2] * st),
  ] as unknown as ViewMatrix
}

/** A point of the ship on the screen, in ship units from its centre; `near` is its scale, larger when closer. */
export function project(m: ViewMatrix, p: Vec3, distance = CAMERA_DISTANCE): { x: number; y: number; near: number } {
  const near = distance / (distance - (m[6] * p[0] + m[7] * p[1] + m[8] * p[2]))
  return {
    x: (m[0] * p[0] + m[1] * p[1] + m[2] * p[2]) * near,
    y: (m[3] * p[0] + m[4] * p[1] + m[5] * p[2]) * near,
    near,
  }
}

/** The other way round: the point of the solid seen at (x, y), given how near it is there. Written into `out`. */
export function unproject(m: ViewMatrix, x: number, y: number, near: number, out: [number, number, number], distance = CAMERA_DISTANCE): void {
  const vx = x / near
  const vy = y / near
  const vz = distance - distance / near
  out[0] = m[0] * vx + m[3] * vy + m[6] * vz
  out[1] = m[1] * vx + m[4] * vy + m[7] * vz
  out[2] = m[2] * vx + m[5] * vy + m[8] * vz
}

/** The heading whose nose points along (dx, dy) on the screen: the tilted camera flattens the plane it flies in. */
export function headingFor(dx: number, dy: number, tilt = CAMERA_TILT): number {
  return Math.atan2(dy / Math.sin(tilt), dx)
}

/** The other way round: where a nose with this heading points on the screen. */
export function angleFor(heading: number, tilt = CAMERA_TILT): number {
  return Math.atan2(Math.sin(heading) * Math.sin(tilt), Math.cos(heading))
}
