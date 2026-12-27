import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { chosenShip, forgetForTests, SHIP_KEY } from "../remembered"
import { Hangar } from "./hangar"

const radios = () => screen.getAllByRole("radio")
const checked = () => radios().filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.getAttribute("aria-label"))

beforeEach(() => {
  localStorage.clear()
  forgetForTests()
  // jsdom has no canvas; the hangar has to work without a picture.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("the hangar", () => {
  it("is one group of four named ships, with one in the tab order", () => {
    render(<Hangar />)
    expect(screen.getByRole("radiogroup").getAttribute("aria-label")).toBe("Elegir nave")
    expect(radios().map((r) => r.getAttribute("aria-label"))).toEqual(["Ballena", "Grillo", "Mula", "Aro"])
    expect(checked()).toEqual(["Ballena"])
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1, -1])
    expect(screen.getByText("Ancha y noble. Tarda en frenar.")).toBeTruthy()
  })

  it("takes the focus to the chosen ship when it is asked to, and never otherwise", () => {
    localStorage.setItem(SHIP_KEY, "mula")
    forgetForTests()
    render(<Hangar />)
    expect(document.activeElement).toBe(document.body)
    cleanup()
    render(<Hangar takeFocus />)
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Mula")
  })

  it("moves with the arrows, round the ends, taking the focus along", () => {
    const onChoose = vi.fn()
    render(<Hangar onChoose={onChoose} />)
    radios()[0].focus()
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    expect(checked()).toEqual(["Grillo"])
    expect(document.activeElement).toBe(radios()[1])
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    expect(checked()).toEqual(["Ballena"])
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" })
    expect(checked()).toEqual(["Aro"])
    fireEvent.keyDown(document.activeElement!, { key: "Home" })
    expect(checked()).toEqual(["Ballena"])
    fireEvent.keyDown(document.activeElement!, { key: "End" })
    expect(checked()).toEqual(["Aro"])
    expect(onChoose.mock.calls.map(([id]) => id)).toEqual(["grillo", "mula", "aro", "ballena", "aro", "ballena", "aro"])
    expect(localStorage.getItem(SHIP_KEY)).toBe("aro")
  })

  it("does not keep a key it used, so the sky does not move under it", () => {
    render(<Hangar />)
    const outside = vi.fn()
    window.addEventListener("keydown", outside)
    expect(fireEvent.keyDown(radios()[0], { key: "ArrowRight" })).toBe(false)
    expect(outside).not.toHaveBeenCalled()
    fireEvent.keyDown(radios()[0], { key: "Escape" })
    expect(outside).toHaveBeenCalledTimes(1)
    window.removeEventListener("keydown", outside)
  })

  it("chooses with a tap and says the choice in its words", () => {
    render(<Hangar />)
    fireEvent.click(radios()[2])
    expect(checked()).toEqual(["Mula"])
    expect(chosenShip()).toBe("mula")
    expect(screen.getByText("Dos motores y ninguna prisa.")).toBeTruthy()
  })

  it("a swipe goes to the next or the previous one, and is not also a tap", () => {
    render(<Hangar />)
    const swipe = (from: number, to: number, y = 0) => {
      const on = radios()[0]
      fireEvent.pointerDown(on, { clientX: from, clientY: 0, pointerId: 1, isPrimary: true })
      fireEvent.pointerUp(on, { clientX: to, clientY: y, pointerId: 1, isPrimary: true })
      fireEvent.click(on)
    }
    swipe(200, 120)
    expect(checked()).toEqual(["Grillo"])
    swipe(120, 200)
    expect(checked()).toEqual(["Ballena"])
    // Mostly vertical: the page is being scrolled.
    swipe(200, 150, 160)
    expect(checked()).toEqual(["Ballena"])
  })

  it("remembers the ship from another visit", () => {
    localStorage.setItem(SHIP_KEY, "aro")
    render(<Hangar />)
    expect(checked()).toEqual(["Aro"])
  })
})
