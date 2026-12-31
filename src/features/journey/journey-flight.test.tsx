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
vi.mock("@/features/auth/client/visitor-store", () => ({ signIn: vi.fn(), signUp: vi.fn(), signOut: vi.fn(async () => true) }))
// Who flies the ship is tested on its own (src/features/ship/aboard): here it is a stand-in that says what it was told.
const flight = vi.hoisted(() => ({
  fails: false,
  options: null as null | Record<string, (...a: unknown[]) => unknown>,
  pilot: {
    setView: vi.fn(), setReduced: vi.fn(), setSlow: vi.fn(), setShip: vi.fn(), setPaint: vi.fn(), setAura: vi.fn(), take: vi.fn(), release: vi.fn(), cabin: vi.fn(),
    labelSide: vi.fn(), clearOf: vi.fn(), nearestRock: vi.fn(), dispose: vi.fn(),
  },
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
import { forgetBoardingForTests } from "@/features/ship/aboard/boarding"
import { forgetForTests } from "@/features/ship/remembered"
import { forgetScoreForTests, SCORE_KEY } from "@/features/ship/score/score-store"
import { foldedOffset } from "@/features/sky/world"
import { forgetSeenForTests } from "@/shared/lib/seen"
import { Journey } from "./journey"
import { ORB_EXIT_MS, ORB_WARP_MS } from "./portal-timing"

const APPROVED: Visitor = { status: "approved", username: "ana" }
const [W, H] = [1000, 800]
const TUTORIAL_KEY = "ship-tutorial"

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  forgetSeenForTests()
  forgetForTests()
  forgetBoardingForTests()
  forgetScoreForTests()
  flight.fails = false
  flight.options = null
  for (const spy of Object.values(flight.pilot)) spy.mockReset()
  flight.pilot.labelSide.mockReturnValue("above")
  flight.pilot.take.mockReturnValue(true)
  flight.pilot.clearOf.mockReturnValue(0)
  flight.pilot.nearestRock.mockReturnValue(null)
  vi.stubGlobal("innerWidth", W)
  vi.stubGlobal("innerHeight", H)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(W)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(H)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  forgetScoreForTests()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  track.mockReset()
})

/** In two goes: what the engine starts when it comes, in a task of its own, is in the second. */
const advance = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms / 2))
  await act(() => vi.advanceTimersByTimeAsync(ms / 2))
}
type Props = Partial<Parameters<typeof Journey>[0]>
const journey = (props: Props = {}) => <Journey projects={[PROJECT]} crossed visitor={APPROVED} {...props} />
/** On the sky, for as long as the engine takes to come and a little more. */
async function toSky(props: Props = {}) {
  const view = render(journey(props))
  await advance(0)
  await advance(800)
  return { ...view, update: async (next: Props) => (view.rerender(journey({ ...props, ...next })), advance(800)) }
}
/** The same for someone who knows how to fly it. */
const toKnownSky = (props: Props = {}) => {
  localStorage.setItem(TUTORIAL_KEY, "1")
  return toSky(props)
}
const ship = () => document.querySelector<HTMLButtonElement>(".ship-button")!
const flown = () => ship().getAttribute("aria-label") === "Soltar la nave"
const item = (name: string) => within(screen.getByRole("dialog", { name: "Nave" })).getByRole("button", { name })
const star = (name: string) => screen.getByRole("button", { name })
/** The keyboard gets to something. */
const reach = (el: HTMLElement) => {
  fireEvent.keyDown(document.activeElement!, { key: "Tab", code: "Tab" })
  act(() => el.focus())
  fireEvent.keyUp(el, { key: "Tab", code: "Tab" })
}
const escape = () => act(() => void flight.options!.onLetGo!())
const root = () => document.querySelector<HTMLElement>("[data-ship-ui]")!
const sky = () => document.querySelector<HTMLElement>(".sky")!
const boarded = () => track.mock.calls.filter(([name]) => name === "ship_boarded")
const coarse = () =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("pointer: coarse"), addEventListener() {}, removeEventListener() {} }))

