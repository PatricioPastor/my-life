import { describe, expect, it } from "vitest"
import { rockShape, SHAPES } from "./shapes"

describe.each(Array.from({ length: SHAPES }, (_, i) => i))("rock %i", (i) => {
  it("is a small closed solid that fits its size, irregular but not spiky", () => {
    const { mesh, veins } = rockShape(i, "whole")
    expect(mesh.radius).toBeGreaterThan(0.9)
    expect(mesh.radius).toBeLessThanOrEqual(1.001)
    expect(mesh.triangles.length / 3).toBeLessThan(700)
    expect([...mesh.positions, ...mesh.normals].every(Number.isFinite)).toBe(true)
    const reach = Array.from({ length: mesh.positions.length / 3 }, (_, v) => Math.hypot(...mesh.positions.slice(v * 3, v * 3 + 3)))
    expect(Math.min(...reach)).toBeGreaterThan(0.45)
    expect(Math.min(...reach)).toBeLessThan(0.85)
    expect(veins.length).toBeGreaterThanOrEqual(2)
    // Built once.
    expect(rockShape(i, "whole").mesh).toBe(mesh)
  })

  it("comes in two halves that together are the whole rock", () => {
    const [whole, a, b] = (["whole", "left", "right"] as const).map((part) => rockShape(i, part))
    expect(a.cut).not.toBeNull()
    expect(b.cut).not.toBeNull()
    expect(whole.cut).toBeNull()
    for (const half of [a, b]) {
      expect(half.mesh.radius).toBeLessThan(1.02)
      // Its own centre is where the half was in the whole, on its side of the cut.
      expect(Math.hypot(...half.home)).toBeGreaterThan(0.2)
    }
    const across = a.home.reduce((sum, v, c) => sum + v * b.home[c], 0)
    expect(across).toBeLessThan(0)
    const volume = ({ mesh: { positions: p, triangles: t } }: typeof whole) => {
      let v = 0
      for (let k = 0; k < t.length; k += 3) {
        const [i, j, l] = [t[k] * 3, t[k + 1] * 3, t[k + 2] * 3]
        v += p[i] * (p[j + 1] * p[l + 2] - p[j + 2] * p[l + 1]) + p[i + 1] * (p[j + 2] * p[l] - p[j] * p[l + 2]) + p[i + 2] * (p[j] * p[l + 1] - p[j + 1] * p[l])
      }
      return v / 6
    }
    expect(volume(a)).toBeGreaterThan(0)
    expect((volume(a) + volume(b)) / volume(whole)).toBeCloseTo(1, 1)
  })
})
