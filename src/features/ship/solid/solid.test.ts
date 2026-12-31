import { describe, expect, it } from "vitest"
import { PALETTE } from "@/shared/lib/palette"
import { createCellCanvas } from "./cell-canvas"
import { SHIP_IDS } from "../ships/catalog"
import { shipModel } from "../ships/models"
import { bestGlyph, BLANK, createCells, holdLevel, readCells, type GlyphCells } from "./glyph-cells"
import { EDGE_GLYPHS, GLYPHS, SAMPLES } from "./glyph-shapes"
import { createGlyphSheet, type GlyphSheet } from "./glyph-sheet"
import { createMeshBuilder, MATERIALS } from "./mesh"
import { fromOklch, toOklch } from "./perceptual"
import { headingFor, project, unproject, viewMatrix } from "./projection"
import { createRaster, createRasterizer, SAMPLES_X, SAMPLES_Y } from "./rasterize"
import { READING, shipFrame } from "./ship-painter"
import { EDGE_TONES, shipTones, toneId } from "./tones"

const LEVEL = { heading: 0, pitch: 0, roll: 0 }
const DEG = Math.PI / 180

describe("the projection", () => {
  it("points the nose where the ship is heading on the screen", () => {
    const nose = (heading: number) => project(viewMatrix({ ...LEVEL, heading }), [1, 0, 0])
    expect(nose(0).x).toBeGreaterThan(0.9)
    expect(Math.abs(nose(0).y)).toBeLessThan(1e-6)
    expect(nose(90 * DEG).y).toBeGreaterThan(0.5)
    expect(nose(-90 * DEG).y).toBeLessThan(-0.5)
    for (let a = -170; a <= 170; a += 20) {
      const p = nose(headingFor(Math.cos(a * DEG), Math.sin(a * DEG)))
      expect(Math.atan2(p.y, p.x)).toBeCloseTo(a * DEG, 5)
    }
  })

  it("is a real perspective: what comes closer is larger", () => {
    const m = viewMatrix({ ...LEVEL, heading: 90 * DEG })
    const near = project(m, [1, 0, 0])
    const far = project(m, [-1, 0, 0])
    expect(near.near).toBeGreaterThan(1)
    expect(far.near).toBeLessThan(1)
    expect(Math.abs(near.y)).toBeGreaterThan(Math.abs(far.y))
  })

  it("sees the ship from above, lifts the nose with pitch and drops the right wing with roll", () => {
    expect(project(viewMatrix(LEVEL), [0, 0, 1]).y).toBeLessThan(0)
    expect(project(viewMatrix({ ...LEVEL, pitch: 0.3 }), [1, 0, 0]).y).toBeLessThan(0)
    const right = (roll: number) => project(viewMatrix({ ...LEVEL, heading: -90 * DEG, roll }), [0, 1, 0])
    expect(right(0).x).toBeGreaterThan(0.9)
    expect(right(0.4).y).toBeGreaterThan(right(0).y)
  })

  it("keeps lengths: turning a ship never stretches it", () => {
    const m = viewMatrix({ heading: 1.1, pitch: 0.3, roll: -0.6 })
    for (const c of [0, 1, 2]) expect(Math.hypot(m[c], m[c + 3], m[c + 6])).toBeCloseTo(1, 6)
  })
})

describe("back from the screen", () => {
  it("finds the point of the solid that is seen there", () => {
    const m = viewMatrix({ heading: 1.1, pitch: 0.3, roll: -0.6 })
    for (const p of [[0.4, -0.2, 0.7], [-0.9, 0.1, 0], [0, 0, 0]] as const) {
      const { x, y, near } = project(m, p)
      const back: [number, number, number] = [0, 0, 0]
      unproject(m, x, y, near, back)
      for (const c of [0, 1, 2]) expect(back[c]).toBeCloseTo(p[c], 6)
    }
  })
})

