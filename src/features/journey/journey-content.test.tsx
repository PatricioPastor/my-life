import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/features/memories/actions", () => ({ listMemories: vi.fn(), prepareUpload: vi.fn(), createMemory: vi.fn(), suggestPlace: vi.fn(), resolveMapsLink: vi.fn() }))
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))
const ask = vi.hoisted(() => ({ askForEntries: vi.fn(), askForEntry: vi.fn() }))
vi.mock("@/features/content/reader/ask", () => ask)

import type { Visitor } from "@/features/auth"
import type { ContentDocument } from "@/features/content/document"
import type { PublishedSummary, ReaderEntry } from "@/features/content/entry"
import "@/features/content/reader/entry-reader"
import { PROJECT } from "@/features/projects/project-fixture"
import "@/features/reader/case-study"
import { Journey } from "./journey"

const ANON: Visitor = { status: "anonymous" }
const APPROVED: Visitor = { status: "approved", username: "ana" }
const OWNER: Visitor = { status: "approved", username: "patricio", isOwner: true }
const FAILED = { ok: false, error: "unavailable" }

const summary = (slug: string, title: string, over: Partial<PublishedSummary> = {}): PublishedSummary => ({
  id: `id-${slug}`, facet: "stories", slug, visibility: "public", title, dateLabel: "2026", summary: "", project: null, minutes: 1, publishedAt: "2026-12-26T00:00:00.000Z", ...over,
})
const UNO = summary("uno", "La cocina")
const SECRETA = summary("secreta", "La carta", { visibility: "approved" })
const DOS = summary("dos", "El oficio", { facet: "writings" })
const doc = (text: string, link?: string): ContentDocument => ({
  version: 1,
  blocks: [{ type: "paragraph", content: [{ text }, ...(link ? [{ text: "otra cosa", annotation: "n1" }] : [])] }],
  annotations: link ? { n1: { type: "entry", entryId: link } } : {},
})
const entry = (of: PublishedSummary, body: ContentDocument, links: ReaderEntry["links"] = {}): ReaderEntry => ({ ...of, body, assets: [], links })
const linkTo = ({ id, facet, slug, title }: PublishedSummary) => ({ [id]: { id, facet, slug, title } })
/** Every entry there is, by address, as the server would give it to this visitor. */
let library: Record<string, ReaderEntry | null>

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
  library = {
    "stories/uno": entry(UNO, doc("La casa se despertaba. Lleva a ", DOS.id), linkTo(DOS)),
    "writings/dos": entry(DOS, doc("Escribir es corregir.")),
    "stories/secreta": entry(SECRETA, doc("Querida:")),
  }
  ask.askForEntries.mockReset().mockResolvedValue({ ok: true, entries: [SECRETA, UNO] })
  ask.askForEntry.mockReset().mockImplementation(async (facet: string, slug: string) => ({ ok: true, entry: library[`${facet}/${slug}`] ?? null }))
  track.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
type Props = Partial<Parameters<typeof Journey>[0]>
const journey = (props: Props = {}) => <Journey projects={[]} published={{ stories: [UNO], writings: [DOS], projects: [], now: [] }} crossed visitor={ANON} {...props} />
async function show(props: Props = {}) {
  const view = render(journey(props))
  await settle()
  return { update: async (next: Props) => (view.rerender(journey({ ...props, ...next })), settle()) }
}
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }))
  await settle()
}
const titles = () => screen.getAllByRole("listitem").map((li) => li.textContent)

