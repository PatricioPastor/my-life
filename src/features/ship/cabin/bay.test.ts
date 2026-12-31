import { describe, expect, it } from "vitest"
import { bayIn } from "./bay"

describe("the ship's bay", () => {
  it.each([[560, 380], [360, 210], [342, 160], [440, 300]])("a room of %i x %i holds all of it, turned any way, in its middle", (width, height) => {
    const { x, y, size } = bayIn({ left: 40, top: 90, right: 40 + width, bottom: 90 + height })
    expect([x, y]).toEqual([40 + width / 2, 90 + height / 2])
    expect(size * 1.12).toBeLessThanOrEqual(width)
    expect(size).toBeLessThanOrEqual(height)
    // Larger than it ever is in the sky, and as large as the room allows.
    expect(size).toBeGreaterThan(96)
    expect(size > 330 || size * 1.42 > width || size * 1.32 > height).toBe(true)
  })

  it("has a size even where nothing was laid out", () => {
    expect(bayIn({ left: 0, top: 0, right: 0, bottom: 0 }).size).toBeGreaterThan(60)
    expect(bayIn({ left: 0, top: 0, right: 4000, bottom: 4000 }).size).toBeLessThan(400)
  })
})
