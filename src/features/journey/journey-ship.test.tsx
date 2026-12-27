import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/features/memories/actions", () => ({
  listMemories: async () => ({ ok: true, memories: [] }), prepareUpload: vi.fn(), createMemory: vi.fn(), suggestPlace: vi.fn(), resolveMapsLink: vi.fn(),
}))
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))
vi.mock("@/features/content/reader/ask", () => ({
  askForEntries: async () => ({ ok: true, entries: [] }),
  askForEntry: async () => ({ ok: true, entry: null }),
}))
const signOut = vi.fn<() => Promise<boolean>>()
vi.mock("@/features/auth/client/visitor-store", () => ({ signIn: vi.fn(), signUp: vi.fn(), signOut: () => signOut() }))
// Who flies the ship is tested on its own (src/features/ship/aboard): here it is a stand-in that says what it was told.
const flight = vi.hoisted(() => ({
  fails: false,
  options: null as null | Record<string, (...a: unknown[]) => unknown>,
  pilot: { setView: vi.fn(), setReduced: vi.fn(), setSlow: vi.fn(), setShip: vi.fn(), take: vi.fn(), release: vi.fn(), ring: vi.fn(), labelSide: vi.fn(), dispose: vi.fn() },
}))
vi.mock("@/features/ship/aboard/launch", () => ({
  launch: (options: never) => {
    if (flight.fails) throw new Error("no engine")
    flight.options = options
    return flight.pilot
  },
}))

import type { Visitor } from "@/features/auth"
import { PROJECT } from "@/features/projects/project-fixture"
import type { ShipTarget, ShipView } from "@/features/ship"
import { followsMouse, forgetForTests, soundOn } from "@/features/ship/remembered"
import { forgetSeenForTests } from "@/shared/lib/seen"
import { Journey } from "./journey"
import { ORB_EXIT_MS, ORB_WARP_MS } from "./portal-timing"

const ANON: Visitor = { status: "anonymous" }
const APPROVED: Visitor = { status: "approved", username: "ana" }
const OWNER: Visitor = { status: "approved", username: "patricio", isOwner: true }
const [W, H] = [1000, 800]

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  forgetSeenForTests()
  forgetForTests()
  flight.fails = false
  flight.options = null
  for (const spy of Object.values(flight.pilot)) spy.mockReset()
  flight.pilot.ring.mockImplementation((size) => (size ? { x: 500, y: 400 } : null))
  flight.pilot.labelSide.mockReturnValue("above")
  flight.pilot.take.mockReturnValue(true)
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
  signOut.mockReset()
})

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
type Props = Partial<Parameters<typeof Journey>[0]>
const journey = (props: Props = {}) => <Journey projects={[PROJECT]} crossed visitor={APPROVED} {...props} />
/** On the sky, with the engine there. */
async function toSky(props: Props = {}) {
  const view = render(journey(props))
  await advance(0)
  await advance(600)
  return { ...view, update: async (next: Props) => (view.rerender(journey({ ...props, ...next })), advance(0)) }
}
const ship = () => screen.getByRole("button", { name: /nave/i })
const items = () => screen.queryAllByRole("menuitem").map((el) => el.textContent)
const item = (name: string) => screen.getByRole("menuitem", { name })
const press = (code: string) => fireEvent.keyDown(document.activeElement!, { key: code, code })
const root = () => document.querySelector<HTMLElement>("[data-ship-ui]")!
const lastView = () => flight.pilot.setView.mock.lastCall![0] as ShipView

describe("the corners of the sky", () => {
  it("are empty: one real heading for who cannot see it, one ship, and nothing else that is not a star", async () => {
    await toSky({ onReplayIntro: vi.fn() })
    const headings = screen.getAllByRole("heading", { level: 1 })
    expect(headings.map((h) => [h.textContent, h.className])).toEqual([["patriciopastor", "sr-only"]])
    const main = document.querySelector("main")!
    expect(within(main).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Historias", "Escritos", "Proyectos", "Ahora", "Agregar recuerdo", "Nave",
    ])
    expect(screen.queryByText(/sesión|@ana|Ver intro/)).toBeNull()
  })
})