describe("whoever gets to the sky", () => {
  it("has the ship already: with no press, no focus taken and nothing counted as theirs", async () => {
    await toKnownSky()
    expect(flight.pilot.take.mock.calls).toEqual([[true]])
    expect(flown()).toBe(true)
    expect(document.activeElement).toBe(document.body)
    expect(sky().dataset.explorable).toBeUndefined()
    expect(boarded()).toEqual([])
    expect(root().querySelector("[data-greeting]")!.textContent).toBe("Tienes los mandos. Esc suelta la nave.")
  })

  it("has it on every visit", async () => {
    await toKnownSky()
    cleanup()
    await toKnownSky()
    expect(flight.pilot.take).toHaveBeenCalledTimes(2)
  })

  it("not while the portal or the intro is over it, but as soon as it is gone", async () => {
    const { update } = await toKnownSky({ explorable: false })
    await advance(3000)
    expect(flight.pilot.take).not.toHaveBeenCalled()
    await update({ explorable: true })
    expect(flown()).toBe(true)
  })

  it("not in the work, nor where they came to read until they go out to the sky", async () => {
    localStorage.setItem(TUTORIAL_KEY, "1")
    render(<Journey projects={[PROJECT]} mode="work" />)
    await advance(3000)
    cleanup()
    render(journey({ crossed: undefined, openEntry: { facet: "projects", slug: "consola" } }))
    await advance(3000)
    fireEvent.click(star("Proyectos"))
    await advance(1000)
    expect(flight.pilot.take).not.toHaveBeenCalled()
    fireEvent.click(star("Universo"))
    await advance(1000)
    expect(flown()).toBe(true)
  })

  it.each<[string, () => (() => void)]>([
    ["a panel", () => {
      fireEvent.click(star("Inicia sesión para ver los recuerdos"))
      expect(screen.getByRole("dialog")).toBeTruthy()
      return () => fireEvent.click(star("Cerrar"))
    }],
    ["another dialog", () => {
      const dialog = document.createElement("div")
      dialog.setAttribute("role", "dialog")
      document.body.append(dialog)
      return () => dialog.remove()
    }],
    ["a finger that is down", () => {
      fireEvent.pointerDown(sky(), { pointerId: 3, pointerType: "touch", clientX: 300, clientY: 300 })
      return () => fireEvent.pointerUp(sky(), { pointerId: 3, pointerType: "touch", clientX: 300, clientY: 300 })
    }],
    ["the keys that move the sky", () => {
      fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" })
      return () => fireEvent.keyUp(window, { key: "ArrowRight", code: "ArrowRight" })
    }],
  ])("is not interrupted: with %s it waits", async (_what, begin) => {
    localStorage.setItem(TUTORIAL_KEY, "1")
    render(journey({ visitor: { status: "anonymous" } }))
    await advance(0)
    const end = begin()
    await advance(5000)
    expect(flight.options).not.toBeNull()
    expect(flight.pilot.take).not.toHaveBeenCalled()
    end()
    await advance(1000)
    expect(flight.pilot.take.mock.calls).toEqual([[true]])
  })

  it("waits for a notice, and for a ship that cannot be given yet", async () => {
    localStorage.setItem(TUTORIAL_KEY, "1")
    flight.pilot.take.mockReturnValue(false)
    const waiting: Visitor = { status: "pending", username: "ana" }
    render(journey({ visitor: waiting, refreshVisitor: async () => waiting }))
    await advance(1500)
    const tries = flight.pilot.take.mock.calls.length
    expect(tries).toBeGreaterThan(1)
    expect(flown()).toBe(false)
    fireEvent.click(star("Tu cuenta espera aprobación"))
    await advance(0)
    expect(screen.getByRole("status").textContent).toContain("espera aprobación")
    flight.pilot.take.mockReturnValue(true)
    await advance(3000)
    expect(flown()).toBe(false)
    fireEvent.click(star("Cerrar aviso"))
    await advance(500)
    expect(flown()).toBe(true)
  })

  it("without an engine has the sky as ever", async () => {
    flight.fails = true
    await toSky()
    await advance(1500)
    expect(sky().dataset.explorable).toBe("true")
    expect(screen.getByText("Arrastra para explorar")).toBeTruthy()
    expect(document.querySelector("[data-lesson]")).toBeNull()
  })
})

