import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/features/memories/actions", () => ({
  listMemories: async () => ({ ok: true, memories: [] }), prepareUpload: vi.fn(), createMemory: vi.fn(), suggestPlace: vi.fn(), resolveMapsLink: vi.fn(),
}))
vi.mock("@/shared/analytics", () => ({ track: vi.fn() }))
vi.mock("@/features/content/reader/ask", () => ({
  askForEntries: async () => ({ ok: true, entries: [] }),
  askForEntry: async () => ({ ok: true, entry: null }),
}))
vi.mock("@/features/ship/aboard/launch", () => ({
  launch: () =>
    new Proxy({}, { get: (_, name) => (name === "take" ? () => true : name === "labelSide" ? () => "above" : name === "clearOf" ? () => 0 : () => null) }),
}))

import { PROJECT } from "@/features/projects/project-fixture"
import { forgetBoardingForTests } from "@/features/ship/aboard/boarding"
import { forgetForTests } from "@/features/ship/remembered"
import { forgetSeenForTests } from "@/shared/lib/seen"
import { Journey } from "./journey"

/** Every rule of the site's stylesheet, in order, whatever it is nested in. */
const RULES = [...readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)]
  .map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }))
const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector)
  } catch {
    return false
  }
}
/** Good enough for these: classes, attributes and pseudo-classes weigh the same, and tags break a tie. */
const weight = (selector: string) => (selector.match(/[.[]|:is\(/g)?.length ?? 0) * 10 + (selector.match(/(^|[\s,(])[a-z]+/g)?.length ? 1 : 0)
/** What the stylesheet says of a property on an element itself: null when nothing does. */
function own(el: Element, property: string): string | null {
  let best: { value: string; weight: number } | null = null
  for (const { selector, body } of RULES) {
    const value = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+)`).exec(body)?.[1]?.trim()
    if (!value || !matches(el, selector)) continue
    const heavy = Math.max(...selector.split(/,(?![^(]*\))/).filter((part) => matches(el, part.trim())).map((part) => weight(part)))
    if (!best || heavy >= best.weight) best = { value, weight: heavy }
  }
  return best && best.value
}
/** The same with what it takes from what it is in, as a browser does for these. */
function said(el: Element | null, property: string): string | null {
  for (let at = el; at; at = at.parentElement) {
    const value = own(at, property)
    if (value) return value
  }
  return null
}
const SELECT = ["user-select", "-webkit-user-select"]
const nothingToTake = (el: Element) => {
  for (const property of [...SELECT, "-webkit-touch-callout"]) expect(said(el, property), `${property} of ${el.outerHTML.slice(0, 90)}`).toBe("none")
  expect(said(el, "-webkit-tap-highlight-color")).toBe("transparent")
}
const canBeTaken = (el: Element) => {
  for (const property of SELECT) expect(said(el, property) ?? "text", `${property} of ${el.outerHTML.slice(0, 90)}`).toBe("text")
}

const [W, H] = [390, 844]
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  forgetSeenForTests()
  forgetForTests()
  forgetBoardingForTests()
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
})
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const stage = () => document.querySelector("main")!
/** On the sky with the ship let go, or with everything that comes with the first flight. */
async function toSky(props: Partial<Parameters<typeof Journey>[0]> = {}, { flown = false } = {}) {
  render(<Journey projects={[PROJECT]} crossed visitor={{ status: "approved", username: "ana" }} {...props} />)
  await advance(0)
  await advance(700)
  await advance(50)
  const ship = screen.queryByRole("button", { name: "Soltar la nave" })
  if (!flown && ship) fireEvent.click(ship)
  await advance(1500)
}
const toEntry = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
  fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
  await act(() => vi.dynamicImportSettled())
  await advance(500)
}
const fly = async () => {
  fireEvent.click(screen.getByRole("button", { name: /nave/i }))
  fireEvent.click(screen.getByRole("button", { name: "Pilotar" }))
  await advance(0)
  // The one who flies it is a stand-in here.
  stage().dataset.piloting = ""
}

describe("nothing of the place is text to take", () => {
  it("in the sky: not a star, its name, the memory star, a hint, the ship nor anything else", async () => {
    await toSky()
    expect(screen.getByText("Arrastra para explorar")).toBeTruthy()
    for (const el of [stage(), ...stage().querySelectorAll("*")]) nothingToTake(el)
  })

  it("nor in what the first flight brings: the tutorial, its keys and its buttons", async () => {
    await toSky({}, { flown: true })
    expect(screen.getByText("Saltar")).toBeTruthy()
    for (const el of [stage(), ...stage().querySelectorAll("*")]) nothingToTake(el)
  })

  it("in the sky of the work, and in the cabin", async () => {
    await toSky({ mode: "work" })
    for (const el of stage().querySelectorAll("*")) nothingToTake(el)
    cleanup()
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: /nave/i }))
    const cabin = screen.getByRole("dialog", { name: "Nave" })
    for (const el of [cabin, ...cabin.querySelectorAll("*")]) nothingToTake(el)
  })

  it("in a place and in an entry what is read can be, and what is pressed cannot", async () => {
    await toSky()
    await toEntry()
    canBeTaken(document.querySelector("[data-entry-layer] h1")!)
    for (const p of document.querySelectorAll("[data-entry-layer] p")) canBeTaken(p)
    nothingToTake(screen.getByRole("button", { name: "Proyectos" }))
  })

  it("flying, on no screen, except what is written in a field", async () => {
    await toSky()
    await fly()
    await toEntry()
    for (const el of stage().querySelectorAll("*")) nothingToTake(el)
    const field = document.createElement("input")
    stage().querySelector("[data-entry-layer]")!.append(field)
    canBeTaken(field)
  })

  it("the way in over the sky keeps its fields and its words", async () => {
    await toSky({ visitor: { status: "anonymous" } })
    fireEvent.click(screen.getByRole("button", { name: /nave/i }))
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }))
    const panel = screen.getByRole("dialog")
    for (const el of panel.querySelectorAll("input, p")) canBeTaken(el)
  })
})

describe("the sky under a finger", () => {
  it("neither scrolls nor zooms by a double tap, whether it can be moved right now or not, and two fingers still zoom", async () => {
    await toSky()
    const sky = document.querySelector<HTMLElement>(".sky")!
    expect(own(sky, "touch-action")).toBe("pinch-zoom")
    delete sky.dataset.explorable
    expect(own(sky, "touch-action")).toBe("pinch-zoom")
    expect(own(stage(), "touch-action")).toBe("pinch-zoom")
    expect(own(screen.getByRole("button", { name: "Abrir la nave" }), "touch-action")).toBe("pinch-zoom")
    fireEvent.click(screen.getByRole("button", { name: "Abrir la nave" }))
    expect(own(screen.getByRole("dialog"), "touch-action")).toBe("manipulation")
    for (const el of [document.documentElement, document.body]) expect(own(el, "overscroll-behavior")).toBe("none")
  })

  it("flown, all of the screen is the stick's, the ship itself too", async () => {
    await toSky()
    await fly()
    await toEntry()
    for (const el of [stage(), ...stage().querySelectorAll("*")]) expect(own(el, "touch-action"), el.outerHTML.slice(0, 80)).toBe("none")
  })

  it("someone who only reads can still zoom the text", async () => {
    await toSky()
    await toEntry()
    for (let at: Element | null = document.querySelector("[data-entry-layer] h1"); at; at = at.parentElement) {
      expect(own(at, "touch-action") ?? "auto").toBe("auto")
    }
  })
})
