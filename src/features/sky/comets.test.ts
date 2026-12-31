// @vitest-environment node
import { describe, expect, it } from "vitest"
import { COMET_EVERY_S, COMET_LASTS_S, COMET_WAY, cometAt, type Comet } from "./comets"

const SIZE = { width: 1440, height: 900 }
const seen: { t: number; comet: Comet }[] = []
for (let i = 0; i < 3600 * 20; i++) {
  const comet = cometAt(i / 20, SIZE)
  if (comet) seen.push({ t: i / 20, comet })
}

describe("the comets", () => {
  it("are rare: never two at once, and there for a small share of an hour", () => {
    expect(seen.length / (3600 * 20)).toBeLessThan(0.1)
    const ids = [...new Set(seen.map((s) => s.comet.id))]
    expect(ids.length).toBeGreaterThan(100)
    expect(ids.length).toBeLessThanOrEqual(Math.ceil(3600 / COMET_EVERY_S))
    // None in the first seconds of a sky, which are for its stars.
    expect(seen[0]!.t).toBeGreaterThan(5)
  })

  it("come out of nothing, go down to the left the way their tail lies, and go back to nothing", () => {
    const one = seen.filter((s) => s.comet.id === seen[0]!.comet.id)
    expect(one.length / 20).toBeCloseTo(COMET_LASTS_S, 0)
    expect(one[0]!.comet.light).toBeLessThan(0.2)
    expect(one.at(-1)!.comet.light).toBeLessThan(0.2)
    expect(Math.max(...one.map((s) => s.comet.light))).toBe(1)
    const [a, b] = [one[0]!.comet.head, one.at(-1)!.comet.head]
    expect(b.x).toBeLessThan(a.x)
    expect((b.y - a.y) / (b.x - a.x)).toBeCloseTo(COMET_WAY[1] / COMET_WAY[0], 6)
  })
})