describe("whoever lets go of it", () => {
  const stays = async (update: (next: Props) => Promise<unknown>) => {
    fireEvent.click(star("Ahora"))
    await advance(600)
    fireEvent.click(star("Universo"))
    await advance(3000)
    await update({ explorable: false })
    await update({ explorable: true })
    await advance(3000)
  }

  it.each<[string, () => void]>([["with Escape", escape], ["with a press on it", () => void fireEvent.click(ship())]])("%s has the sky for the rest of the visit, until they choose Pilotar", async (_how, letGo) => {
    const { update } = await toKnownSky()
    letGo()
    expect(flown()).toBe(false)
    expect(sky().dataset.explorable).toBe("true")
    await stays(update)
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    await advance(0)
    expect(flight.pilot.take.mock.lastCall).toEqual([])
    expect(boarded()).toHaveLength(1)
    expect(flown()).toBe(true)
  })

  it("coming back to the page from another one of the site is the same visit", async () => {
    await toKnownSky()
    escape()
    cleanup()
    await toKnownSky()
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
  })

  it("opening its cabin before it is there, and closing it, is not wanting it", async () => {
    localStorage.setItem(TUTORIAL_KEY, "1")
    render(journey())
    await advance(0)
    fireEvent.click(ship())
    await advance(1000)
    fireEvent.click(item("Cerrar"))
    await advance(3000)
    expect(flight.pilot.take).not.toHaveBeenCalled()
    expect(ship().getAttribute("aria-label")).toBe("Abrir la nave")
  })
})

