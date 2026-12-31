import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { Dialog } from "radix-ui"
import type { ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AURA_IDS, AURAS } from "../looks/auras"
import { PAINT_IDS, PAINTS } from "../looks/paints"
import { TRAIL_IDS, TRAILS } from "../looks/trails"
import { AURA_KEY, chosenAura, chosenPaint, chosenShip, chosenTrail, forgetForTests, PAINT_KEY, SHIP_KEY, TRAIL_KEY } from "../remembered"
import { Cabin } from "./cabin"
import { NARROW } from "./tabs"

type Props = ComponentProps<typeof Cabin>
const calls = { onPilot: vi.fn(), onPress: vi.fn(), onShip: vi.fn(), onPaint: vi.fn(), onAura: vi.fn(), onTrail: vi.fn(), onBay: vi.fn(), onClose: vi.fn() }

function open(props: Partial<Props> = {}) {
  const { onClose, ...on } = calls
  return render(
    <Dialog.Root open onOpenChange={onClose}>
      <Cabin who="@ana" alert={null} session={{ id: "signOut", label: "Cerrar sesión", stays: true }} rest={[{ id: "intro", label: "Ver intro" }]} bay={null} {...on} {...props} />
    </Dialog.Root>,
  )
}
const group = (name: string) => screen.getByRole("radiogroup", { name })
const radios = (name = "Nave") => within(group(name)).getAllByRole("radio")
const checked = (name = "Nave") => radios(name).filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent)

beforeEach(() => {
  localStorage.clear()
  forgetForTests()
  // jsdom has no canvas: the cabin has to work without a picture.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const spy of Object.values(calls)) spy.mockReset()
})

