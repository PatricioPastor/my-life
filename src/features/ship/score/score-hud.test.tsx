import { act, cleanup, render } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Box } from "../aboard/calm-spot"
import { ScoreHud, type Pop } from "./score-hud"
import { countRock, forgetScoreForTests, SCORE_KEY } from "./score-store"

const T = 1_700_000_000_000
const clearOf = vi.fn<(places: readonly Box[]) => number>()
const element = (shown = true, pops: readonly Pop[] = [], says = "") => <ScoreHud shown={shown} pops={pops} says={says} clearOf={clearOf} />

beforeEach(() => {
  vi.useFakeTimers({ now: T })
  localStorage.clear()
  forgetScoreForTests()
  clearOf.mockReturnValue(0)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800)
})
afterEach(() => {
  cleanup()
  forgetScoreForTests()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const count = (times = 1) => act(() => { for (let i = 0; i < times; i++) countRock() })
const hud = () => document.querySelector<HTMLElement>(".score")
const streak = () => document.querySelector<HTMLElement>(".score-streak")

describe("the count of the rocks", () => {
  it("is not there until one has opened", () => {
    render(element())
    expect(hud()).toBeNull()
    count()
    expect(hud()!.textContent).toBe("1 roca")
    count()
    expect(hud()!.textContent).toBe("2 rocasx2")
  })

  it("is nothing on the server, whatever the device has, so the page is the same on both", () => {
    localStorage.setItem(SCORE_KEY, JSON.stringify({ total: 9, best: 2, streak: 0, last: 0 }))
    expect(renderToString(element())).not.toContain("9")
    render(element())
    expect(hud()!.textContent).toBe("9 rocas")
  })

  it("is hidden where the ship is not flown over the sky, and never takes a press nor is read out", () => {
    count(3)
    const { rerender } = render(element())
    expect(hud()!.getAttribute("aria-hidden")).toBe("true")
    rerender(element(false))
    expect(hud()).toBeNull()
  })

  it("steps back while a name, a control or the ship is under it", async () => {
    count()
    render(element())
    await advance(300)
    expect(hud()!.dataset.back).toBeUndefined()
    clearOf.mockReturnValue(-1)
    await advance(300)
    expect(hud()!.dataset.back).toBe("")
    clearOf.mockReturnValue(0)
    await advance(300)
    expect(hud()!.dataset.back).toBeUndefined()
  })

  it("shows the streak from two on with the time it has left, which starts again with each rock", async () => {
    render(element())
    count()
    expect(streak()).toBeNull()
    await advance(1000)
    count()
    const bar = () => document.querySelector<HTMLElement>(".score-left")!
    expect(bar().style.animationDuration).toBe("11500ms")
    expect(bar().style.animationDelay).toBe("0ms")
    await advance(4000)
    count()
    expect(streak()!.textContent).toBe("x3")
    expect(bar().style.animationDuration).toBe("11000ms")
  })

  it("a streak that was not kept leaves by itself, and the count stays", async () => {
    render(element())
    count(3)
    await advance(10_900)
    expect(streak()!.dataset.over).toBeUndefined()
    await advance(200)
    expect(streak()!.dataset.over).toBe("")
    expect(hud()!.textContent).toContain("3 rocas")
    count()
    expect(streak()).toBeNull()
  })

  it("after a reload the streak goes on with the time it had left", () => {
    localStorage.setItem(SCORE_KEY, JSON.stringify({ total: 9, best: 4, streak: 4, last: T - 6000 }))
    render(element())
    expect(streak()!.textContent).toBe("x4")
    expect(document.querySelector<HTMLElement>(".score-left")!.style.animationDelay).toBe("-6000ms")
  })
})

describe("a rock that opens", () => {
  const pop = (over: Partial<Pop> = {}): Pop => ({ id: 1, x: 400, y: 300, radius: 30, streak: 2, record: false, ...over })
  const pops = () => [...document.querySelectorAll<HTMLElement>(".score-pop")]

  it("says its streak over it, larger and with more light the longer it is, up to a limit", () => {
    render(element(true, [2, 4, 7, 12, 40].map((streak, id) => pop({ streak, id }))))
    expect(pops().map((p) => p.querySelector("b")!.textContent)).toEqual(["x2", "x4", "x7", "x12", "x40"])
    const sizes = pops().map((p) => parseFloat(p.style.fontSize))
    expect(sizes.slice(0, 4).every((size, i) => i === 0 || size > sizes[i - 1]!)).toBe(true)
    expect(sizes[4]).toBe(sizes[3])
    expect(new Set(pops().map((p) => p.dataset.heat)).size).toBe(4)
    const sparks = pops().map((p) => p.querySelectorAll("i").length)
    expect(sparks[3]).toBeGreaterThan(sparks[0]!)
    expect(sparks[4]).toBe(sparks[3])
    for (const p of pops()) expect(p.closest("[aria-hidden=true]")).not.toBeNull()
  })

  it("is over the rock and always on the screen", () => {
    render(element(true, [pop(), pop({ id: 2, x: 5, y: 10 }), pop({ id: 3, x: 999, y: 790 })]))
    const at = pops().map((p) => [parseFloat(p.style.left), parseFloat(p.style.top)])
    expect(at[0]).toEqual([400, 252])
    for (const [x, y] of at) {
      expect(x).toBeGreaterThanOrEqual(56)
      expect(x).toBeLessThanOrEqual(944)
      expect(y).toBeGreaterThanOrEqual(56)
    }
  })

  it("goes under the rock when a name or the ship is over it, and stays on it, where no name is, when both are taken", () => {
    clearOf.mockReturnValue(1)
    render(element(true, [pop()]))
    const [above, below] = clearOf.mock.calls[0]![0]
    expect(above).toMatchObject({ left: 344, right: 456 })
    expect(above!.bottom).toBeLessThanOrEqual(300 - 30 + 6)
    expect(below!.top).toBeGreaterThanOrEqual(300 + 30 - 6)
    expect(parseFloat(pops()[0]!.style.top)).toBe(348)
    cleanup()
    clearOf.mockReturnValue(-1)
    render(element(true, [pop()]))
    expect(parseFloat(pops()[0]!.style.top)).toBe(300)
  })

  it("says a new best streak there, and only what matters is read out", () => {
    render(element(true, [pop({ streak: 6, record: true })], "Nueva mejor racha: 6."))
    expect(pops()[0]!.textContent).toContain("Nueva mejor racha")
    const said = document.querySelector("[aria-live=polite]")!
    expect(said.textContent).toBe("Nueva mejor racha: 6.")
    expect(said.closest("[aria-hidden=true]")).toBeNull()
  })
})