describe("a perceptual colour", () => {
  it("goes there and back", () => {
    for (const hex of ["#a9dbff", "#a8efcb", "#07070b", "#ffffff"]) expect(fromOklch(...toOklch(hex))).toBe(hex)
  })

  it("one the screen cannot show keeps its light and its hue, and loses colour", () => {
    const [l, c, h] = toOklch(fromOklch(0.8, 0.4, 145))
    expect(l).toBeCloseTo(0.8, 1)
    expect(c).toBeLessThan(0.3)
    expect(h).toBeCloseTo(145, -1)
  })
})

/** A small ball in front of a large plate. */
function picture(order: "ball first" | "plate first") {
  const b = createMeshBuilder()
  const ball = () => b.ellipsoid([0, 0, 0.6], [0.3, 0.3, 0.3], "glass", 16, 10)
  const plate = () => b.loft("z", [{ at: -0.1, ra: 0.9, rb: 0.9 }, { at: 0.1, ra: 0.9, rb: 0.9 }], "hull", 20)
  if (order === "ball first") { ball(); plate() } else { plate(); ball() }
  const raster = createRaster(20, 20)
  createRasterizer(b.build()).draw(raster, LEVEL, 36, 45)
  return raster
}

describe("the depth test", () => {
  it("shows what is in front, whatever was drawn first", () => {
    const a = picture("ball first")
    const b = picture("plate first")
    const ball = a.material.filter((m) => m === 2).length
    expect(ball).toBeGreaterThan(100)
    expect(a.material.filter((m) => m === 0).length).toBeGreaterThan(ball)
    expect([...a.material]).toEqual([...b.material])
  })

  it("lights the side toward the light and leaves the other in shadow", () => {
    const b = createMeshBuilder()
    b.ellipsoid([0, 0, 0], [0.9, 0.9, 0.9], "hull", 20, 14)
    const raster = createRaster(20, 20)
    createRasterizer(b.build()).draw(raster, LEVEL, 36, 45)
    const at = (x: number, y: number) => raster.light[Math.round((0.5 + y) * raster.height) * raster.width + Math.round((0.5 + x) * raster.width)]
    expect(at(-0.2, -0.2)).toBeGreaterThan(0.85)
    expect(at(0.25, 0.25)).toBeLessThan(0.35)
    expect(at(-0.2, -0.2)).toBeGreaterThan(at(0, 0))
  })
})

/** What an edge wants when the ship covers the samples where `inside` says so. */
const wanting = (inside: (x: number, y: number) => boolean) => {
  const wanted = new Float32Array(SAMPLES)
  const covered = (x: number, y: number) => inside((x + 0.5) / SAMPLES_X, (y + 0.5) / SAMPLES_Y)
  for (let y = 0, i = 0; y < SAMPLES_Y; y++) {
    for (let x = 0; x < SAMPLES_X; x++, i++) {
      const border = !covered(x - 1, y) || !covered(x + 1, y) || !covered(x, y - 1) || !covered(x, y + 1)
      wanted[i] = covered(x, y) ? (border ? 1 : 0.3) : -0.75
    }
  }
  return wanted
}