describe("nobody has to fly", () => {
  it("a press on a star opens it as ever; the ship rests in there, and is theirs again in the sky, without saying so twice", async () => {
    await toKnownSky()
    fireEvent.click(star("Historias"))
    expect(screen.getByRole("heading", { name: "Historias" })).toBeTruthy()
    expect(flight.pilot.release).toHaveBeenCalledTimes(1)
    // Let go before it is told of the place, so it does not fly there.
    expect(flight.pilot.release.mock.invocationCallOrder[0]).toBeLessThan(flight.pilot.setView.mock.invocationCallOrder.at(-1)!)
    expect(flown()).toBe(false)
    await advance(2000)
    expect(flight.pilot.take).toHaveBeenCalledTimes(1)
    const greeting = root().querySelector("[data-greeting]")!
    expect(greeting.textContent).toBe("")
    fireEvent.click(star("Universo"))
    await advance(1000)
    expect(flight.pilot.take.mock.calls).toEqual([[true], [true]])
    expect(greeting.textContent).toBe("")
  })

  it("the ship that goes in by itself goes on flying in there", async () => {
    await toKnownSky()
    act(() => void flight.options!.onEntered!("star"))
    fireEvent.click(star("Historias"))
    await advance(1000)
    expect(flight.pilot.release).not.toHaveBeenCalled()
    expect(flown()).toBe(true)
  })

  it("into the memories too, tunnel and all, and back", async () => {
    await toKnownSky()
    act(() => void flight.options!.onEntered!("memories"))
    fireEvent.click(star("Agregar recuerdo"))
    await advance(ORB_WARP_MS + ORB_EXIT_MS + 200)
    expect(flown()).toBe(true)
    fireEvent.click(star("Universo"))
    await advance(3000)
    expect(flown()).toBe(true)
    expect(flight.pilot.release).not.toHaveBeenCalled()
  })

  it("a star it went into and stayed closed does not count for the next one, opened by hand", async () => {
    await toKnownSky({ visitor: { status: "anonymous" } })
    act(() => void flight.options!.onEntered!("memories"))
    fireEvent.click(star("Inicia sesión para ver los recuerdos"))
    fireEvent.click(star("Cerrar"))
    await advance(1000)
    expect(flown()).toBe(true)
    fireEvent.click(star("Historias"))
    expect(flown()).toBe(false)
  })

  it("nor does it rest for whoever chose to pilot it", async () => {
    await toKnownSky()
    fireEvent.click(ship())
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    await advance(0)
    flight.pilot.release.mockClear()
    fireEvent.click(star("Historias"))
    await advance(1000)
    expect(flight.pilot.release).not.toHaveBeenCalled()
  })

  it("a star the keyboard gets to comes into the view, and the ship is theirs again once it is there", async () => {
    await toKnownSky()
    const layer = () => document.querySelector<HTMLElement>("[data-stars]")!.style.transform
    // At rest it can be seen: nothing has to move.
    reach(star("Proyectos"))
    await advance(400)
    expect(flight.pilot.release).not.toHaveBeenCalled()
    act(() => star("Proyectos").blur())
    const pan = (flight.options!.sky as unknown as { pan: { follow(to: { x: number; y: number }): void } }).pan
    act(() => pan.follow({ x: -1440, y: 0 }))
    await advance(100)
    const before = layer()
    reach(star("Proyectos"))
    await advance(100)
    expect(flown()).toBe(false)
    await advance(2500)
    expect(layer()).not.toBe(before)
    expect(flown()).toBe(true)
    expect(document.activeElement).toBe(star("Proyectos"))
  })

  it("the way home of an empty sky takes them there, and gives the ship back", async () => {
    await toKnownSky()
    const pan = (flight.options!.sky as unknown as { pan: { follow(to: { x: number; y: number }): void; offset(): { x: number; y: number } } }).pan
    for (const x of [-1400, -1420, -1440]) {
      act(() => pan.follow({ x, y: 0 }))
      await advance(40)
    }
    await advance(1500)
    fireEvent.click(star("Volver al inicio"), { detail: 1 })
    await advance(4000)
    expect(foldedOffset(pan.offset(), { width: W, height: H })).toEqual({ x: 0, y: 0 })
    expect(flown()).toBe(true)
  })
})

