import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/features/memories/actions", () => ({
  listMemories: async () => ({ ok: true, memories: [] }),
  prepareUpload: vi.fn(),
  createMemory: vi.fn(),
  suggestPlace: vi.fn(),
  resolveMapsLink: vi.fn(),
}))
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))
vi.mock("@/features/content/reader/ask", () => ({
  askForEntries: async () => ({ ok: true, entries: [] }),
  askForEntry: async () => ({ ok: true, entry: null }),
}))

import { PROJECT } from "@/features/projects/project-fixture"
import { forgetSeenForTests } from "@/shared/lib/seen"
import { Journey } from "./journey"
import { ORB_EXIT_MS, ORB_RETURN_MS, ORB_WARP_MS } from "./portal-timing"

const W = 1000
const H = 800

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  forgetSeenForTests()
  vi.stubGlobal("innerWidth", W)
  vi.stubGlobal("innerHeight", H)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(W)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(H)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  track.mockReset()
})

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const settle = () => advance(1200)
async function toSky(props: Partial<Parameters<typeof Journey>[0]> = {}) {
  const view = render(<Journey projects={[PROJECT]} crossed visitor={{ status: "approved", username: "ana" }} {...props} />)
  await advance(0)
  return view
}
const skyEl = () => document.querySelector<HTMLElement>(".sky")!
/** Where the stars' layer has been moved to: the pan alone, since a sky with no WebGL has no parallax. */
const panned = () => {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(document.querySelector<HTMLElement>("[data-stars]")?.style.transform ?? "")
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 }
}
const pointer = (x: number, y: number, buttons = 1) => ({ clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", button: 0, buttons })
async function drag(target: Element, dx: number, dy: number) {
  fireEvent.pointerDown(target, pointer(500, 400))
  // The first 10 px only tell a drag from a click.
  await advance(16)
  fireEvent.pointerMove(target, pointer(510, 400))
  await advance(16)
  fireEvent.pointerMove(target, pointer(510 + dx, 400 + dy))
  await advance(200)
  fireEvent.pointerUp(target, pointer(510 + dx, 400 + dy, 0))
}
const star = (name: string) => screen.getByRole("button", { name })
const explored = () => track.mock.calls.filter((c) => c[0] === "sky_explored")

describe("moving the sky", () => {
  it("moves the stars, their names and the memory star together, and stays where it was left", async () => {
    await toSky()
    await drag(skyEl(), 90, -40)
    await settle()
    expect(panned()).toEqual({ x: 90, y: -40 })
    expect(document.querySelector<HTMLElement>("[data-orb-layer]")!.style.transform).toBe("translate(90px, -40px)")
    await advance(5000)
    expect(panned()).toEqual({ x: 90, y: -40 })
  })

  it("still opens a star on a click, and does not open the one a drag began on", async () => {
    await toSky()
    await drag(star("Ahora"), 60, 0)
    fireEvent.click(star("Ahora"), { detail: 1 })
    expect(star("Ahora")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Ahora" })).toBeNull()
    await settle()
    fireEvent.click(star("Ahora"), { detail: 1 })
    expect(screen.getByRole("heading", { name: "Ahora" })).toBeTruthy()
  })

  it("dives into a star where it is on the screen, and comes back to the same view", async () => {
    await toSky()
    await drag(skyEl(), 100, 80)
    await settle()
    fireEvent.click(star("Proyectos"), { detail: 1 })
    // Its place in the sky is 75%, 55% (from the top); the picture was moved 10% both ways.
    expect(skyEl().style.transformOrigin).toBe("85% 65%")
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await settle()
    expect(skyEl().style.transformOrigin).toBe("85% 65%")
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await settle()
    expect(panned()).toEqual({ x: 100, y: 80 })
    expect(skyEl().style.transformOrigin).toBe("85% 65%")
  })

  it("flies to the memories from where their star is on the screen, and comes back to the same view", async () => {
    await toSky()
    const orbAt = () => /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(star("Agregar recuerdo").parentElement!.style.transform)!.slice(1).map(Number)
    await drag(skyEl(), 100, 80)
    await settle()
    const [x, y] = orbAt()
    fireEvent.click(star("Agregar recuerdo"), { detail: 1 })
    const [ox, oy] = skyEl().style.transformOrigin.split(" ").map(parseFloat)
    expect(ox).toBeCloseTo(((x! + 100) / W) * 100, 0)
    expect(oy).toBeCloseTo(((y! + 80) / H) * 100, 0)
    await advance(ORB_WARP_MS + 50)
    await advance(ORB_EXIT_MS + 50)
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await advance(ORB_RETURN_MS + 50)
    await settle()
    expect(panned()).toEqual({ x: 100, y: 80 })
  })

  it("brings a star the keyboard reaches back into the view", async () => {
    await toSky()
    await drag(skyEl(), -400, 0)
    await settle()
    expect(panned().x).toBe(-175)
    const historias = star("Historias")
    vi.spyOn(historias, "matches").mockReturnValue(true)
    act(() => historias.focus())
    await settle()
    expect(210 + panned().x).toBeGreaterThanOrEqual(60)
  })

  it("moves with the arrows and goes home with Home", async () => {
    await toSky()
    fireEvent.keyDown(window, { key: "ArrowRight" })
    await settle()
    expect(panned().x).toBeLessThan(0)
    fireEvent.keyDown(window, { key: "Home" })
    await settle()
    expect(panned()).toEqual({ x: 0, y: 0 })
  })

  it("measures the first time only, with nothing about it", async () => {
    await toSky()
    // Two events of one gesture, before anything has had time to render.
    act(() => {
      for (let i = 0; i < 2; i++) skyEl().dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 9 }))
    })
    await settle()
    await drag(skyEl(), 90, 0)
    await settle()
    expect(explored()).toEqual([["sky_explored"]])
  })

  it("under reduced motion is there at once, with no glide", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }))
    await toSky()
    fireEvent.keyDown(window, { key: "ArrowRight" })
    const { x } = panned()
    expect(x).toBeLessThan(-40)
    await settle()
    expect(panned().x).toBe(x)
  })
})

