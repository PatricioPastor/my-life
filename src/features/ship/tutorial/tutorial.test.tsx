import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Box } from "../aboard/calm-spot"
import type { By } from "./hands"
import { FIRST_LESSON, next, pass, type Lesson } from "./lesson"
import { Tutorial } from "./tutorial"
import { lessonSays } from "./words"

const calls = { onNext: vi.fn(), onDone: vi.fn(), clearOf: vi.fn<(places: readonly Box[]) => number>(), nearestRock: vi.fn(), ship: vi.fn() }
interface Told { lesson?: Lesson; shown?: boolean; by?: By; held?: string[] }
const element = ({ lesson = FIRST_LESSON, shown = true, by = "keys", held = [] }: Told = {}) => (
  <Tutorial lesson={lesson} shown={shown} hands={{ by, held, busy: held.length > 0 }} {...calls} />
)
const steps = (count: number) => Array.from({ length: count }).reduce<Lesson>((lesson) => next(lesson), FIRST_LESSON)

beforeEach(() => {
  vi.useFakeTimers()
  for (const spy of Object.values(calls)) spy.mockReset()
  calls.nearestRock.mockReturnValue(null)
  calls.ship.mockReturnValue({ x: 500, y: 400 })
  calls.clearOf.mockReturnValue(0)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const panel = () => document.querySelector<HTMLElement>("[data-lesson]")
const button = (name: string) => screen.queryByRole("button", { name })
const lit = () => [...document.querySelectorAll("kbd[data-down]")].map((cap) => cap.getAttribute("data-key"))

describe("one step of the tutorial", () => {
  it("says one thing, how far it is, and always how to leave it", () => {
    render(element())
    expect(screen.getByText("Vuela y gira con W, A, S y D, o con las flechas.")).toBeTruthy()
    expect(screen.getByText("1 de 5")).toBeTruthy()
    fireEvent.click(button("Saltar")!)
    expect(calls.onDone).toHaveBeenCalledTimes(1)
    expect(button("Siguiente")).toBeNull()
  })

  it.each<[By, readonly string[]]>([
    ["keys", [
      "Vuela y gira con W, A, S y D, o con las flechas.",
      "Acelera: mantén Ctrl, o pulsa W dos veces y no la sueltes.",
      "Derrapa: mantén Shift mientras giras.",
      "Rompe una roca: apúntale con la nave y dispara con Espacio.",
      "Entra en una estrella: quédate encima, o pulsa Enter.",
    ]],
    ["touch", [
      "Arrastra el dedo para volar.",
      "Estira más el dedo para acelerar.",
      "Con el dedo estirado, cambia de rumbo de golpe y derrapa.",
      "Rompe una roca: tócala hasta que se abra.",
      "Entra en una estrella: quédate encima.",
    ]],
  ])("asks for the five of them in the words of the %s", (by, words) => {
    const { rerender } = render(element({ by }))
    for (const [i, text] of words.entries()) {
      rerender(element({ by, lesson: steps(i) }))
      expect(screen.getByText(text)).toBeTruthy()
      expect(screen.getByText(`${i + 1} de 5`)).toBeTruthy()
      expect(lessonSays(steps(i), by)).toBe(`Tutorial, ${i + 1} de 5. ${text}`)
      expect(document.querySelectorAll("kbd").length > 0).toBe(by === "keys")
    }
    // The drawn keys are for the eyes: the sentence names them.
    for (const cap of document.querySelectorAll("kbd")) expect(cap.closest("[aria-hidden=true]")).not.toBeNull()
  })

  it("lights the keys that are down, whichever hand they are under", () => {
    const { rerender } = render(element({ held: ["KeyW", "ArrowLeft"] }))
    expect(lit()).toEqual(["KeyW", "ArrowLeft"])
    rerender(element({ lesson: steps(1), held: ["ControlRight"] }))
    expect(lit()).toEqual(["ControlLeft"])
    rerender(element({ lesson: steps(2), held: ["ShiftLeft", "KeyD"] }))
    expect(lit()).toEqual(["ShiftLeft", "KeyD"])
  })

  it("says it was done, and goes on after a moment", async () => {
    render(element({ lesson: pass(FIRST_LESSON, "fly") }))
    expect(panel()!.dataset.well).toBe("")
    expect(screen.getByText("Eso es.")).toBeTruthy()
    await advance(500)
    expect(calls.onNext).not.toHaveBeenCalled()
    await advance(600)
    expect(calls.onNext).toHaveBeenCalledTimes(1)
  })

  it("offers to go on when nobody passes it for twenty seconds, counted only while it is seen", async () => {
    const { rerender } = render(element())
    await advance(12_000)
    rerender(element({ shown: false }))
    await advance(60_000)
    rerender(element())
    await advance(19_000)
    expect(button("Siguiente")).toBeNull()
    await advance(1100)
    fireEvent.click(button("Siguiente")!)
    expect(calls.onNext).toHaveBeenCalledTimes(1)
    rerender(element({ lesson: steps(1) }))
    expect(button("Siguiente")).toBeNull()
    expect(button("Saltar")).toBeTruthy()
  })

  it("the keyboard is not lost when the button it was on goes", async () => {
    calls.onNext.mockImplementation(() => rerender(element({ lesson: steps(1) })))
    const { rerender } = render(element())
    await advance(20_100)
    button("Siguiente")!.focus()
    fireEvent.click(button("Siguiente")!)
    expect(document.activeElement).toBe(button("Saltar"))
  })

  it("is nothing while it waits, and what was done by then needs no word after", async () => {
    render(element({ shown: false, lesson: pass(steps(4), "enter") }))
    expect(panel()).toBeNull()
    await advance(1)
    expect(calls.onNext).toHaveBeenCalledTimes(1)
  })

  it("ends with one line that says where everything is, and goes by itself", async () => {
    render(element({ lesson: steps(5) }))
    expect(screen.getByText("Toca la nave para soltarla, y otra vez para cambiarla o repetir el tutorial.")).toBeTruthy()
    expect(screen.queryByText(/ de 5/)).toBeNull()
    expect(button("Saltar")).toBeNull()
    expect(button("Listo")).toBeTruthy()
    await advance(9000)
    expect(calls.onDone).toHaveBeenCalledTimes(1)
  })
})

describe("where it is written", () => {
  it("lets every press through but those of its buttons", () => {
    render(element())
    expect(panel()!.closest(".lesson")).not.toBeNull()
    expect(document.querySelector("[data-lesson] button.lesson-button")).not.toBeNull()
  })

  it("goes to the other end of the screen when a name, a control or the ship is under it, and stays if both are taken", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 300, right: 700, top: 640, bottom: 740, width: 400, height: 100 } as DOMRect)
    render(element())
    await advance(300)
    expect(calls.clearOf).toHaveBeenLastCalledWith([
      { left: 300, right: 700, top: 640, bottom: 740 }, { left: 300, right: 700, top: 60, bottom: 160 },
    ])
    expect(panel()!.dataset.side).toBe("bottom")
    calls.clearOf.mockReturnValue(-1)
    await advance(300)
    expect(panel()!.dataset.side).toBe("bottom")
    calls.clearOf.mockReturnValue(1)
    await advance(300)
    expect(panel()!.dataset.side).toBe("top")
  })
})