describe("a star's entries", () => {
  it("come with the page for a visitor with no account: nothing is asked for", async () => {
    await show()
    await press("Historias")
    expect(titles()).toEqual(["La cocina"])
    expect(ask.askForEntries).not.toHaveBeenCalled()
  })

  it("are never asked for behind the portal or in the sky, only once the star is opened", async () => {
    const { update } = await show({ crossed: false, visitor: APPROVED })
    await update({ crossed: true })
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Historias" }))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(ask.askForEntries).not.toHaveBeenCalled()
    await press("Historias")
    expect(ask.askForEntries.mock.calls).toEqual([["stories"]])
  })

  it("add the restricted ones for an approved visitor, in the owner's order, and lose them on sign-out", async () => {
    const { update } = await show({ visitor: APPROVED })
    fireEvent.click(screen.getByRole("button", { name: "Historias" }))
    // The public ones are there at once.
    expect(titles()).toEqual(["La cocina"])
    await settle()
    expect(titles()).toEqual(["La carta", "La cocina"])
    await update({ visitor: ANON })
    expect(titles()).toEqual(["La cocina"])
    expect(document.body.textContent).not.toContain("La carta")
  })

  it.each<[string, Visitor]>([["pending", { status: "pending", username: "ana" }], ["rejected", { status: "rejected", username: "ana" }]])(
    "are the public ones for a %s account, and nothing else is asked for",
    async (_status, visitor) => {
      await show({ visitor })
      await press("Historias")
      expect(titles()).toEqual(["La cocina"])
      expect(ask.askForEntries).not.toHaveBeenCalled()
    },
  )

  it("stay when asking for more fails, which it says, and can be asked for again", async () => {
    ask.askForEntries.mockResolvedValueOnce(FAILED)
    await show({ visitor: APPROVED })
    await press("Historias")
    expect(screen.getByRole("button", { name: "La cocina" })).toBeTruthy()
    expect(screen.getByRole("alert").textContent).toContain("Puede faltar algo")
    await press("Reintentar")
    expect(titles()).toEqual(["La carta", "La cocina"])
  })

  it("are said to be none only when there are none, never while that is unknown", async () => {
    ask.askForEntries.mockResolvedValue({ ok: true, entries: [] })
    await show({ visitor: APPROVED })
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.queryByText(/Todavía no/)).toBeNull()
    expect(screen.getByRole("status").textContent).toBe("Cargando…")
    await settle()
    expect(screen.getByText("Todavía no conté en qué estoy.")).toBeTruthy()
  })

  it("are asked for by anyone when the page could not read them", async () => {
    ask.askForEntries.mockResolvedValueOnce(FAILED)
    await show({ published: { stories: null } })
    await press("Historias")
    expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar la lista")
    await press("Reintentar")
    expect(titles()).toHaveLength(2)
  })
})

describe("an entry", () => {
  it("shows its title at once and its text when it comes", async () => {
    await show()
    await press("Historias")
    fireEvent.click(screen.getByRole("button", { name: "La cocina" }))
    expect(screen.getByText(/Cargando/)).toBeTruthy()
    await settle()
    expect(ask.askForEntry.mock.calls).toEqual([["stories", "uno"]])
    const article = screen.getByRole("article", { name: "La cocina" })
    expect(within(article).getByText(/La casa se despertaba/)).toBeTruthy()
    // Whatever was pressed is gone: reading starts at the title.
    expect(document.activeElement).toBe(within(article).getByRole("heading", { level: 1 }))
  })

  it("says when its text could not be loaded, and tries again", async () => {
    ask.askForEntry.mockResolvedValueOnce(FAILED)
    await show()
    await press("Historias")
    await press("La cocina")
    expect(screen.getByRole("heading", { level: 1, name: "La cocina" })).toBeTruthy()
    expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar el texto")
    await press("Reintentar")
    expect(screen.getByText(/La casa se despertaba/)).toBeTruthy()
  })

  it("says it is gone when it is no longer theirs to read, without its title", async () => {
    library["stories/uno"] = null
    await show()
    await press("Historias")
    await press("La cocina")
    expect(screen.getByText("Esta entrada no existe o dejó de estar disponible.")).toBeTruthy()
    expect(screen.queryByText("La cocina")).toBeNull()
  })

  it("takes a restricted one away, text and title, when its reader signs out", async () => {
    const { update } = await show({ visitor: APPROVED })
    await press("Historias")
    await press("La carta")
    expect(screen.getByText("Querida:")).toBeTruthy()
    library["stories/secreta"] = null
    await update({ visitor: ANON })
    expect(document.body.textContent).not.toMatch(/Querida|La carta/)
    expect(screen.getByText("Esta entrada no existe o dejó de estar disponible.")).toBeTruthy()
  })

  it("copies its address, saying who can open a restricted one", async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    await show({ visitor: APPROVED })
    await press("Historias")
    await press("La carta")
    await press("Copiar enlace")
    expect(writeText.mock.calls).toEqual([[`${window.location.origin}/leer/historias/secreta`]])
    expect(screen.getByText(/Solo lo abre quien tiene una cuenta aprobada/)).toBeTruthy()
    vi.unstubAllGlobals()
  })
})