describe("when the sky does not move", () => {
  const push = async () => {
    fireEvent.keyDown(window, { key: "ArrowRight" })
    await drag(skyEl(), 90, 0)
    skyEl().dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 60 }))
    await settle()
  }

  it("behind the portal, or under the intro", async () => {
    const view = await toSky({ explorable: false })
    await push()
    expect(panned()).toEqual({ x: 0, y: 0 })
    expect(skyEl().dataset.explorable).toBeUndefined()
    view.rerender(<Journey projects={[PROJECT]} crossed visitor={{ status: "approved", username: "ana" }} explorable />)
    await push()
    expect(panned().x).not.toBe(0)
    expect(skyEl().dataset.explorable).toBe("true")
  })

  it("inside a star, whose own list keeps the wheel and the keys", async () => {
    await toSky()
    fireEvent.click(star("Ahora"), { detail: 1 })
    await push()
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await settle()
    expect(panned()).toEqual({ x: 0, y: 0 })
    expect(explored()).toEqual([])
  })

  it("with the sign-in panel open", async () => {
    await toSky({ visitor: { status: "anonymous" } })
    fireEvent.click(screen.getByRole("button", { name: /nave/i }))
    fireEvent.click(screen.getByRole("menuitem", { name: "Iniciar sesión" }))
    await push()
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await settle()
    expect(panned()).toEqual({ x: 0, y: 0 })
  })

  it("while it is still zooming in or out", async () => {
    await toSky()
    const phase = (type: string) => {
      const event = new Event(type, { bubbles: true }) as Event & { propertyName: string }
      event.propertyName = "transform"
      act(() => void skyEl().dispatchEvent(event))
    }
    phase("transitionrun")
    await push()
    expect(panned()).toEqual({ x: 0, y: 0 })
    // Turning back in the middle: the new one starts, the old one is cancelled, in either order.
    phase("transitionrun")
    phase("transitioncancel")
    await push()
    expect(panned()).toEqual({ x: 0, y: 0 })
    phase("transitionend")
    await push()
    expect(panned().x).not.toBe(0)
  })

  it("in the work galaxy, which stays as it was: no pan, no hint, nothing taken from the page", async () => {
    render(<Journey projects={[PROJECT]} mode="work" />)
    await push()
    await advance(3000)
    expect(panned()).toEqual({ x: 0, y: 0 })
    expect(skyEl().dataset.explorable).toBeUndefined()
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 60 })
    skyEl().dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
})

describe("the hint", () => {
  it("shows on the sky, goes with the first move and never comes back", async () => {
    await toSky()
    await advance(2000)
    expect(screen.getByText("Arrastra para explorar")).toBeTruthy()
    await drag(skyEl(), 90, 0)
    await settle()
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
    cleanup()
    await toSky()
    await advance(5000)
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
  })
})