describe("the characters", () => {
  it("an edge is drawn along its own direction", () => {
    const glyph = (inside: (x: number, y: number) => boolean) => GLYPHS[bestGlyph(wanting(inside), BLANK)]
    expect(glyph((x, y) => Math.abs(x + y - 1) < 0.3)).toBe("/")
    expect(glyph((x, y) => Math.abs(x - y) < 0.3)).toBe("\\")
    expect(["|", "(", ")"]).toContain(glyph((x) => Math.abs(x - 0.5) < 0.26))
    expect(["-", "="]).toContain(glyph((_, y) => Math.abs(y - 0.5) < 0.2))
    expect(["_", "."]).toContain(glyph((_, y) => y > 0.8))
    expect(['"', "'"]).toContain(glyph((_, y) => y < 0.3))
  })

  it("an edge keeps its character while it still nearly fits", () => {
    const wanted = wanting((x) => x > 0.45)
    const best = bestGlyph(wanted, BLANK)
    expect(bestGlyph(wanted, best)).toBe(best)
    const wrong = GLYPHS.indexOf("\\")
    expect(bestGlyph(wanted, wrong)).toBe(best)
    expect(EDGE_GLYPHS).toContain(GLYPHS[best])
  })

  it("a level of light is held until it is clearly passed", () => {
    expect(holdLevel(3.4, -1, 10)).toBe(3)
    expect(holdLevel(3.6, 3, 10)).toBe(3)
    expect(holdLevel(3.8, 3, 10)).toBe(4)
    expect(holdLevel(3.4, 4, 10)).toBe(4)
    expect(holdLevel(42, -1, 10)).toBe(9)
    expect(holdLevel(-2, -1, 10)).toBe(0)
  })
})

/** A ship in characters at its desktop size. */
function drawing(id: (typeof SHIP_IDS)[number]) {
  const { cols, rows, cellW, cellH } = shipFrame(108)
  const raster = createRaster(cols, rows)
  const rasterizer = createRasterizer(shipModel(id).mesh)
  const cells = createCells(cols, rows)
  return {
    cells,
    draw(heading: number, roll = 0, pitch = 0) {
      rasterizer.draw(raster, { heading, roll, pitch }, (54 * SAMPLES_X) / cellW, (54 * SAMPLES_Y) / cellH)
      readCells(raster, cells, 0.5, READING)
      return cells
    },
  }
}
const covered = (c: GlyphCells) => c.glyphs.filter((g) => g !== BLANK).length

describe.each(SHIP_IDS)("%s", (id) => {
  it("is a small, closed, whole model", () => {
    const { mesh, engines } = shipModel(id)
    expect(mesh.radius).toBeGreaterThan(0.95)
    expect(mesh.radius).toBeLessThan(1.4)
    expect(mesh.triangles.length / 3).toBeLessThan(1400)
    expect([...mesh.positions, ...mesh.normals].every(Number.isFinite)).toBe(true)
    expect(Math.max(...mesh.triangles)).toBeLessThan(mesh.positions.length / 3)
    expect(engines.length).toBeGreaterThan(0)
    for (const [x] of engines) expect(x).toBeLessThan(-0.9)
    // The same on both sides.
    const across = [...mesh.positions].filter((_, i) => i % 3 === 1)
    expect(Math.max(...across)).toBeCloseTo(-Math.min(...across), 1)
  })

  it("fits its canvas from every side, at every lean", () => {
    const d = drawing(id)
    const { cols, rows } = d.cells
    for (let heading = 0; heading < 360; heading += 15) {
      for (const roll of [-0.8, 0, 0.8]) {
        for (const pitch of [-0.3, 0.3]) {
          const { glyphs } = d.draw(heading * DEG, roll, pitch)
          for (let i = 0; i < glyphs.length; i++) {
            const [col, row] = [i % cols, Math.floor(i / cols)]
            if (col === 0 || row === 0 || col === cols - 1 || row === rows - 1) expect(glyphs[i]).toBe(BLANK)
          }
        }
      }
    }
  })

  it("uses characters and tones that exist, with light and shadow at once", () => {
    const { glyphs, tones } = drawing(id).draw(0.6)
    const used = [...glyphs].flatMap((g, i) => (g === BLANK ? [] : [tones[i]]))
    expect(used.length).toBeGreaterThan(120)
    expect(Math.max(...used)).toBeLessThan(shipTones("nacar").length)
    expect(used.some((t) => t >= toneId(0, 5) && t <= toneId(0, 6))).toBe(true)
    expect(used.some((t) => t <= toneId(0, 2))).toBe(true)
    expect(Math.max(...[...glyphs].filter((g) => g !== BLANK))).toBeLessThan(GLYPHS.length)
  })

  it("does not boil: a small turn changes few characters, and turning back brings no more", () => {
    const d = drawing(id)
    d.draw(0.5)
    let changes = 0
    const steps = 60
    for (let i = 1; i <= steps; i++) {
      const before = [...d.cells.glyphs]
      d.draw(0.5 + i * 0.4 * DEG)
      changes += d.cells.glyphs.filter((g, k) => g !== before[k]).length
    }
    expect(changes / steps / covered(d.cells)).toBeLessThan(0.08)
    // Trembling around one angle settles into one picture.
    d.draw(0.7)
    d.draw(0.703)
    const settled = [...d.cells.glyphs]
    let flicker = 0
    for (let i = 0; i < 20; i++) {
      d.draw(i % 2 ? 0.703 : 0.7)
      flicker += d.cells.glyphs.filter((g, k) => g !== settled[k]).length
    }
    expect(flicker / 20 / covered(d.cells)).toBeLessThan(0.02)
  })
})

