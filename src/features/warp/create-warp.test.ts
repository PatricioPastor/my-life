import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createWarp, type Warp, type WarpOptions } from "./create-warp"
import { ROOM } from "./liquid"
import { WARP_GLYPHS, WARP_TONES } from "./looks"
import { CLOSES_S } from "./mouth"

let host: HTMLElement
let warp: Warp
let now: number
let made: HTMLCanvasElement[]
let play: ReturnType<typeof vi.fn>
/** Every tile painted: the character, the tone, and where. */
let painted: { glyph: number; tone: number; x: number; y: number }[]

const create = (options: Partial<WarpOptions> = {}) => {
  warp = createWarp(host, { size: 120, sound: { play } as never, ...options })
  warp.at(400, 300)
  return warp
}
const run = (seconds: number, hz = 60) => {
  let more = false
  for (let i = 0; i < Math.round(seconds * hz); i++) more = warp.frame((now += 1000 / hz))
  return more
}
const canvas = () => host.querySelector<HTMLCanvasElement>("[data-part=warp]")
const isShown = () => canvas() !== null && canvas()!.style.display !== "none"
/** What is on the canvas after painting it from nothing for a while. */
const width = () => [Math.min(...painted.map((p) => p.x)), Math.max(...painted.map((p) => p.x))]
const tall = () => [Math.min(...painted.map((p) => p.y)), Math.max(...painted.map((p) => p.y))]
const span = ([from, to]: number[]) => to - from

beforeEach(() => {
  now = 1000
  made = []
  painted = []
  play = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    if (!made.includes(this)) made.push(this)
    const drawImage = (sheet: HTMLCanvasElement, sx: number, sy: number, _w: number, _h: number, x: number, y: number) =>
      painted.push({ glyph: (sx * WARP_GLYPHS.length) / sheet.width, tone: (sy * WARP_TONES.length) / sheet.height, x, y })
    return new Proxy({}, { get: (_, key) => (key === "drawImage" ? drawImage : () => {}), set: () => true })
  } as never)
  host = document.createElement("div")
  document.body.append(host)
})
afterEach(() => {
  warp?.dispose()
  host.remove()
  vi.restoreAllMocks()
})

describe("a portal", () => {
  it("closed is nothing: no canvas, no frames, no sound", () => {
    create()
    expect(run(1)).toBe(false)
    expect(made).toHaveLength(0)
    expect(host.childElementCount).toBe(0)
    expect(play).not.toHaveBeenCalled()
  })

  it("opens, lives, closes, and is nothing again", () => {
    create()
    warp.open()
    expect(warp.state).toBe("opening")
    expect(run(0.3)).toBe(true)
    expect(isShown()).toBe(true)
    run(1.5)
    expect(warp).toMatchObject({ state: "open", openness: 1 })
    warp.close()
    warp.close()
    expect(run(CLOSES_S + 0.1)).toBe(false)
    expect(warp).toMatchObject({ state: "closed", openness: 0 })
    expect(isShown()).toBe(false)
    expect(play.mock.calls.map(([noise]) => noise)).toEqual(["tear", "seal"])
    painted = []
    expect(run(1)).toBe(false)
    expect(painted).toHaveLength(0)
  })

  it.each([44, 120, 220])("of %i px is that wide, and what leaves it stays on its canvas", (size) => {
    create({ size })
    warp.open()
    run(2)
    painted = []
    run(4)
    const wide = span(width())
    expect(wide).toBeGreaterThan(size * 0.85)
    expect(wide).toBeLessThanOrEqual(size * ROOM + 20)
    for (const { glyph, tone } of painted) {
      expect(Number.isInteger(glyph) && glyph < WARP_GLYPHS.length).toBe(true)
      expect(Number.isInteger(tone) && tone < WARP_TONES.length).toBe(true)
    }
  })

  it("leans to face what it is told, narrower that way", () => {
    create()
    warp.face({ x: 1400, y: 300 })
    warp.open()
    run(1.5)
    painted = []
    run(1)
    expect(span(width())).toBeLessThan(span(tall()) * 0.9)
    warp.face({ x: 400, y: 1300 })
    run(2)
    painted = []
    run(1)
    expect(span(tall())).toBeLessThan(span(width()) * 0.9)
  })

  it("moves faster and reaches out toward what calls it", () => {
    create()
    warp.open()
    run(2)
    painted = []
    run(3)
    const [calm, right] = [painted.length, width()[1]]
    warp.pull(1, { x: 700, y: 300 })
    run(1.5)
    painted = []
    run(3)
    expect(painted.length).toBeGreaterThan(calm * 1.15)
    expect(width()[1]).toBeGreaterThan(right + 8)
  })

  it("chooses its characters about thirty times a second, less with less quality, and few of them each time", () => {
    create({ size: 220 })
    warp.open()
    run(2)
    painted = []
    const place = canvas()!
    run(1, 120)
    const cells = (place.width / 5.5) * (place.height / 6.6) / 3
    expect(painted.length / 30).toBeLessThan(cells * 0.6)
    const full = painted.length
    warp.setQuality(2)
    painted = []
    run(1, 120)
    expect(painted.length).toBeLessThan(full * 0.85)
  })

  it("is the same picture for the same seed", () => {
    const picture = () => {
      create({ seed: 5 })
      warp.open()
      now = 1000
      painted = []
      run(1)
      warp.dispose()
      return painted
    }
    expect(picture()).toEqual(picture())
  })

  it("out of sight nothing is drawn; an hour of opening and closing takes no more room", () => {
    create()
    warp.open()
    run(1)
    const canvases = made.length
    for (let i = 0; i < 40; i++) {
      warp.close()
      run(1, 30)
      warp.open()
      run(0.5, 30)
    }
    expect(made).toHaveLength(canvases)
    expect(host.childElementCount).toBe(1)
    warp.show(false)
    painted = []
    expect(run(1)).toBe(false)
    expect(isShown()).toBe(false)
    expect(painted).toHaveLength(0)
    warp.show(true)
    expect(run(0.1)).toBe(true)
    expect(isShown()).toBe(true)
  })

  it("with less motion fades in, is still, and fades out in silence", () => {
    create({ reduced: true })
    warp.open()
    expect(run(0.05)).toBe(true)
    expect(Number(canvas()!.style.opacity)).toBeLessThan(1)
    expect(run(0.3)).toBe(false)
    expect(canvas()!.style.opacity).toBe("1")
    painted = []
    expect(run(1)).toBe(false)
    expect(painted).toHaveLength(0)
    warp.close()
    expect(run(0.05)).toBe(true)
    expect(run(0.3)).toBe(false)
    expect(isShown()).toBe(false)
    expect(warp.state).toBe("closed")
    expect(play).not.toHaveBeenCalled()
  })

  it("with less motion, told to open while it fades out, it is back", () => {
    create({ reduced: true })
    warp.open()
    run(0.3)
    warp.close()
    run(0.05)
    warp.open()
    expect(run(0.3)).toBe(false)
    expect(isShown()).toBe(true)
    expect(warp).toMatchObject({ state: "open", openness: 1 })
  })

  it("where there is no canvas there is no portal, and nothing breaks", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    create()
    warp.open()
    expect(run(0.2)).toBe(false)
    warp.close()
    warp.dispose()
  })
})
