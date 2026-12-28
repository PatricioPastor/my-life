import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { Dialog } from "radix-ui"
import type { ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AURA_IDS, AURAS } from "../looks/auras"
import { PAINT_IDS, PAINTS } from "../looks/paints"
import { AURA_KEY, chosenAura, chosenPaint, chosenShip, forgetForTests, PAINT_KEY, SHIP_KEY } from "../remembered"
import { Cabin } from "./cabin"

type Props = ComponentProps<typeof Cabin>
const calls = { onPilot: vi.fn(), onPress: vi.fn(), onShip: vi.fn(), onPaint: vi.fn(), onAura: vi.fn(), onBay: vi.fn(), onClose: vi.fn() }

function open(props: Partial<Props> = {}) {
  const { onClose, ...on } = calls
  return render(
    <Dialog.Root open onOpenChange={onClose}>
      <Cabin who="@ana" alert={null} session={{ id: "signOut", label: "Cerrar sesión", stays: true }} rest={[{ id: "intro", label: "Ver intro" }]} bay={null} {...on} {...props} />
    </Dialog.Root>,
  )
}
const group = (name: string) => screen.getByRole("radiogroup", { name })
const radios = (name = "Modelo") => within(group(name)).getAllByRole("radio")
const checked = (name = "Modelo") => radios(name).filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent)

beforeEach(() => {
  localStorage.clear()
  forgetForTests()
  // jsdom has no canvas: the cabin has to work without a picture.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})
afterEach(() => {
  cleanup()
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

  it("has everything the ship can be at once: three groups, each with one chosen and one in the tab order", () => {
    open()
    expect(screen.getAllByRole("radiogroup").map((g) => g.getAttribute("aria-label"))).toEqual(["Modelo", "Pintura", "Aura"])
    expect(radios("Modelo").map((r) => r.textContent)).toEqual(["Ballena", "Grillo", "Mula", "Aro"])
    expect(radios("Pintura").map((r) => r.textContent)).toEqual(PAINT_IDS.map((id) => PAINTS[id].name))
    expect(radios("Aura").map((r) => r.textContent)).toEqual(AURA_IDS.map((id) => AURAS[id].name))
    for (const name of ["Modelo", "Pintura", "Aura"]) {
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
    expect([chosenPaint(), chosenAura()]).toEqual(["nacar", "ninguna"])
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
    fireEvent.click(radios("Pintura")[3])
    fireEvent.click(radios("Aura")[3])
    expect([checked(), checked("Pintura"), checked("Aura")]).toEqual([["Mula"], ["Jade"], ["Prisma"]])
    expect([chosenShip(), chosenPaint(), chosenAura()]).toEqual(["mula", "jade", "prisma"])
    expect([SHIP_KEY, PAINT_KEY, AURA_KEY].map((k) => localStorage.getItem(k))).toEqual(["mula", "jade", "prisma"])
    fireEvent.click(radios()[2])
    fireEvent.click(radios("Pintura")[3])
    fireEvent.click(radios("Aura")[3])
    expect([calls.onShip, calls.onPaint, calls.onAura].map((f) => f.mock.calls)).toEqual([[["mula"]], [["jade"]], [["prisma"]]])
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
    open()
    expect([checked(), checked("Pintura"), checked("Aura")]).toEqual([["Aro"], ["Noche"], ["Sin aura"]])
  })

  it("works with the storage blocked: the choice lasts the visit", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked") })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked") })
    open()
    fireEvent.click(radios("Pintura")[2])
    expect(checked("Pintura")).toEqual(["Marea"])
    cleanup()
    open()
    expect(checked("Pintura")).toEqual(["Marea"])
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
})
