import { describe, expect, it } from "vitest"
import { skyReach } from "@/features/sky/world"
import { FACETS } from "./content"
import { estimateLabelWidth, labelSide } from "./label-side"
import { labelBox, labelShown, labelTurned } from "./star-label"

const VIEWPORTS = [[360, 640], [390, 844], [1024, 768], [1440, 900]] as const
const PARALLAX = [{ x: 0, y: 0 }, { x: 34, y: 34 }, { x: -34, y: -34 }]
// The name mark and the controls, near enough: sky-keep-out.ts has the real ones.
const covers = (w: number, h: number) => [
  { left: 0, top: 0, right: 210, bottom: 64 },
  { left: 0, top: h - 84, right: 170, bottom: h },
  { left: w - 180, top: h - 84, right: w, bottom: h },
]
type Box = ReturnType<typeof labelBox>
const touch = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/** Walks the pan over the whole sky, back and forth, the way a hand would, each label remembering its side. */
function everywhere(width: number, height: number, each: (at: { pan: { x: number; y: number }; labels: { f: (typeof FACETS)[number]; turned: boolean }[] }) => void) {
  const reach = skyReach(width, height)
  const [rx, ry] = [reach.x + 56, reach.y + 56]
  const turned = new Map<string, boolean>()
  let forth = true
  for (let y = -ry; y <= ry; y += 9) {
    for (let i = 0; i <= (2 * rx) / 6; i++) {
      const pan = { x: forth ? -rx + i * 6 : rx - i * 6, y }
      const labels = FACETS.map((f) => {
        const t = labelTurned({ restX: f.x * width, panX: pan.x, labelWidth: estimateLabelWidth(f.name), width, turned: turned.get(f.id) ?? false })
        turned.set(f.id, t)
        return { f, turned: t }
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

describe.each(VIEWPORTS)("star names all over the sky at %i x %i", (width, height) => {
  const size = { width, height }

  it("are never cut by the edge, on top of each other or on a control while they show", () => {
    everywhere(width, height, ({ pan, labels }) => {
      for (const lean of PARALLAX) {
        const shift = { x: pan.x + lean.x, y: pan.y + lean.y }
        const shown = labels
          .map(({ f, turned }) => ({ f, box: labelBox(f, sideOf(f, width, turned), shift, size) }))
          .filter(({ box }) => labelShown(box, size, covers(width, height)) > 0)
        for (const [i, { f, box }] of shown.entries()) {
          if (box.left < 0 || box.right > width || box.top < 0 || box.bottom > height) throw new Error(`${f.id} cut at ${pan.x},${pan.y}`)
          if (covers(width, height).some((c) => touch(box, c))) throw new Error(`${f.id} on a control at ${pan.x},${pan.y}`)
          if (shown.slice(i + 1).some((o) => touch(box, o.box))) throw new Error(`${f.id} on another name at ${pan.x},${pan.y}`)
        }
      }
    })
  })

  it("go with their star: gone once it has left the view, and there while it is well inside", () => {
    everywhere(width, height, ({ pan, labels }) => {
      for (const { f, turned } of labels) {
        const star = { x: f.x * width + pan.x, y: (1 - f.y) * height + pan.y }
        const shown = labelShown(labelBox(f, sideOf(f, width, turned), pan, size), size, covers(width, height))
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
        expect(labelShown(labelBox(f, home(f, width), lean, size), size, covers(width, height)), f.id).toBe(1)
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
