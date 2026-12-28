import { describe, expect, it } from "vitest"
import { edgePush } from "./edge-scroll"

const SIZE = { width: 1440, height: 900 }
const speed = (x: number, y: number, size = SIZE) => {
  const push = edgePush({ x, y }, size)
  return push && Math.hypot(push.x, push.y)
}

describe("the push of the screen's edge", () => {
  it("is nothing inside, and starts 7% from each side, at most 96 px", () => {
    expect(edgePush({ x: 720, y: 450 }, SIZE)).toBeNull()
    expect(edgePush({ x: 97, y: 450 }, SIZE)).toBeNull()
    expect(edgePush({ x: 95, y: 450 }, SIZE)).not.toBeNull()
    expect(edgePush({ x: 720, y: 64 }, SIZE)).toBeNull()
    expect(edgePush({ x: 720, y: 62 }, SIZE)).not.toBeNull()
    expect(edgePush({ x: 100, y: 540 }, { width: 1920, height: 1080 })).toBeNull()
  })

  it("shows what is past that side: the picture goes the other way", () => {
    expect(edgePush({ x: 1438, y: 450 }, SIZE)).toMatchObject({ y: 0 })
    expect(edgePush({ x: 1438, y: 450 }, SIZE)!.x).toBeLessThan(0)
    expect(edgePush({ x: 2, y: 450 }, SIZE)!.x).toBeGreaterThan(0)
    expect(edgePush({ x: 720, y: 2 }, SIZE)!.y).toBeGreaterThan(0)
    expect(edgePush({ x: 720, y: 898 }, SIZE)!.y).toBeLessThan(0)
  })

  it("is slow where the strip begins and faster toward the edge, up to a comfortable speed on any screen", () => {
    let last = 0
    for (let x = 95; x >= 0; x -= 5) {
      expect(speed(x, 450)!).toBeGreaterThan(last)
      last = speed(x, 450)!
    }
    expect(speed(94, 450)!).toBeLessThan(110)
    for (const size of [{ width: 800, height: 600 }, SIZE, { width: 1920, height: 1080 }, { width: 3840, height: 2160 }]) {
      expect(speed(0, size.height / 2, size)!).toBeGreaterThanOrEqual(300)
      expect(speed(0, size.height / 2, size)!).toBeLessThanOrEqual(620)
    }
  })

  it("goes diagonally in every corner, and no faster than straight", () => {
    for (const [x, y] of [[1, 1], [1439, 1], [1, 899], [1439, 899]] as const) {
      const push = edgePush({ x, y }, SIZE)!
      expect(Math.sign(push.x)).toBe(x < 720 ? 1 : -1)
      expect(Math.sign(push.y)).toBe(y < 450 ? 1 : -1)
      expect(Math.abs(push.x)).toBeCloseTo(Math.abs(push.y), -1)
      expect(speed(x, y)!).toBeLessThanOrEqual(speed(0, 450)! + 1e-6)
    }
  })

  it("is nothing out of the screen", () => {
    expect(edgePush({ x: -5, y: 450 }, SIZE)).toBeNull()
    expect(edgePush({ x: 720, y: 905 }, SIZE)).toBeNull()
  })
})
