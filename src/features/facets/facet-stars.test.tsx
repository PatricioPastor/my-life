import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FACETS, WORK_FACETS } from "./content"
import { FacetStars, type StarLayer } from "./facet-stars"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function setup(width = 1280) {
  vi.stubGlobal("innerWidth", width)
  render(<FacetStars facets={FACETS} hovered={null} sky={{ current: null }} onHover={() => {}} onOpen={() => {}} />)
}

describe("FacetStars", () => {
  it("describes each star with its facet description without changing its name", () => {
    setup()
    for (const f of FACETS) {
      const button = screen.getByRole("button", { name: f.name })
      const id = button.getAttribute("aria-describedby")!
      expect(document.getElementById(id)?.textContent).toBe(f.description)
    }
  })

  it("marks each star as a strong magnetic target carrying its cursor context", () => {
    setup()
    const button = screen.getByRole("button", { name: "Proyectos" })
    expect(button.dataset.magnetic).toBe("strong")
    expect(button.dataset.cursorLabel).toBe("Proyectos")
    expect(button.dataset.cursorContext).toBe("Cosas que construí y estoy construyendo.")
  })

  it("flips a label to the left of its star when it would overflow at 390px", () => {
    setup(390)
    const label = screen.getByRole("button", { name: "Proyectos" }).querySelector("span")!
    expect(label.className).toContain("right-11")
    expect(label.className).not.toContain("left-11")
    const historias = screen.getByRole("button", { name: "Historias" }).querySelector("span")!
    expect(historias.className).toContain("left-11")
  })

  it("keeps every label on the right on a desktop viewport", () => {
    setup(1440)
    for (const f of FACETS) {
      expect(screen.getByRole("button", { name: f.name }).querySelector("span")?.className).toContain("left-11")
    }
  })
})

describe("FacetStars with stars turned off", () => {
  const OFF = ["Historias", "Escritos", "Ahora"]

  function setupWork() {
    const onHover = vi.fn()
    const onOpen = vi.fn()
    render(<FacetStars facets={WORK_FACETS} hovered={null} sky={{ current: null }} onHover={onHover} onOpen={onOpen} />)
    return { onHover, onOpen }
  }

  it("offers only the lit star: the off ones are not buttons, and nothing else can take focus", () => {
    setupWork()
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Proyectos"])
    for (const name of OFF) expect(screen.queryByRole("button", { name })).toBeNull()
    expect(document.querySelectorAll("[tabindex]")).toHaveLength(0)
  })

  it("still draws the off stars' names, faint, and keeps them out of the accessibility tree", () => {
    setupWork()
    for (const name of OFF) {
      const label = screen.getByText(name)
      expect(label.className).toContain("text-ink-faint")
      expect(label.closest("[aria-hidden='true']")).not.toBeNull()
      expect(document.getElementById(`facet-${FACETS.find((f) => f.name === name)!.id}-description`)).toBeNull()
    }
  })

  it("gives the cursor nothing to capture on an off star, and ignores a press or a hover on it", () => {
    const { onHover, onOpen } = setupWork()
    for (const name of OFF) {
      const star = screen.getByText(name).closest("[aria-hidden='true']") as HTMLElement
      expect(star.closest("[data-magnetic]")).toBeNull()
      expect(star.querySelector("[data-magnetic], [data-cursor-id]")).toBeNull()
      expect(star.className).toContain("pointer-events-none")
      fireEvent.click(star)
      fireEvent.mouseEnter(star)
    }
    expect(onOpen).not.toHaveBeenCalled()
    expect(onHover).not.toHaveBeenCalled()
  })

  it("keeps the lit star exactly as in the story", () => {
    const { onOpen } = setupWork()
    const button = screen.getByRole("button", { name: "Proyectos" })
    expect(button.dataset.magnetic).toBe("strong")
    expect(button.dataset.cursorId).toBe("projects")
    fireEvent.click(button)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "projects" }))
  })
})

