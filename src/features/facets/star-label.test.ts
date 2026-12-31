import { describe, expect, it } from "vitest"
import { offsetOfPlace, worldSize } from "@/features/sky/world"
import { FACETS } from "./content"
import { estimateLabelWidth, labelSide } from "./label-side"
import { labelBox, labelShown, labelTurned, nameReach } from "./star-label"

const VIEWPORTS = [[360, 640], [390, 844], [1024, 768], [1440, 900]] as const
const PARALLAX = [{ x: 0, y: 0 }, { x: 34, y: 34 }, { x: -34, y: -34 }]
type Box = ReturnType<typeof labelBox>
const touch = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

type At = { x: number; y: number }
/**
 * Walks the pan over the whole world and past its seams on both axes, back and forth, the way a hand would, each label
 * remembering its side. `at` is how far each star is drawn from its place, which is not the same for all of them there.
 */
function everywhere(width: number, height: number, each: (at: { pan: At; labels: { f: (typeof FACETS)[number]; turned: boolean; at: At }[] }) => void) {
  const size = { width, height }
  const world = worldSize(size)
  const [rx, ry] = [world.x / 2 + 200, world.y / 2 + 200]
  const turned = new Map<string, boolean>()
  let forth = true
  for (let y = -ry; y <= ry; y += 17) {
    for (let i = 0; i <= (2 * rx) / 9; i++) {
      const pan = { x: forth ? -rx + i * 9 : rx - i * 9, y }
      const labels = FACETS.map((f) => {
        const at = offsetOfPlace(f, pan, size)
        const t = labelTurned({ restX: f.x * width, panX: at.x, labelWidth: estimateLabelWidth(f.name), width, turned: turned.get(f.id) ?? false })
        turned.set(f.id, t)
        return { f, turned: t, at }
      })
      each({ pan, labels })
    }
    forth = !forth
  }
}
const home = (f: (typeof FACETS)[number], width: number) => labelSide(f.x * width, estimateLabelWidth(f.name), width)
const sideOf = (f: (typeof FACETS)[number], width: number, turned: boolean) => {
  const side = home(f, width)
  return turned ? (side === "left" ? "right" : "left") : side
}

describe.each(VIEWPORTS)("star names all over the sky, and across its seams, at %i x %i", (width, height) => {
  const size = { width, height }

  it("are never cut by the edge or on top of each other while they show", () => {
    everywhere(width, height, ({ pan, labels }) => {
      for (const lean of PARALLAX) {
        const shown = labels
          .map(({ f, turned, at }) => ({ f, box: labelBox(f, sideOf(f, width, turned), { x: at.x + lean.x, y: at.y + lean.y }, size) }))
          .filter(({ box }) => labelShown(box, size) > 0)
        for (const [i, { f, box }] of shown.entries()) {
          if (box.left < 0 || box.right > width || box.top < 0 || box.bottom > height) throw new Error(`${f.id} cut at ${pan.x},${pan.y}`)
          if (shown.slice(i + 1).some((o) => touch(box, o.box))) throw new Error(`${f.id} on another name at ${pan.x},${pan.y}`)
        }
      }
    })
  })

  it("go with their star: gone once it has left the view, and there while it is well inside", () => {
    everywhere(width, height, ({ pan, labels }) => {
      for (const { f, turned, at } of labels) {
        const star = { x: f.x * width + at.x, y: (1 - f.y) * height + at.y }
        const shown = labelShown(labelBox(f, sideOf(f, width, turned), at, size), size)
        const outside = star.x < -20 || star.x > width + 20 || star.y < -12 || star.y > height + 12
        if (outside && shown > 0) throw new Error(`${f.id} stayed behind at ${pan.x},${pan.y}`)
        const inside = star.x > 30 && star.x < width - 30 && star.y > 100 && star.y < height - 120
        if (inside && shown < 1) throw new Error(`${f.id} missing at ${pan.x},${pan.y}`)
      }
    })
  })

  it("rest on the side they have today, whatever way the sky came back", () => {
    for (const f of FACETS) {
      for (const turned of [true, false]) {
        expect(labelTurned({ restX: f.x * width, panX: 0, labelWidth: estimateLabelWidth(f.name), width, turned })).toBe(false)
      }
      for (const lean of PARALLAX) {
        expect(labelShown(labelBox(f, home(f, width), lean, size), size), f.id).toBe(1)
      }
    }
  })
})

describe.each(VIEWPORTS)("star names that come round at %i x %i", (width, height) => {
  it("never flicker: over a whole round each one leaves once and comes back once, already on its side", () => {
    const size = { width, height }
    const world = worldSize(size)
    for (const f of FACETS) {
      for (const dir of [1, -1]) {
        let [turned, was, comes, flips] = [false, 1, 0, 0]
        for (let i = 0; i <= world.x; i += 4) {
          const at = offsetOfPlace(f, { x: dir * i, y: 0 }, size)
          const next = labelTurned({ restX: f.x * width, panX: at.x, labelWidth: estimateLabelWidth(f.name), width, turned })
          const shown = labelShown(labelBox(f, sideOf(f, width, next), at, size), size)
          if (next !== turned && shown > 0) flips++
          if (shown > 0 && was === 0) comes++
          ;[turned, was] = [next, shown]
        }
        expect(comes, f.id).toBeLessThanOrEqual(2)
        expect(flips, f.id).toBeLessThanOrEqual(2)
        expect(was).toBe(1)
      }
    }
  })
})

describe("turning a name to the other side", () => {
  it("does not flutter when the hand trembles at the edge", () => {
    const at = (panX: number, turned: boolean) => labelTurned({ restX: 1080, panX, labelWidth: 99, width: 1440, turned })
    let turned = false
    let turns = 0
    for (let i = 0; i < 40; i++) {
      const next = at(190 + (i % 2) * 6, turned)
      if (next !== turned) turns++
      turned = next
    }
    expect(turns).toBeLessThanOrEqual(1)
    expect(at(252, false)).toBe(true)
  })
})

describe("nameReach", () => {
  it("is where the name ends, on the side it is on now, for the sky to make room there", () => {
    for (const [width, height] of VIEWPORTS) {
      for (const f of FACETS) {
        const home = labelSide(f.x * width, estimateLabelWidth(f.name), width)
        const box = labelBox(f, home, { x: 0, y: 0 }, { width, height })
        const [rest, over] = [nameReach(f, width, false), nameReach(f, width, true)]
        expect(home === "right" ? box.right - f.x * width : f.x * width - box.left).toBeCloseTo(Math.max(rest.left, rest.right))
        expect(rest[home]).toBeGreaterThan(0)
        expect(over).toEqual({ left: rest.right, right: rest.left })
      }
    }
  })
})