describe("the tutorial", () => {
  const says = () => document.querySelector(".lesson-says")?.textContent ?? null
  const far = () => document.querySelector(".lesson-foot span")?.textContent ?? null
  const read = () => root().querySelector("[data-lesson-says]")!.textContent
  /** The ship flies like this for some seconds. */
  const fly = async (seconds: number, ship: object, helm: object) => {
    for (let t = 0; t < seconds; t += 0.05) {
      await advance(50)
      act(() => void flight.options!.onFlight!({ x: 500, y: 400, vx: 300, vy: 0, speed: 300, boost: 0, angle: 0, ...ship }, helm))
    }
  }
  const rock = (type = "open", at: object = {}) => act(() => void flight.options!.onRock!({ type, id: "a", x: 400, y: 300, radius: 30, ...at }))
  const beat = () => advance(1100)

  it("comes with the first flight and is passed by flying, with the keys", async () => {
    await toSky()
    expect(says()).toContain("W, A, S y D")
    expect(far()).toBe("1 de 5")
    expect(read()).toBe(`Tutorial, 1 de 5. ${says()}`)
    // One voice at a time.
    expect(root().querySelector("[data-greeting]")!.textContent).toBe("")
    fireEvent.keyDown(window, { key: "w", code: "KeyW" })
    expect(document.querySelector("kbd[data-down]")!.textContent).toBe("W")
    fireEvent.keyUp(window, { key: "w", code: "KeyW" })
    await fly(1, {}, { thrust: 1, turn: 0 })
    expect(far()).toBe("1 de 5")
    await fly(0.5, { angle: 0.4 }, { thrust: 0, turn: 1 })
    await fly(0.5, { angle: 0.8 }, { thrust: 0, turn: 1 })
    expect(says()).toBe("Eso es.")
    await beat()
    expect([says()!.slice(0, 7), far()]).toEqual(["Acelera", "2 de 5"])
    await fly(0.8, { boost: 1, speed: 600 }, { thrust: 1, turn: 0, boost: true })
    await beat()
    expect([says()!.slice(0, 7), far()]).toEqual(["Derrapa", "3 de 5"])
    await fly(0.6, {}, { thrust: 1, turn: 1, drift: true })
    await beat()
    expect(says()).toContain("roca")
    rock("crack")
    await beat()
    expect(far()).toBe("4 de 5")
    rock()
    expect(says()).toBe("¡Rota!")
    await beat()
    expect(says()).toContain("estrella")
    expect(localStorage.getItem(TUTORIAL_KEY)).toBeNull()
    act(() => void flight.options!.onEntered!("star"))
    fireEvent.click(star("Historias"))
    await advance(500)
    expect(says()).toBeNull()
    expect(localStorage.getItem(TUTORIAL_KEY)).not.toBeNull()
    fireEvent.click(star("Universo"))
    await advance(500)
    expect(says()).toBe("Toca la nave para soltarla, y otra vez para cambiarla o repetir el tutorial.")
    await advance(9000)
    expect(says()).toBeNull()
  })

  it("and with a finger, in its own words", async () => {
    coarse()
    await toSky()
    expect(says()).toBe("Arrastra el dedo para volar.")
    expect(document.querySelector("kbd")).toBeNull()
    await fly(1, {}, { thrust: 1, turn: 0, way: 0 })
    await beat()
    expect(says()).toBe("Estira más el dedo para acelerar.")
    await fly(0.8, { boost: 1 }, { thrust: 1, turn: 0, way: 0, boost: true })
    await beat()
    expect(says()).toContain("derrapa")
    await fly(0.4, { boost: 1, angle: 1.4 }, { thrust: 1, turn: 0, way: 2, boost: true })
    await beat()
    expect(says()).toBe("Rompe una roca: tócala hasta que se abra.")
    rock("split")
    await beat()
    expect(says()).toBe("Entra en una estrella: quédate encima.")
    // Someone sits at a keyboard after all.
    fireEvent.keyDown(window, { key: "w", code: "KeyW" })
    expect(says()).toContain("pulsa Enter")
  })

  it("Saltar ends it for good, and the ship is still theirs", async () => {
    await toSky()
    fireEvent.click(star("Saltar"))
    expect(says()).toBeNull()
    expect(flown()).toBe(true)
    expect(localStorage.getItem(TUTORIAL_KEY)).not.toBeNull()
    cleanup()
    await toSky()
    expect(flown()).toBe(true)
    expect(says()).toBeNull()
  })

  it("Escape skips it first, and lets go of the ship the next time", async () => {
    await toSky()
    escape()
    expect(says()).toBeNull()
    expect(flown()).toBe(true)
    escape()
    expect(flown()).toBe(false)
  })

  it("the keyboard goes from its button to the ship when it ends", async () => {
    await toSky()
    reach(star("Saltar"))
    fireEvent.click(star("Saltar"), { detail: 0 })
    expect(document.activeElement).toBe(ship())
  })

  it("is for whoever knew the old controls too, once", async () => {
    localStorage.setItem("ship-flown-2", "1")
    localStorage.setItem("ship-met", "1")
    await toSky()
    expect(far()).toBe("1 de 5")
  })

  it("waits in a place, under the intro and while the ship is let go, and goes on where it was", async () => {
    const { update } = await toSky()
    await fly(1, {}, { thrust: 1, turn: 0.1 })
    await fly(0.2, { angle: 1 }, { thrust: 1, turn: 1 })
    await beat()
    expect(far()).toBe("2 de 5")
    fireEvent.click(star("Ahora"))
    await advance(800)
    expect(document.querySelector("[data-lesson]")).toBeNull()
    fireEvent.click(star("Universo"))
    await advance(1000)
    expect(far()).toBe("2 de 5")
    await update({ explorable: false })
    expect(document.querySelector("[data-lesson]")).toBeNull()
    await update({ explorable: true })
    expect(far()).toBe("2 de 5")
    fireEvent.click(ship())
    expect(document.querySelector("[data-lesson]")).toBeNull()
    fireEvent.click(ship())
    fireEvent.click(item("Pilotar"))
    await advance(0)
    expect(far()).toBe("2 de 5")
    // A star was entered already: it is not asked for.
    await fly(0.8, { boost: 1 }, { thrust: 1, turn: 0, boost: true })
    await beat()
    await fly(0.6, {}, { thrust: 1, turn: 1, drift: true })
    await beat()
    rock()
    await beat()
    expect(says()).toContain("Toca la nave")
  })

  it("is repeated from the cabin, in the sky only", async () => {
    await toKnownSky()
    expect(says()).toBeNull()
    fireEvent.click(ship())
    fireEvent.click(ship())
    fireEvent.click(item("Repetir tutorial"))
    await advance(0)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(flown()).toBe(true)
    expect(far()).toBe("1 de 5")
    fireEvent.click(star("Saltar"))
    fireEvent.click(ship())
    fireEvent.click(star("Ahora"))
    await advance(500)
    fireEvent.click(ship())
    expect(within(screen.getByRole("dialog", { name: "Nave" })).queryByRole("button", { name: "Repetir tutorial" })).toBeNull()
  })

  it("is alone: no other word about the sky or the ship comes with it, and they come after, one by one", async () => {
    await toSky()
    await advance(15_000)
    expect(says()).not.toBeNull()
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
    expect(screen.queryByText("Toca la nave")).toBeNull()
    escape()
    await advance(5000)
    expect(screen.queryByText("Arrastra para explorar")).toBeNull()
    escape()
    await advance(1600)
    expect(screen.getByText("Arrastra para explorar")).toBeTruthy()
    expect(screen.queryByText("Toca la nave")).toBeNull()
    await advance(7000)
    await advance(300)
    await advance(2800)
    expect(screen.getByText("Toca la nave")).toBeTruthy()
  })
})