describe("the ring", () => {
  it.each<[string, Visitor, string | null, string[]]>([
    ["nobody", ANON, "De incógnito", ["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Iniciar sesión"]],
    ["an approved visitor", APPROVED, "@ana", ["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Cerrar sesión"]],
    ["one waiting", { status: "pending", username: "ana" }, "@ana", ["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Cerrar sesión"]],
    ["the owner", OWNER, "@patricio", ["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Cerrar sesión", "Escribir"]],
    ["a session still unknown", { status: "loading" }, "", ["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no"]],
  ])("holds what %s can do", async (_who, visitor, who, expected) => {
    await toSky({ visitor, onReplayIntro: vi.fn() })
    fireEvent.click(ship())
    expect(items()).toEqual(expected)
    expect(document.getElementById("ship-who")!.textContent).toBe(who)
  })

  it("says Escribir once: in a star's place the bar has it", async () => {
    await toSky({ visitor: OWNER })
    fireEvent.click(ship())
    expect(item("Escribir").getAttribute("href")).toBe("/estudio")
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    fireEvent.click(ship())
    expect(screen.queryByRole("menuitem", { name: "Escribir" })).toBeNull()
    expect(screen.getByRole("link", { name: "Escribir" })).toBeTruthy()
  })

  it("is a menu: it opens on its first action, the arrows go round it, and Escape gives the focus back to the ship", async () => {
    await toSky()
    ship().focus()
    expect(ship().getAttribute("aria-haspopup")).toBe("menu")
    expect(ship().getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(ship())
    expect(ship().getAttribute("aria-expanded")).toBe("true")
    expect(document.activeElement).toBe(item("Pilotar"))
    press("ArrowDown")
    expect(document.activeElement).toBe(item("Cambiar nave"))
    press("ArrowUp")
    press("ArrowUp")
    expect(document.activeElement).toBe(item("Cerrar sesión"))
    press("ArrowRight")
    expect(document.activeElement).toBe(item("Pilotar"))
    press("End")
    expect(document.activeElement).toBe(item("Cerrar sesión"))
    press("Escape")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(ship())
    expect(flight.pilot.ring).toHaveBeenLastCalledWith(null)
  })

  it.each<[string, Visitor]>([["a visitor", APPROVED], ["the owner, who had one more", OWNER]])("keeps the keyboard where it was when signing out turns into signing in, for %s", async (_who, visitor) => {
    signOut.mockResolvedValue(true)
    const { update } = await toSky({ visitor })
    fireEvent.click(ship())
    item("Cerrar sesión").focus()
    fireEvent.click(item("Cerrar sesión"))
    await update({ visitor: ANON })
    expect(document.activeElement).toBe(item("Iniciar sesión"))
    press("ArrowUp")
    expect(document.activeElement).toBe(item("Seguir el mouse: no"))
    press("ArrowDown")
    press("Escape")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(ship())
  })

  it("keeps clear of a notch, by the insets the page gives it", async () => {
    const real = window.getComputedStyle
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      if (el !== root()) return real(el, pseudo)
      return { scrollPaddingTop: "59px", scrollPaddingRight: "0px", scrollPaddingBottom: "34px", scrollPaddingLeft: "70px" } as CSSStyleDeclaration
    })
    flight.fails = true
    await toSky()
    fireEvent.click(ship())
    const ring = document.querySelector<HTMLElement>(".ship-ring")!.style
    expect(parseFloat(ring.left)).toBeGreaterThanOrEqual(70)
    expect(parseFloat(ring.top)).toBeGreaterThanOrEqual(59)
    expect(parseFloat(ring.top) + parseFloat(ring.height)).toBeLessThanOrEqual(H - 34)
  })

  it("closes with a press outside, with Tab, and when another screen opens", async () => {
    await toSky()
    fireEvent.click(ship())
    fireEvent.pointerDown(document.querySelector(".sky")!)
    expect(screen.queryByRole("menu")).toBeNull()
    fireEvent.click(ship())
    press("Tab")
    expect(screen.queryByRole("menu")).toBeNull()
    fireEvent.click(ship())
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("gives the focus back to the ship when the sign-in panel it opened closes", async () => {
    await toSky({ visitor: ANON })
    fireEvent.click(ship())
    fireEvent.click(item("Iniciar sesión"))
    expect(screen.getByRole("dialog")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await advance(500)
    expect(document.activeElement).toBe(ship())
  })

  it("the sound says how it is, changes in place and is remembered", async () => {
    await toSky()
    fireEvent.click(ship())
    fireEvent.click(item("Sonido: sí"))
    expect(item("Sonido: no")).toBeTruthy()
    expect(soundOn()).toBe(false)
    fireEvent.click(item("Sonido: no"))
    expect(soundOn()).toBe(true)
  })

  it("the mouse leads the ship only if that is turned on here, and where there is a mouse", async () => {
    await toSky()
    fireEvent.click(ship())
    fireEvent.click(item("Seguir el mouse: no"))
    expect(item("Seguir el mouse: sí")).toBeTruthy()
    expect(followsMouse()).toBe(true)
    expect(flight.options!.followsMouse!()).toBe(true)
    fireEvent.click(item("Seguir el mouse: sí"))
    expect(flight.options!.followsMouse!()).toBe(false)
    cleanup()
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("pointer: coarse"), addEventListener() {}, removeEventListener() {} }))
    await toSky()
    fireEvent.click(ship())
    expect(screen.queryByRole("menuitem", { name: /mouse/ })).toBeNull()
  })

  it("opens the hangar, whose choice reaches the ship, and gives the focus back", async () => {
    await toSky()
    fireEvent.click(ship())
    fireEvent.click(item("Cambiar nave"))
    await vi.waitFor(() => expect(screen.getAllByRole("radio")).toHaveLength(4))
    fireEvent.click(screen.getByRole("radio", { name: "Aro" }))
    expect(flight.pilot.setShip).toHaveBeenCalledWith("aro")
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await advance(500)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(ship())
  })
})

