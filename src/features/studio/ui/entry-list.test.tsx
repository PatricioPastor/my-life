import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ContentFacet, OwnerEntrySummary } from "@/features/content"

vi.mock("@/features/content/actions", () => ({}))
import { EntryList } from "./entry-list"

const entry = (id: string, facet: ContentFacet, over: Partial<OwnerEntrySummary> = {}): OwnerEntrySummary => ({
  id, facet, slug: id, status: "draft", visibility: "approved", title: id, dateLabel: "", summary: "", revision: 1,
  hasUnpublishedChanges: true, publishedAt: null, updatedAt: "2026-12-26T12:00:00.000Z", ...over,
})
const ok = async () => ({ ok: true }) as never

function setup() {
  const actions = { createEntry: vi.fn(async () => ({ ok: true, entry: { id: "nueva" } }) as never), reorder: vi.fn(ok), archive: vi.fn(ok), unpublish: vi.fn(ok) }
  const open = vi.fn()
  render(<EntryList entries={[entry("Uno", "stories", { status: "published", visibility: "public" }), entry("Dos", "stories"), entry("Tres", "stories"), entry("", "now"), entry("Vieja", "now", { status: "archived" })]} actions={actions} open={open} />)
  return { actions, open }
}
const star = (name: string) => screen.getByRole("region", { name })
const titles = (name: string) => within(star(name)).getAllByRole("link").map((link) => link.firstChild!.textContent)
afterEach(cleanup)

describe("the list", () => {
  it("groups the entries by star, with their state and who can read them", () => {
    setup()
    expect(screen.getAllByRole("region").map((region) => region.querySelector("h2")!.textContent)).toEqual(["Historias", "Escritos", "Proyectos", "Ahora"])
    expect(within(star("Historias")).getAllByRole("link").map((link) => link.textContent)).toEqual([
      "UnoPublicado · Para cualquiera · Cambios sin publicar",
      "DosBorrador · Solo aprobados",
      "TresBorrador · Solo aprobados",
    ])
    expect(titles("Ahora")).toEqual(["Sin título"])
    expect(within(star("Escritos")).getByText("Todavía no hay escritos.")).toBeTruthy()
    expect(within(star("Historias")).getAllByRole("link")[0].getAttribute("href")).toBe("/estudio/Uno")
  })

  it("creates an entry in its star and opens it", async () => {
    const { actions, open } = setup()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo escrito" }))
    await waitFor(() => expect(open).toHaveBeenCalledWith("/estudio/nueva"))
    expect(actions.createEntry).toHaveBeenCalledExactlyOnceWith("writings")
  })

  it("moves an entry with the arrows, says its place, and puts it back when it could not be saved", async () => {
    const { actions } = setup()
    const handle = () => screen.getByRole("button", { name: /Mover Uno/ })
    fireEvent.keyDown(handle(), { key: "ArrowUp" })
    expect(actions.reorder).not.toHaveBeenCalled()
    fireEvent.keyDown(handle(), { key: "ArrowDown" })
    expect(titles("Historias")).toEqual(["Dos", "Uno", "Tres"])
    expect(actions.reorder).toHaveBeenCalledWith("stories", ["Dos", "Uno", "Tres"])
    expect(screen.getByText("Uno, lugar 2 de 3")).toBeTruthy()
    await act(async () => {})
    actions.reorder.mockRejectedValue(new Error())
    fireEvent.keyDown(handle(), { key: "ArrowDown" })
    await waitFor(() => expect(titles("Historias")).toEqual(["Dos", "Uno", "Tres"]))
    expect(screen.getByText(/No pudimos guardar el orden/)).toBeTruthy()
  })

  it("archives, can undo it, and recovers an old one as a draft", async () => {
    const { actions } = setup()
    fireEvent.click(screen.getByRole("button", { name: /Archivar\s*Uno/ }))
    expect(titles("Historias")).toEqual(["Dos", "Tres"])
    expect(screen.getByText(/Ya nadie puede leerlo/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }))
    await waitFor(() => expect(actions.unpublish).toHaveBeenCalledWith("Uno"))
    expect(titles("Historias")).toEqual(["Uno", "Dos", "Tres"])
    actions.archive.mockResolvedValue({ ok: false, error: "unavailable" } as never)
    fireEvent.click(screen.getByRole("button", { name: /Archivar\s*Dos/ }))
    await waitFor(() => expect(screen.getByText(/No pudimos archivar «Dos»/)).toBeTruthy())
    expect(titles("Historias")).toEqual(["Uno", "Dos", "Tres"])
    fireEvent.click(screen.getByText("Recuperar"))
    expect(titles("Ahora")).toEqual(["Sin título", "Vieja"])
  })
})