describe("the cabin", () => {
  it("is a dialog named after the ship, that opens on the one thing to do first", () => {
    open()
    const dialog = screen.getByRole("dialog", { name: "Nave" })
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pilotar" }))
    expect(screen.queryByRole("menu")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Pilotar" }))
    expect(calls.onPilot).toHaveBeenCalledTimes(1)
  })

  it("has everything the ship can be at once: four groups, each with one chosen and one in the tab order", () => {
    open()
    expect(screen.getAllByRole("radiogroup").map((g) => g.getAttribute("aria-label"))).toEqual(["Nave", "Color", "Aura", "Estela"])
    expect(screen.queryByRole("tablist")).toBeNull()
    expect(radios("Nave").map((r) => r.textContent)).toEqual(["Ballena", "Grillo", "Mula", "Aro"])
    expect(radios("Color").map((r) => r.textContent)).toEqual(PAINT_IDS.map((id) => PAINTS[id].name))
    expect(radios("Aura").map((r) => r.textContent)).toEqual(AURA_IDS.map((id) => AURAS[id].name))
    expect(radios("Estela").map((r) => r.textContent)).toEqual(TRAIL_IDS.map((id) => TRAILS[id].name))
    for (const name of ["Nave", "Color", "Aura", "Estela"]) {
      expect(checked(name)).toEqual([radios(name)[0].textContent])
      expect(radios(name).map((r) => r.tabIndex)).toEqual(radios(name).map((_, i) => (i === 0 ? 0 : -1)))
    }
  })

  it("moves with the arrows inside a group, round its ends, taking the focus along and changing it at once", () => {
    open()
    radios()[0].focus()
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
    press("ArrowRight")
    expect(checked()).toEqual(["Grillo"])
    expect(document.activeElement).toBe(radios()[1])
    press("ArrowDown")
    press("ArrowRight")
    press("ArrowRight")
    expect(checked()).toEqual(["Ballena"])
    press("ArrowLeft")
    expect(checked()).toEqual(["Aro"])
    press("Home")
    expect(checked()).toEqual(["Ballena"])
    press("End")
    expect(checked()).toEqual(["Aro"])
    expect(calls.onShip.mock.calls.map(([id]) => id)).toEqual(["grillo", "mula", "aro", "ballena", "aro", "ballena", "aro"])
    expect(localStorage.getItem(SHIP_KEY)).toBe("aro")
    expect([chosenPaint(), chosenAura(), chosenTrail()]).toEqual(["nacar", "ninguna", "juego"])
  })

  it("does not keep a key it used, so the sky does not move under it", () => {
    open()
    const outside = vi.fn()
    window.addEventListener("keydown", outside)
    expect(fireEvent.keyDown(radios()[0], { key: "ArrowRight" })).toBe(false)
    expect(outside).not.toHaveBeenCalled()
    fireEvent.keyDown(radios()[0], { key: "a" })
    expect(outside).toHaveBeenCalledTimes(1)
    window.removeEventListener("keydown", outside)
  })

  it("a tap on any of them is told and remembered, and the one it already is says nothing", () => {
    open()
    fireEvent.click(radios()[2])
    fireEvent.click(radios("Color")[3])
    fireEvent.click(radios("Aura")[3])
    fireEvent.click(radios("Estela")[3])
    expect([checked(), checked("Color"), checked("Aura"), checked("Estela")]).toEqual([["Mula"], ["Jade"], ["Prisma"], ["Iris"]])
    expect([chosenShip(), chosenPaint(), chosenAura(), chosenTrail()]).toEqual(["mula", "jade", "prisma", "iris"])
    expect([SHIP_KEY, PAINT_KEY, AURA_KEY, TRAIL_KEY].map((k) => localStorage.getItem(k))).toEqual(["mula", "jade", "prisma", "iris"])
    fireEvent.click(radios()[2])
    fireEvent.click(radios("Color")[3])
    fireEvent.click(radios("Aura")[3])
    fireEvent.click(radios("Estela")[3])
    expect([calls.onShip, calls.onPaint, calls.onAura, calls.onTrail].map((f) => f.mock.calls)).toEqual([[["mula"]], [["jade"]], [["prisma"]], [["iris"]]])
  })

  it("says the ship's name and its line, and the chosen one is described by it", () => {
    open()
    fireEvent.click(radios()[2])
    const line = screen.getByText("Dos motores y ninguna prisa.")
    expect(radios()[2].getAttribute("aria-describedby")).toBe(line.id)
    expect(radios()[0].getAttribute("aria-describedby")).toBeNull()
  })

  it("a swipe over the ship goes to the next or the previous one; mostly down, it is a scroll", () => {
    open()
    const bay = document.querySelector(".cabin-bay")!
    const swipe = (from: number, to: number, y = 0) => {
      fireEvent.pointerDown(bay, { clientX: from, clientY: 0, pointerId: 1, isPrimary: true })
      fireEvent.pointerUp(bay, { clientX: to, clientY: y, pointerId: 1, isPrimary: true })
    }
    swipe(200, 120)
    expect(checked()).toEqual(["Grillo"])
    swipe(120, 200)
    expect(checked()).toEqual(["Ballena"])
    swipe(200, 150, 160)
    swipe(200, 190)
    expect(checked()).toEqual(["Ballena"])
  })

  it("remembers all of it from another visit, and an old or strange value is the first one", () => {
    localStorage.setItem(SHIP_KEY, "aro")
    localStorage.setItem(PAINT_KEY, "noche")
    localStorage.setItem(AURA_KEY, "de fuego")
    localStorage.setItem(TRAIL_KEY, "humo")
    open()
    expect([checked(), checked("Color"), checked("Aura"), checked("Estela")]).toEqual([["Aro"], ["Noche"], ["Sin aura"], ["A juego"]])
  })

  it("works with the storage blocked: the choice lasts the visit", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked") })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked") })
    open()
    fireEvent.click(radios("Color")[2])
    expect(checked("Color")).toEqual(["Marea"])
    cleanup()
    open()
    expect(checked("Color")).toEqual(["Marea"])
  })

  it("tells where the ship goes as it opens", () => {
    open()
    expect(calls.onBay).toHaveBeenCalledWith({ x: expect.any(Number), y: expect.any(Number), size: expect.any(Number) })
  })

  it("Escape and Cerrar close it", () => {
    open()
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(calls.onClose.mock.calls).toEqual([[false], [false]])
  })

  it("the session and the options are a group of their own, apart from the ship", () => {
    open({ rest: [{ id: "intro", label: "Ver intro" }, { id: "write", label: "Escribir", href: "/estudio" }] })
    const quiet = screen.getByRole("group", { name: "Sesión y opciones" })
    expect([...quiet.querySelectorAll("a, button")].map((el) => el.textContent)).toEqual(["Cerrar sesión", "Ver intro", "Escribir"])
    expect(within(quiet).getByRole("link", { name: "Escribir" }).getAttribute("href")).toBe("/estudio")
    expect(within(quiet).getByText("@ana")).toBeTruthy()
    fireEvent.click(within(quiet).getByRole("button", { name: "Cerrar sesión" }))
    expect(calls.onPress).toHaveBeenCalledWith({ id: "signOut", label: "Cerrar sesión", stays: true })
  })

  it("while the ship is not there, its place says why", () => {
    open({ bay: { says: "Preparando la nave…", wrong: false } })
    expect(screen.getByRole("status").textContent).toBe("Preparando la nave…")
    cleanup()
    open({ bay: { says: "No se pudo cargar la nave. Vuelve a probar.", wrong: true } })
    expect(screen.getByRole("alert").textContent).toContain("Vuelve a probar")
  })

  it("says what the visitor has broken only once there is something to say", () => {
    open({ score: { total: 0, best: 0 } })
    expect(screen.queryByText(/roca/)).toBeNull()
    cleanup()
    open({ score: { total: 12, best: 5 } })
    expect(screen.getByText("12 rocas, mejor racha 5")).toBeTruthy()
    cleanup()
    open({ score: { total: 1, best: 1 } })
    expect(screen.getByText("1 roca, mejor racha 1")).toBeTruthy()
    cleanup()
    open()
    expect(screen.queryByText(/roca/)).toBeNull()
  })
})