describe("FacetStars in a sky that moves", () => {
  const SIZE = { width: 1440, height: 900 }
  const REST = { x: 0, y: 0 }

  function setupMoving(over: Partial<Parameters<typeof FacetStars>[0]> = {}) {
    vi.stubGlobal("innerWidth", SIZE.width)
    const layer = createRef<StarLayer>()
    const onReach = vi.fn()
    const aim = vi.fn()
    render(
      <FacetStars facets={FACETS} hovered={null} sky={{ current: { aim } as never }} onHover={() => {}} onOpen={() => {}} layerRef={layer} onReach={onReach} {...over} />,
    )
    const place = (parallax: typeof REST, pan: typeof REST) => act(() => layer.current!.place(parallax, pan, SIZE))
    const label = (name: string) => screen.getByRole("button", { name }).querySelector("span")!
    return { place, label, onReach, aim, moved: () => document.querySelector<HTMLElement>("[data-stars]")!.style.transform }
  }

  it("moves the stars and their names as one, by the pan and the parallax", () => {
    const { place, moved } = setupMoving()
    place({ x: 5, y: -3 }, { x: 100, y: 20 })
    expect(moved()).toBe("translate(105px, 17px)")
  })

  it("hangs each star at its copy nearest to the view, and never moves the layer far, however far the view went", () => {
    const { place, moved } = setupMoving()
    const round = (name: string) => screen.getByRole("button", { name }).style.translate
    for (const [x, y] of [[0, 0], [2, -1], [-70_000, 70_000]] as const) {
      place({ x: 5, y: -3 }, { x: x * 3744 + 100, y: y * 1980 + 20 })
      expect(moved()).toBe("translate(105px, 17px)")
      expect(FACETS.map((f) => round(f.name))).toEqual(["", "", "", ""])
    }
    // Past half the world, Historias (left) is already coming in from the other side, and Proyectos not yet.
    place(REST, { x: -1500, y: 0 })
    expect(moved()).toBe("translate(-1500px, 0px)")
    expect(round("Historias")).toBe("3744px 0px")
    expect(round("Proyectos")).toBe("")
    place(REST, { x: 0, y: 0 })
    expect(round("Historias")).toBe("")
  })

  it("turns a name to the other side of its star when the edge would cut it, and back", () => {
    const { place, label } = setupMoving()
    place(REST, { x: 252, y: 0 })
    // At once, on the frame that moved it: never a frame with the old side and the new place.
    expect([label("Proyectos").style.left, label("Proyectos").style.right]).toEqual(["auto", "2.75rem"])
    expect(label("Historias").style.left).toBe("")
    place(REST, REST)
    expect([label("Proyectos").style.left, label("Proyectos").style.right]).toEqual(["", ""])
    expect(label("Proyectos").className).toContain("left-11")
  })

  it("lets a name go with the star that leaves, and brings it back whole", () => {
    const { place, label } = setupMoving()
    place(REST, REST)
    expect(label("Escritos").style.opacity).toBe("")
    place({ x: 0, y: -30 }, { x: 0, y: -158 })
    expect(Number(label("Escritos").style.opacity)).toBeLessThan(0.2)
    expect(label("Historias").style.opacity).toBe("")
    place(REST, REST)
    expect(label("Escritos").style.opacity).toBe("")
  })

  it("asks for a star reached with the keyboard to be brought into the view, not for one that was clicked", () => {
    const { onReach, aim } = setupMoving()
    const star = screen.getByRole("button", { name: "Ahora" })
    const matches = vi.spyOn(star, "matches").mockReturnValue(false)
    fireEvent.focus(star)
    expect(onReach).not.toHaveBeenCalled()
    matches.mockReturnValue(true)
    fireEvent.focus(star)
    expect(matches).toHaveBeenLastCalledWith(":focus-visible")
    expect(onReach).toHaveBeenCalledWith(expect.objectContaining({ id: "now" }))
    expect(aim).toHaveBeenCalledTimes(2)
  })
})