describe("the count of the rocks", () => {
  const open = (x = 400, y = 300) => act(() => void flight.options!.onRock!({ type: "open", id: "a", x, y, radius: 30 }))
  const hud = () => document.querySelector(".score")

  it("is not there at zero, nor for a rock that has only cracked or split", async () => {
    await toKnownSky()
    act(() => void flight.options!.onRock!({ type: "crack", id: "a", x: 1, y: 1, radius: 9 }))
    act(() => void flight.options!.onRock!({ type: "split", id: "a", x: 1, y: 1, radius: 9 }))
    expect(hud()).toBeNull()
    expect(localStorage.getItem(SCORE_KEY)).toBeNull()
  })

  it("grows with each rock, shows the streak where it opened, and remembers", async () => {
    await toKnownSky()
    open()
    expect(hud()!.textContent).toBe("1 roca")
    expect(document.querySelector(".score-pop")).toBeNull()
    await advance(2000)
    open(600, 500)
    expect(document.querySelector(".score-pop b")!.textContent).toBe("x2")
    await advance(1200)
    expect(document.querySelector(".score-pop")).toBeNull()
    open()
    expect(root().textContent).toContain("Nueva mejor racha: 3.")
    expect(JSON.parse(localStorage.getItem(SCORE_KEY)!)).toMatchObject({ total: 3, best: 3, streak: 3 })
    cleanup()
    forgetScoreForTests()
    await toKnownSky()
    expect(hud()!.textContent).toContain("3 rocas")
  })

  it("is only over the sky and while the ship is flown", async () => {
    localStorage.setItem(SCORE_KEY, JSON.stringify({ total: 9, best: 2, streak: 0, last: 0 }))
    const { update } = await toKnownSky()
    expect(hud()).not.toBeNull()
    act(() => void flight.options!.onEntered!("star"))
    fireEvent.click(star("Ahora"))
    expect(hud()).toBeNull()
    fireEvent.click(star("Universo"))
    await advance(1000)
    expect(hud()).not.toBeNull()
    await update({ explorable: false })
    expect(hud()).toBeNull()
    await update({ explorable: true })
    escape()
    expect(hud()).toBeNull()
  })
})