describe("a link to another entry", () => {
  const phrase = () => document.querySelector<HTMLElement>("[data-phrase]")!
  const openUno = async (props: Props = {}) => {
    await show(props)
    await press("Historias")
    await press("La cocina")
  }
  /** On a narrow screen the phrase opens its card, and the card follows. */
  const follow = async () => {
    fireEvent.click(phrase())
    const go = document.querySelector<HTMLElement>("[data-card] a")!
    go.focus()
    fireEvent.click(go)
    await settle()
    return go
  }

  it("opens it here, and the way back uncovers the first exactly as it was left", async () => {
    await openUno()
    const panel = phrase().closest<HTMLElement>(".overflow-y-auto")!
    panel.scrollTo = vi.fn()
    const go = await follow()
    expect(screen.getByRole("article", { name: "El oficio" })).toBeTruthy()
    const covered = panel.closest<HTMLElement>("[data-entry-layer]")!
    expect(covered.hasAttribute("inert")).toBe(true)
    expect(track).toHaveBeenLastCalledWith("entry_opened", { facet: "writing", index: 0 })

    await press("La cocina")
    expect(screen.queryByRole("article", { name: "El oficio" })).toBeNull()
    // The same page, never drawn again: its scroll, its open card and the link that was followed.
    expect(phrase().closest(".overflow-y-auto")).toBe(panel)
    expect(covered.hasAttribute("inert")).toBe(false)
    expect(document.activeElement).toBe(go)
    expect(panel.scrollTo).not.toHaveBeenCalled()
    await press("Historias")
    expect(screen.getByRole("heading", { name: "Historias" })).toBeTruthy()
  })

  it("says so plainly when that one stopped being theirs meanwhile, and still leads back", async () => {
    library["writings/dos"] = null
    await openUno({ published: { stories: [UNO], writings: [] } })
    await follow()
    expect(screen.getByText("Esta entrada no existe o dejó de estar disponible.")).toBeTruthy()
    await press("La cocina")
    expect(screen.getByRole("article", { name: "La cocina" })).toBeTruthy()
  })
})

describe("projects written on the site", () => {
  const CONSOLA = summary("consola", "Consola del sitio", { facet: "projects", summary: "Vigila una flota.", project: { role: "Diseño", period: "2026", stack: [{ name: "Frontend", items: ["React 19"] }], logo: null, mark: null } })

  it("read as case studies in the work, their text asked for as a guest, in place of the Markdown one", async () => {
    library["projects/consola"] = entry(CONSOLA, doc("Una flota de cien equipos."))
    await show({ mode: "work", published: { projects: [CONSOLA] }, projects: [PROJECT], openProject: "consola" })
    expect(screen.getByRole("heading", { level: 1, name: "Consola del sitio" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Vigila una flota." })).toBeTruthy()
    expect(screen.getByRole("region", { name: "Consola del sitio" }).textContent).toContain("Una flota de cien equipos.")
    expect(ask.askForEntry.mock.calls).toEqual([["projects", "consola"]])
    await press("Proyectos")
    expect(titles()).toHaveLength(1)
  })

  it("leave a Markdown case study as it was: whole with the page, and nothing asked for", async () => {
    await show({ mode: "work", published: { projects: [] }, projects: [PROJECT], openProject: "consola" })
    expect(screen.getByRole("region", { name: "Consola de prueba" }).textContent).toContain("con fuerza")
    await press("Proyectos")
    expect([ask.askForEntry.mock.calls, ask.askForEntries.mock.calls]).toEqual([[], []])
  })

  it("shows the Markdown ones as ever when nothing can be read, with no alarm", async () => {
    ask.askForEntries.mockResolvedValue(FAILED)
    await show({ mode: "work", published: { projects: null }, projects: [PROJECT] })
    await press("Proyectos")
    expect(titles()).toHaveLength(1)
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

describe("the address of an entry", () => {
  it("opens straight on it, with no portal, and walks back through its star to the sky", async () => {
    await show({ crossed: undefined, openEntry: { facet: "writings", slug: "dos" } })
    expect(screen.getByRole("article", { name: "El oficio" })).toBeTruthy()
    expect(track.mock.calls).toEqual([["facet_opened", { facet: "writing" }], ["entry_opened", { facet: "writing", index: 0 }]])
    await press("Escritos")
    await press("Universo")
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
  })
})

describe("the owner", () => {
  it("finds Escribir in each star and Editar on an entry", async () => {
    await show({ visitor: OWNER })
    await press("Historias")
    expect(screen.getByRole("link", { name: "Escribir" }).getAttribute("href")).toBe("/estudio")
    await press("La cocina")
    expect(screen.getByRole("link", { name: "Editar" }).getAttribute("href")).toBe("/estudio/id-uno")
    expect(screen.queryByRole("link", { name: "Escribir" })).toBeNull()
  })

  it.each<[string, Visitor]>([["nobody", ANON], ["an approved account", APPROVED], ["a pending account that says so", { status: "pending", username: "x", isOwner: true }]])(
    "is the only one who does: %s sees neither",
    async (_label, visitor) => {
      await show({ visitor })
      await press("Historias")
      expect(document.querySelector('a[href^="/estudio"]')).toBeNull()
      await press("La cocina")
      expect(document.querySelector('a[href^="/estudio"]')).toBeNull()
    },
  )
})