it("no two ships share a silhouette", () => {
  const masks = SHIP_IDS.map((id) => [...drawing(id).draw(-90 * DEG).glyphs].map((g) => g !== BLANK))
  for (let a = 0; a < masks.length; a++) {
    for (let b = a + 1; b < masks.length; b++) {
      const either = masks[a].filter((v, i) => v || masks[b][i]).length
      const different = masks[a].filter((v, i) => v !== masks[b][i]).length
      expect(different / either).toBeGreaterThan(0.25)
    }
  }
})

it("a phone shows the same picture in smaller characters", () => {
  const [phone, desktop] = [shipFrame(72), shipFrame(108)]
  expect([phone.cols, phone.rows]).toEqual([desktop.cols, desktop.rows])
  expect(phone.cellW).toBeLessThan(desktop.cellW)
})

describe("cut out from the sky", () => {
  /** A canvas that writes down its rectangles, clears and copies. */
  function paper() {
    const done: { what: string; style: string; x: number; y: number; w: number; h: number }[] = []
    let style = ""
    const ctx = new Proxy({}, {
      get: (_, key) =>
        key === "measureText" ? () => ({}) : (...a: number[]) => {
          if (key === "fillRect" || key === "clearRect") done.push({ what: String(key), style, x: a[0], y: a[1], w: a[2], h: a[3] })
          if (key === "drawImage") done.push({ what: "copy", style: "", x: a[5], y: a[6], w: a[7], h: a[8] })
        },
      set: (_, key, value) => ((key === "fillStyle" && (style = String(value))), true),
    })
    return { done, canvas: { style: {}, getContext: () => ctx } as unknown as HTMLCanvasElement }
  }
  const FRAME = { cols: 6, rows: 6, cellW: 5, cellH: 6, width: 30, height: 36 }
  const SHEET = { canvas: {}, tileW: 5, tileH: 6, dpr: 1, ready: () => {} } as unknown as GlyphSheet
  const one = () => {
    const cells = createCells(6, 6)
    cells.glyphs[2 * 6 + 2] = 1
    return cells
  }
  const night = { color: PALETTE.void, share: 0.6 }

  it("a band of night goes all round a character, touching it, and is as wide on every side", () => {
    const { done, canvas } = paper()
    createCellCanvas(canvas, SHEET, FRAME, night)!.paint(one(), null)
    const band = done.filter((d) => d.what === "fillRect")
    expect(band.every((d) => d.style === PALETTE.void)).toBe(true)
    const dark = (x: number, y: number) => band.some((d) => x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h)
    for (let y = 8; y < 22; y++) {
      for (let x = 6; x < 20; x++) {
        const [dx, dy] = [Math.max(10 - x, x - 14, 0), Math.max(12 - y, y - 17, 0)]
        expect(dark(x, y), `${x} ${y}`).toBe(Math.max(dx, dy) > 0 && Math.max(dx, dy) <= 3)
      }
    }
  })

  it("goes with the characters that are there, is not drawn twice, and leaves nothing behind", () => {
    const { done, canvas } = paper()
    const paint = createCellCanvas(canvas, SHEET, FRAME, night)!
    paint.paint(one(), null)
    done.length = 0
    paint.paint(one(), null)
    expect(done).toEqual([])
    paint.paint(one(), new Uint8Array(36))
    expect(done.filter((d) => d.what === "clearRect")).toHaveLength(9)
    expect(done.filter((d) => d.what !== "clearRect")).toEqual([])
  })

  it("without one (a rock, a portal) only its characters are drawn", () => {
    const { done, canvas } = paper()
    createCellCanvas(canvas, SHEET, FRAME)!.paint(one(), null)
    expect(done).toEqual([{ what: "copy", style: "", x: 10, y: 12, w: 5, h: 6 }])
  })

  it("a tile covers its whole cell with the ground of its tone, or with the only one there is", () => {
    const filled = (ground: string | readonly (string | undefined)[], tone: number) => {
      const { done, canvas } = paper()
      const doc = { createElement: () => canvas } as unknown as Document
      createGlyphSheet(doc, { glyphs: ["#"], tones: ["#ffffff", "#ff0000"], cellW: 5, cellH: 6, fontPx: 8, ground }, 2)!.ready(0, tone)
      return done
    }
    expect(filled(["#101010", "#202020"], 1)).toEqual([{ what: "fillRect", style: "#202020", x: 0, y: 0, w: 10, h: 12 }])
    expect(filled("#101010", 1)).toEqual([{ what: "fillRect", style: "#101010", x: 0, y: 0, w: 10, h: 12 }])
    expect(filled(["#101010", undefined], 1)).toEqual([])
  })
})