describe("someone who points at the ship", () => {
  const label = () => document.querySelector<HTMLElement>(".ship-name")
  const over = (type: "pointerEnter" | "pointerMove" | "pointerLeave", pointerType = "mouse") => fireEvent[type](ship(), { pointerType, clientX: 500, clientY: 400 })
  const rests = async () => {
    await toKnownSky()
    escape()
    localStorage.setItem("ship-met", "1")
  }

  it("is told at once what a press does, beside it, and by nothing else", async () => {
    await rests()
    expect(label()).toBeNull()
    flight.pilot.labelSide.mockReturnValue("left")
    over("pointerEnter")
    expect(label()!.textContent).toBe("Abrir la nave")
    expect(label()!.dataset.side).toBe("left")
    expect(ship().dataset.over).toBe("")
    expect(flight.pilot.labelSide).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), true)
    // The button says it itself to who does not see it, and the reticle does not repeat it.
    expect(label()!.getAttribute("aria-hidden")).toBe("true")
    expect(ship().getAttribute("aria-label")).toBe("Abrir la nave")
    expect(ship().dataset.cursorLabel).toBeUndefined()
    expect(ship().dataset.cursorBare).toBe("")
    // It goes to another side if this one is taken meanwhile.
    flight.pilot.labelSide.mockReturnValue("below")
    await advance(500)
    expect(label()!.dataset.side).toBe("below")
    over("pointerLeave")
    expect(label()).toBeNull()
    expect(ship().dataset.over).toBeUndefined()
  })

  it("not with a finger, and with the keyboard as with a mouse", async () => {
    await rests()
    over("pointerEnter", "touch")
    expect(label()).toBeNull()
    reach(ship())
    expect(label()!.textContent).toBe("Abrir la nave")
    act(() => ship().blur())
    expect(label()).toBeNull()
  })

  it("flown it says that a press lets go of it, when the mouse moves over it and not when it flies under the mouse", async () => {
    await toKnownSky()
    over("pointerEnter")
    expect(label()).toBeNull()
    over("pointerMove")
    expect(label()!.textContent).toBe("Soltar la nave")
    fireEvent.click(ship())
    expect(label()!.textContent).toBe("Abrir la nave")
    fireEvent.click(ship())
    expect(label()).toBeNull()
  })

  it("the first hint and the name are never both there", async () => {
    await toKnownSky()
    localStorage.setItem("sky-explored", "1")
    escape()
    await advance(6000)
    expect(screen.getByText("Toca la nave")).toBeTruthy()
    over("pointerEnter")
    expect(label()).toBeTruthy()
    expect(screen.queryByText("Toca la nave")).toBeNull()
  })

  it("while its name is written where it will be, nothing says it again", async () => {
    render(journey())
    await advance(0)
    over("pointerEnter")
    expect(label()).toBeNull()
    expect(ship().textContent).toBe("Menú")
  })
})

describe("a press on the ship while it is over a star", () => {
  it("is for the star, in the sky, flown or not", async () => {
    await toKnownSky()
    document.elementsFromPoint = () => [ship(), star("Escritos")]
    fireEvent.click(ship(), { detail: 1, clientX: 500, clientY: 300 })
    expect(screen.getByRole("heading", { name: "Escritos" })).toBeTruthy()
    Reflect.deleteProperty(document, "elementsFromPoint")
  })
})