describe("taking the controls", () => {
  const board = async () => {
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    await advance(0)
  }

  it("only happens from the ring or with a double click, and is measured with nothing else", async () => {
    await toSky()
    fireEvent.pointerMove(document.querySelector(".sky")!, { clientX: 300, clientY: 300 })
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" })
    expect(flight.pilot.take).not.toHaveBeenCalled()
    await board()
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(ship())
    expect(track.mock.calls.filter(([name]) => name === "ship_boarded")).toEqual([["ship_boarded"]])
    fireEvent.click(ship())
    expect(flight.pilot.release).toHaveBeenCalledTimes(1)
    fireEvent.doubleClick(ship())
    await advance(0)
    expect(flight.pilot.take).toHaveBeenCalledTimes(2)
  })

  it("a double click that lets go does not take them again", async () => {
    await toSky()
    await board()
    // As a browser tells it.
    fireEvent.click(ship(), { detail: 1 })
    fireEvent.click(ship(), { detail: 2 })
    fireEvent.doubleClick(ship(), { detail: 2 })
    await advance(0)
    expect(flight.pilot.release).toHaveBeenCalledTimes(1)
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    expect(ship().getAttribute("aria-label")).toBe("Nave")
    expect(screen.queryByRole("menu")).toBeNull()
    // The next one is another.
    fireEvent.click(ship(), { detail: 1 })
    expect(items()).toContain("Pilotar")
    fireEvent.click(ship(), { detail: 2 })
    fireEvent.doubleClick(ship(), { detail: 2 })
    await advance(0)
    expect(flight.pilot.take).toHaveBeenCalledTimes(2)
  })

  it("does not say they are taken when the ship could not be", async () => {
    await toSky()
    flight.pilot.take.mockReturnValue(false)
    await board()
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    expect(ship().getAttribute("aria-label")).toBe("Nave")
    expect(document.querySelector<HTMLElement>(".sky")!.dataset.explorable).toBe("true")
    expect(track.mock.calls.filter(([name]) => name === "ship_boarded")).toEqual([])
  })

  it("a sign-out that fails in flight says so there, once", async () => {
    let answer!: (done: boolean) => void
    signOut.mockReturnValue(new Promise((r) => (answer = r)))
    await toSky()
    fireEvent.click(ship())
    fireEvent.click(item("Cerrar sesión"))
    fireEvent.click(item("Pilotar"))
    await advance(0)
    expect(screen.queryByRole("alert")).toBeNull()
    await act(async () => answer(false))
    expect(screen.queryByRole("menu")).toBeNull()
    expect(screen.getByRole("alert").textContent).toBe("No se cerró la sesión. Suelta la nave y vuelve a probar.")
    await advance(10_000)
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.click(ship())
    fireEvent.click(ship())
    expect(screen.getByRole("alert").textContent).toBe("No se cerró la sesión.")
    expect(item("Reintentar")).toBeTruthy()
    // Said already: it does not follow them out of the ring.
    press("Escape")
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("turns the drag and the arrows of the sky off, and letting go gives them back", async () => {
    await toSky()
    const sky = document.querySelector<HTMLElement>(".sky")!
    const panned = () => document.querySelector<HTMLElement>("[data-stars]")!.style.transform
    expect(sky.dataset.explorable).toBe("true")
    await board()
    expect(sky.dataset.explorable).toBeUndefined()
    const rest = panned()
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" })
    await advance(600)
    expect(panned()).toBe(rest)
    act(() => void flight.options!.onLetGo!())
    expect(flight.pilot.release).toHaveBeenCalled()
    expect(sky.dataset.explorable).toBe("true")
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" })
    await advance(600)
    expect(panned()).not.toBe(rest)
  })

  it("explains itself the first time only, in one line", async () => {
    await toSky()
    await board()
    const help = () => document.querySelector(".ship-help")
    expect(help()!.textContent).toBe("Flechas o WASD para volar. Espacio dispara, Enter entra, Esc la suelta.")
    fireEvent.click(ship())
    expect(help()).toBeNull()
    await board()
    expect(help()).toBeNull()
  })

  it("says it for a finger where there is no mouse", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("pointer: coarse"), addEventListener() {}, removeEventListener() {} }))
    await toSky()
    await board()
    expect(document.querySelector(".ship-help")!.textContent).toBe("Mantén el dedo para guiarla. Un toque en el cielo dispara, y en la nave la suelta.")
  })

  it("draws a portal beside the way back, at every level, only while flying", async () => {
    await toSky({ published: { projects: [] } })
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    const portal = () => document.querySelector("[data-ship-back] [data-ship-portal]")
    expect(portal()).toBeNull()
    await board()
    expect(portal()).not.toBeNull()
    expect(portal()!.closest("[aria-hidden]")).not.toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await advance(0)
    expect(portal()).not.toBeNull()
    act(() => void flight.options!.onLetGo!())
    expect(portal()).toBeNull()
  })

  it("lights the star it is near, and says its name to who cannot see it", async () => {
    await toSky()
    await board()
    act(() => void flight.options!.onNear!("projects", "Proyectos"))
    expect(within(screen.getByRole("button", { name: "Proyectos" })).getByText("Proyectos").style.color).not.toBe("")
    expect(root().querySelector("[aria-live]")!.textContent).toContain("Proyectos")
    act(() => void flight.options!.onNear!(null, null))
    expect(within(screen.getByRole("button", { name: "Proyectos" })).getByText("Proyectos").style.color).toBe("")
  })
})