describe("the mark of the nearest rock", () => {
  const mark = () => document.querySelector<HTMLElement>(".lesson-mark")

  it("is at the edge of the screen while a rock is asked for and none is in sight, and follows it", async () => {
    calls.nearestRock.mockReturnValue({ x: 3000, y: 400, radius: 30 })
    const { rerender } = render(element({ lesson: steps(2) }))
    await advance(50)
    expect(mark()).toBeNull()
    rerender(element({ lesson: steps(3) }))
    await advance(50)
    expect(mark()!.dataset.on).toBe("")
    expect(mark()!.getAttribute("aria-hidden")).toBe("true")
    expect(mark()!.style.transform).toBe("translate3d(972px, 400px, 0) rotate(0rad)")
    calls.nearestRock.mockReturnValue({ x: 700, y: 400, radius: 30 })
    await advance(50)
    expect(mark()!.dataset.on).toBeUndefined()
    calls.nearestRock.mockReturnValue(null)
    await advance(50)
    expect(mark()!.dataset.on).toBeUndefined()
    rerender(element({ lesson: steps(3), shown: false }))
    expect(mark()).toBeNull()
    const frames = vi.spyOn(window, "requestAnimationFrame")
    await advance(500)
    expect(frames).not.toHaveBeenCalled()
  })
})