describe("the rim of light", () => {
  const ball = () => {
    const b = createMeshBuilder()
    b.ellipsoid([0, 0, 0], [0.9, 0.9, 0.9], "hull", 20, 14)
    const raster = createRaster(20, 20)
    createRasterizer(b.build()).draw(raster, LEVEL, 36, 45)
    return raster
  }

  it("the outline has its own tones, and those toward the light are the lightest", () => {
    const cells = createCells(20, 20)
    readCells(ball(), cells, 0, READING)
    const edges = [...cells.glyphs].flatMap((g, i) => (g !== BLANK && cells.tones[i] >= EDGE_TONES ? [{ away: (i % 20) - 9.5 + (Math.floor(i / 20) - 9.5), level: cells.tones[i] - EDGE_TONES }] : []))
    expect(edges.length).toBeGreaterThanOrEqual(8)
    const mean = (list: { level: number }[]) => list.reduce((sum, { level }) => sum + level, 0) / list.length
    expect(mean(edges.filter((e) => e.away < -6))).toBeGreaterThan(5)
    expect(mean(edges.filter((e) => e.away < -6))).toBeGreaterThan(mean(edges.filter((e) => e.away > 6)) + 1.5)
    // Nor does the shadow side go dark.
    expect(Math.min(...edges.map((e) => e.level))).toBeGreaterThanOrEqual(2)
  })

  it("a solid that does not ask for one (a rock) has none", () => {
    const cells = createCells(20, 20)
    readCells(ball(), cells, 0)
    expect(Math.max(...cells.tones)).toBeLessThan(toneId(1, 0))
  })
})

it("every ship carries its lights, and they are seen", () => {
  const lamp = MATERIALS.indexOf("lamp")
  for (const id of SHIP_IDS) {
    let seen = 0
    for (let heading = 0; heading < 360; heading += 45) {
      const { glyphs, tones } = drawing(id).draw(heading * DEG)
      if ([...glyphs].some((g, i) => g !== BLANK && tones[i] % EDGE_TONES >= toneId(lamp, 0))) seen++
    }
    expect(seen, id).toBeGreaterThan(5)
  }
})