describe("where the ship is", () => {
  const targets = () => (flight.options!.sky as unknown as { targets(): ShipTarget[] }).targets()

  it("knows where the four stars and the memory star are on the screen, also in a sky that was moved", async () => {
    await toSky()
    expect(targets().map((t) => t.id)).toEqual(["stories", "writing", "projects", "now", "memory-orb"])
    const before = targets().find((t) => t.id === "projects")!.box
    expect([before.left, Math.round(before.top)]).toEqual([750, 440])
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" })
    await advance(600)
    expect(targets().find((t) => t.id === "projects")!.box.left).toBeCloseTo(before.left - 80, 0)
  })

  it("knows what rings when a shot reaches it, planet and all, and where", async () => {
    await toSky()
    const { bells } = flight.options!.sky as unknown as { bells(): { id: string; x: number; y: number; radius: number }[] }
    const [stars, planet] = [bells().slice(0, 4), bells().find((b) => b.id === "planet")!]
    expect(bells().map((b) => b.id)).toEqual(["stories", "writing", "projects", "now", "memory-orb", "planet"])
    expect(stars.map((b) => Math.round(b.x))).toEqual(targets().slice(0, 4).map((t) => Math.round(t.box.left)))
    expect(stars.every((b) => b.radius < 34)).toBe(true)
    expect([Math.round(planet.x), Math.round(planet.y), Math.round(planet.radius)]).toEqual([870, 640, 56])
  })

  it("is told every screen, and what covers it", async () => {
    const { update } = await toSky({ onReplayIntro: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(lastView()).toEqual({ id: "place now", kind: "place", star: "now", covered: false })
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(lastView()).toMatchObject({ id: "sky", kind: "sky", covered: false })
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    expect(lastView()).toMatchObject({ covered: true, star: "memory-orb" })
    expect(root().hasAttribute("inert")).toBe(true)
    await advance(ORB_WARP_MS + ORB_EXIT_MS + 100)
    expect(lastView()).toMatchObject({ id: "memories", kind: "memories", star: "memory-orb", covered: false })
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(lastView()).toMatchObject({ covered: true })
    await advance(2000)
    // The intro, over the sky.
    await update({ explorable: false })
    expect(lastView()).toMatchObject({ id: "sky", covered: true })
  })

  it("has the keyboard back after the intro, if it was on it", async () => {
    const { update } = await toSky({ onReplayIntro: vi.fn() })
    fireEvent.click(ship())
    fireEvent.click(item("Ver intro"))
    expect(document.activeElement).toBe(ship())
    await update({ explorable: false })
    act(() => (document.activeElement as HTMLElement).blur())
    await update({ explorable: true })
    expect(document.activeElement).toBe(ship())
  })

  it("does not come with the first load: only once the sky is there and nothing covers it", async () => {
    const view = render(journey({ crossed: false, explorable: false }))
    await advance(5000)
    expect(document.querySelector("[data-ship-ui]")).toBeNull()
    view.rerender(journey({ crossed: true, explorable: false }))
    await advance(5000)
    expect(flight.options).toBeNull()
    view.rerender(journey({ crossed: true, explorable: true }))
    await advance(600)
    expect(flight.options).not.toBeNull()
  })

  it("is not in the work, nor where someone came to read, until they go out to the sky", async () => {
    render(<Journey projects={[PROJECT]} mode="work" />)
    await advance(1000)
    expect(document.querySelector("[data-ship-ui]")).toBeNull()
    cleanup()
    render(journey({ crossed: undefined, openEntry: { facet: "projects", slug: "consola" } }))
    await advance(1000)
    expect(document.querySelector("[data-ship-ui]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(document.querySelector("[data-ship-ui]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(ship()).toBeTruthy()
  })

  it("comes after the stars and what a screen is for, in the tab order", async () => {
    await toSky()
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(screen.getByRole("button", { name: "Agregar recuerdo" }), ship())).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(after(screen.getByRole("button", { name: "Universo" }), ship())).toBe(true)
    expect(after(screen.getByRole("button", { name: /Consola de prueba/ }), ship())).toBe(true)
  })

  it("leaves with the page", async () => {
    await toSky()
    cleanup()
    expect(flight.pilot.dispose).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("while the ship is on its way", () => {
  /** On the sky, before the browser has had time to bring the engine. */
  const early = async (props: Props = {}) => {
    render(journey(props))
    await advance(0)
    expect(root().dataset.engine).toBe("waiting")
  }

  it("the menu is a word, and everything in it that is not flying works", async () => {
    const onReplayIntro = vi.fn()
    await early({ visitor: ANON, onReplayIntro })
    expect(ship().textContent).toBe("Menú")
    expect(ship().getAttribute("aria-label")).toContain("Menú")
    fireEvent.click(ship())
    expect(items()).toEqual(["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Iniciar sesión"])
    fireEvent.click(item("Ver intro"))
    expect(onReplayIntro).toHaveBeenCalledTimes(1)
    fireEvent.click(ship())
    fireEvent.click(item("Iniciar sesión"))
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(flight.options).toBeNull()
  })

  it("the ship is told where the word was, and comes into the ring if it is open", async () => {
    await early()
    const [, x, y] = /translate3d\((\d+)px, (\d+)px/.exec(document.querySelector<HTMLElement>(".ship-mover")!.style.transform)!
    fireEvent.click(ship())
    const { left, top, width } = document.querySelector<HTMLElement>(".ship-ring")!.style
    await advance(600)
    expect(root().dataset.engine).toBe("ready")
    const start = (flight.options as unknown as { start: { x: number; y: number } }).start
    expect(start.x).toBeCloseTo(parseFloat(left) + parseFloat(width) / 2)
    expect(flight.pilot.ring).toHaveBeenCalledTimes(1)
    expect(flight.pilot.ring.mock.lastCall![0]).toMatchObject({ width: parseFloat(width) })
    expect(document.querySelector<HTMLElement>(".ship-ring")!.style.top).toBe(top)
    cleanup()
    flight.pilot.ring.mockClear()
    await toSky()
    const alone = (flight.options as unknown as { start: { x: number; y: number } }).start
    expect([Math.round(alone.x), Math.round(alone.y)]).toEqual([Number(x), Number(y)])
    expect(flight.pilot.ring).not.toHaveBeenCalled()
  })

  it("Pilotar waits for it, and says so", async () => {
    await early()
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    expect(screen.getByText("Preparando la nave…")).toBeTruthy()
    expect(flight.pilot.take).not.toHaveBeenCalled()
    await advance(0)
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("menu")).toBeNull()
    expect(ship().getAttribute("aria-label")).toBe("Soltar la nave")
  })

  it.each<[string, () => void]>([
    ["the ring closes", () => press("Escape")],
    ["a place opens", () => fireEvent.click(screen.getByRole("button", { name: "Ahora" }))],
    ["a tunnel covers the screen", () => fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))],
  ])("and is forgotten if %s meanwhile", async (_what, leave) => {
    await early()
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    leave()
    await advance(0)
    await advance(1000)
    expect(flight.options).not.toBeNull()
    expect(flight.pilot.take).not.toHaveBeenCalled()
    expect(document.querySelector("[aria-label='Soltar la nave']")).toBeNull()
  })
})

describe("the name of the ship under the reticle", () => {
  it("is said once: not while it is written there", async () => {
    render(journey())
    await advance(0)
    expect(ship().textContent).toBe("Menú")
    expect(ship().dataset.cursorLabel).toBeUndefined()
    expect(ship().dataset.cursorBare).toBeUndefined()
    await advance(600)
    expect(ship().dataset.cursorLabel).toBe("Nave")
    expect(ship().dataset.cursorBare).toBe("")
  })
})

describe("the wheel", () => {
  it("does not move the sky under the hangar", async () => {
    await toSky()
    fireEvent.click(ship())
    fireEvent.click(item("Cambiar nave"))
    await vi.waitFor(() => expect(screen.getAllByRole("radio")).toHaveLength(4))
    const panned = () => document.querySelector<HTMLElement>("[data-stars]")!.style.transform
    const rest = panned()
    const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 60 })
    document.querySelector(".sky")!.dispatchEvent(wheel)
    await advance(600)
    expect(panned()).toBe(rest)
  })
})

describe("without the ship", () => {
  it("when it fails to load, its button is written and every action is still there", async () => {
    flight.fails = true
    const onReplayIntro = vi.fn()
    await toSky({ visitor: ANON, onReplayIntro })
    expect(ship().textContent).toBe("Nave")
    fireEvent.click(ship())
    expect(items()).toEqual(["Pilotar", "Ver intro", "Cambiar nave", "Sonido: sí", "Seguir el mouse: no", "Iniciar sesión"])
    const ring = document.querySelector<HTMLElement>(".ship-ring")!.style
    expect(parseFloat(ring.left)).toBeGreaterThanOrEqual(0)
    expect(parseFloat(ring.left) + parseFloat(ring.width)).toBeLessThanOrEqual(W)
    expect(parseFloat(ring.top) + parseFloat(ring.height)).toBeLessThanOrEqual(H)
    // Asked to fly, it tries again, and says so if it cannot.
    fireEvent.click(item("Pilotar"))
    await advance(0)
    expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar la nave")
    flight.fails = false
    fireEvent.click(item("Pilotar"))
    await advance(0)
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    fireEvent.click(ship())
    fireEvent.click(ship())
    fireEvent.click(item("Ver intro"))
    expect(onReplayIntro).toHaveBeenCalledTimes(1)
  })

  it("every star, the memories and the way back work with a click, as ever", async () => {
    flight.fails = true
    await toSky()
    for (const name of ["Historias", "Escritos", "Proyectos", "Ahora"]) {
      fireEvent.click(screen.getByRole("button", { name }))
      expect(screen.getByRole("heading", { name })).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    }
  })
})

describe("the hint", () => {
  const hint = () => screen.queryByText("Toca la nave")

  it("comes once in a browser's life, after the one about the sky, and goes when the ship is touched", async () => {
    await toSky()
    await advance(1500)
    expect(screen.getByText("Arrastra para explorar")).toBeTruthy()
    await advance(4000)
    expect(hint()).toBeNull()
    await advance(3000)
    await advance(300)
    await advance(2700)
    expect(hint()).toBeTruthy()
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
    fireEvent.click(ship())
    expect(hint()).toBeNull()
    cleanup()
    await toSky()
    await advance(20_000)
    expect(hint()).toBeNull()
  })

  it("waits while there is no room beside the ship", async () => {
    localStorage.setItem("sky-explored", "1")
    flight.pilot.labelSide.mockReturnValue(null)
    await toSky()
    await advance(6000)
    expect(hint()).toBeNull()
    flight.pilot.labelSide.mockReturnValue("left")
    await advance(1000)
    expect(hint()!.dataset.side).toBe("left")
  })
})