describe("the cabin where not everything fits", () => {
  const heard = new Set<() => void>()
  let narrow = true
  beforeEach(() => {
    narrow = true
    heard.clear()
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query === NARROW && narrow
      },
      addEventListener: (_: string, f: () => void) => heard.add(f), removeEventListener: (_: string, f: () => void) => heard.delete(f),
    }))
  })
  const tabs = () => within(screen.getByRole("tablist", { name: "Qué cambiar" })).getAllByRole("tab")
  const seen = () => screen.getAllByRole("radiogroup").map((g) => g.getAttribute("aria-label"))

  it("one line says which group is there, and only that one is seen or reached", () => {
    open()
    expect(tabs().map((t) => t.textContent)).toEqual(["Nave", "Color", "Aura", "Estela"])
    expect(seen()).toEqual(["Nave"])
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pilotar" }))
    for (const [i, tab] of tabs().entries()) {
      fireEvent.click(tab)
      expect(tabs().map((t) => t.getAttribute("aria-selected"))).toEqual(tabs().map((_, k) => String(k === i)))
      expect(seen()).toEqual([tab.textContent])
      expect(document.getElementById(tab.getAttribute("aria-controls")!)).toBe(group(tab.textContent!))
      expect(screen.getByRole("button", { name: "Pilotar" })).toBeTruthy()
    }
    fireEvent.click(radios("Estela")[1])
    expect(calls.onTrail.mock.calls).toEqual([["fuego"]])
    expect(seen()).toEqual(["Estela"])
  })

  it("the arrows go along the line and bring each group, and the sky does not hear them", () => {
    open()
    const outside = vi.fn()
    window.addEventListener("keydown", outside)
    tabs()[0].focus()
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
    press("ArrowRight")
    expect([document.activeElement, seen()]).toEqual([tabs()[1], ["Color"]])
    press("End")
    expect(seen()).toEqual(["Estela"])
    press("ArrowRight")
    expect([document.activeElement, seen()]).toEqual([tabs()[0], ["Nave"]])
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1])
    expect(outside).not.toHaveBeenCalled()
    window.removeEventListener("keydown", outside)
    for (const spy of [calls.onShip, calls.onPaint, calls.onAura, calls.onTrail]) expect(spy).not.toHaveBeenCalled()
  })

  it("turned to a screen with room, everything is in sight again", () => {
    open()
    narrow = false
    act(() => heard.forEach((f) => f()))
    expect(screen.queryByRole("tablist")).toBeNull()
    expect(seen()).toHaveLength(4)
  })
})
