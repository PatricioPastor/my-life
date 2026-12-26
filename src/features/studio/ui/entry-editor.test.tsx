import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { emptyDraft, parseDocument, type ContentDocument, type EntryDraft, type EntryForEditing, type OwnerEntrySummary } from "@/features/content"
import type * as contentActions from "@/features/content/actions"

vi.mock("@/features/content/actions", () => ({}))
const send = vi.hoisted(() => vi.fn())
vi.mock("@/features/memories/ui/cloudinary-upload", () => ({ uploadToCloudinary: send }))

import { EntryEditor } from "./entry-editor"
import { Stage } from "./stage"

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const T = "2026-12-26T12:00:00.000Z"
const BODY: ContentDocument = {
  version: 1,
  blocks: [{ type: "paragraph", content: [{ text: "Al final " }, { text: "la voz", annotation: "a" }, { text: " de mi abuela." }] }],
  annotations: { a: { type: "entry", entryId: id(3) } },
}
const summary = (n: number, title: string, over: Partial<OwnerEntrySummary> = {}): OwnerEntrySummary => ({
  id: id(n), facet: "stories", slug: `e${n}`, status: "published", visibility: "public", title, dateLabel: "", summary: "", revision: 1,
  hasUnpublishedChanges: false, publishedAt: T, updatedAt: T, ...over,
})
const ENTRIES = [summary(1, "Esta"), summary(2, "La mudanza", { visibility: "approved" }), summary(3, "Un verano", { status: "draft" })]

function setup(over: Partial<EntryForEditing> = {}, draft: Partial<EntryDraft> = {}) {
  const entry: EntryForEditing = {
    id: id(1), facet: "writings", slug: "x", status: "draft", visibility: "public", revision: 1, hasUnpublishedChanges: true, publishedAt: null, updatedAt: T,
    draft: { ...emptyDraft("writings"), title: "La cocina", body: BODY, ...draft }, assets: [], ...over,
  }
  const saved: EntryDraft[] = []
  const actions = {
    saveDraft: vi.fn(async (_id: string, revision: number, next: EntryDraft) => {
      saved.push(next)
      return { ok: true, revision: revision + 1, updatedAt: T }
    }),
    getForEditing: vi.fn(),
    createEntry: vi.fn(),
    publish: vi.fn(async () => ({ ok: true, slug: "la-cocina" })),
    unpublish: vi.fn(async () => ({ ok: true })),
    setVisibility: vi.fn(async () => ({ ok: true })),
    listForOwner: vi.fn(async () => ({ ok: true, entries: ENTRIES })),
    loadAssets: vi.fn(async () => ({ ok: true, assets: [] })),
    describeAsset: vi.fn(async () => ({ ok: true })),
    prepareAssetUpload: vi.fn(async () => ({ ok: true, upload: { cloudName: "c", resource: "image", fields: {}, ticket: "t" } })),
    completeAssetUpload: vi.fn(async () => ({ ok: true, asset: { id: id(9), kind: "image", width: 4, height: 3, durationMs: null, alt: "Una taza", caption: "" } })),
  }
  render(
    <Stage>
      <EntryEditor entry={entry} entries={ENTRIES} actions={actions as unknown as typeof contentActions} />
    </Stage>,
  )
  return { actions, last: () => saved.at(-1)!, saved }
}

const text = () => screen.getByRole("textbox", { name: "Texto" })
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const bar = () => document.querySelector(".st-bar")!

/** Selects words as the browser does, and lets the editor hear it. */
async function select(words: string) {
  await act(async () => {
    text().focus()
    const walker = document.createTreeWalker(text(), NodeFilter.SHOW_TEXT)
    let node = walker.nextNode() as globalThis.Text
    while (!node.data.includes(words)) node = walker.nextNode() as globalThis.Text
    const at = node.data.indexOf(words)
    document.getSelection()!.setBaseAndExtent(node, at, node, at + words.length)
    document.dispatchEvent(new Event("selectionchange"))
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

beforeEach(() => {
  localStorage.clear()
  send.mockReset().mockResolvedValue({ ok: true })
  // jsdom lays nothing out: a phone's width, and boxes at the origin.
  Range.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  Element.prototype.scrollIntoView = () => {}
  window.scrollTo = vi.fn() as never
  URL.createObjectURL = () => "blob:x"
  URL.revokeObjectURL = () => {}
})
afterEach(cleanup)

describe("the editor", () => {
  it("opens on the text it was given and sends nothing until something changes", async () => {
    const { actions } = setup()
    expect(text().textContent).toContain("Al final la voz de mi abuela.")
    expect(screen.getByRole("textbox", { name: "Título" })).toHaveProperty("value", "La cocina")
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))))
    expect(actions.saveDraft).not.toHaveBeenCalled()
  })

  it("offers the tools for the selected words, and takes a phrase to another entry", async () => {
    const { last } = setup()
    expect(screen.queryByRole("toolbar")).toBeNull()
    await select("mi abuela")
    const tools = screen.getByRole("toolbar", { name: "Lo seleccionado" })
    fireEvent.click(within(tools).getByRole("button", { name: "Sumar" }))
    fireEvent.click(button(/Sumar a la frase:\s*Otra entrada/))
    const dialog = screen.getByRole("dialog", { name: "Llevar a otra entrada" })
    expect(document.activeElement).toBe(within(dialog).getByRole("searchbox"))
    expect(within(dialog).queryByText("Esta")).toBeNull()
    expect(within(dialog).getByText("Es solo para aprobados. Los demás leerán la frase como texto.")).toBeTruthy()

    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "mudanza" } })
    fireEvent.click(within(dialog).getByRole("button", { name: /La mudanza/ }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    // Its card opens under the paragraph.
    expect(within(text()).getByText(/La mudanza/)).toBeTruthy()
    fireEvent.blur(text())
    await waitFor(() => expect(Object.values(last().body.annotations)).toEqual([{ type: "entry", entryId: id(3) }, { type: "entry", entryId: id(2) }]))
    expect(parseDocument(last().body).ok).toBe(true)
  })

  it("leaves everything as it was when nothing was chosen", async () => {
    const { actions } = setup()
    await select("mi abuela")
    fireEvent.click(button("Sumar"))
    fireEvent.click(button(/Sumar a la frase:\s*Audio/))
    expect(document.querySelector(".phrase-waiting")?.textContent).toBe("mi abuela")
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(document.querySelector(".phrase-waiting")).toBeNull()
    expect(actions.saveDraft).not.toHaveBeenCalled()
  })

  it("asks what an image shows, uploads it while the writing goes on, and a failure does not touch the text", async () => {
    const { actions, last } = setup()
    send.mockResolvedValueOnce({ ok: false, reason: "failed" })
    await select("mi abuela")
    fireEvent.click(button("Sumar"))
    fireEvent.click(button(/Sumar a la frase:\s*Imagen/))
    const dialog = screen.getByRole("dialog", { name: "Imagen para la frase" })
    const submit = within(dialog).getByRole("button", { name: "Sumar a la frase" })
    fireEvent.click(submit)
    expect(within(dialog).getByRole("alert").textContent).toBe("Elige un archivo.")
    fireEvent.change(dialog.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "nota.txt", { type: "text/plain" })] } })
    expect(within(dialog).getByRole("alert").textContent).toMatch(/no sirve aquí/)
    fireEvent.change(dialog.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "taza.jpg", { type: "image/jpeg" })] } })
    fireEvent.click(submit)
    expect(within(dialog).getByRole("alert").textContent).toBe("Falta decir qué se ve en la imagen.")
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Qué se ve/ }), { target: { value: "Una taza" } })
    fireEvent.click(submit)

    const failure = await screen.findByText(/No pudimos subir el archivo/)
    expect(failure.getAttribute("role")).toBe("alert")
    expect(actions.saveDraft).not.toHaveBeenCalled()
    fireEvent.click(button("Reintentar"))
    await waitFor(() => expect(document.querySelectorAll(".phrase")).toHaveLength(2))
    expect(actions.completeAssetUpload).toHaveBeenCalledWith({ ticket: "t", alt: "Una taza" })
    fireEvent.blur(text())
    await waitFor(() => expect(Object.values(last().body.annotations)).toContainEqual({ type: "image", assetId: id(9) }))
  })
})

describe("the bar", () => {
  it("moves away while writing, and comes back with what could not be saved", async () => {
    const { actions } = setup()
    actions.saveDraft.mockRejectedValue(new Error("network"))
    const title = screen.getByRole("textbox", { name: "Título" })
    fireEvent.input(title, { target: { value: "La cocina de antes" } })
    expect(bar().hasAttribute("data-away")).toBe(true)
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")))
    window.dispatchEvent(new Event("pagehide"))
    expect((await screen.findByRole("alert")).textContent).toMatch(/No pudimos guardar\. Tu texto está en este dispositivo/)
    expect(bar().hasAttribute("data-away")).toBe(false)
    actions.saveDraft.mockResolvedValue({ ok: true, revision: 2, updatedAt: T })
    fireEvent.click(button("Reintentar"))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  })

  it("warns before leaving with something unsaved, and only then", () => {
    setup()
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leave()).toBe(false)
    fireEvent.input(screen.getByRole("textbox", { name: "Título" }), { target: { value: "Otro" } })
    expect(leave()).toBe(true)
  })

  it("shows it as its readers will have it: a link they cannot follow is plain text", () => {
    setup()
    fireEvent.click(button("Leer"))
    const article = screen.getByRole("article")
    expect(article.textContent).toContain("Al final la voz de mi abuela.")
    expect(within(article).queryByRole("link")).toBeNull()
    expect(within(article).queryByRole("button")).toBeNull()
    fireEvent.click(button("Seguir escribiendo"))
    expect(screen.queryByRole("article")).toBeNull()
  })

  it("lists what is missing and takes you to it", async () => {
    setup({}, { title: "" })
    fireEvent.click(button("Publicar"))
    const dialog = await screen.findByRole("dialog", { name: "Falta para publicar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Falta el título." }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Título" })))
  })

  it("publishes, says where it is, and can take it back", async () => {
    const { actions } = setup()
    fireEvent.click(button("Publicar"))
    const dialog = await screen.findByRole("dialog", { name: "Publicado" })
    expect(within(dialog).getByRole("link").getAttribute("href")).toBe("/leer/escritos/la-cocina")
    expect(within(dialog).getByText("Los lectores ven la última versión.")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "Retirar" }))
    await screen.findByRole("dialog", { name: "Publicar" })
    expect(actions.unpublish).toHaveBeenCalledWith(id(1))
  })

  it("asks before opening a published entry to everyone, and not otherwise", async () => {
    const { actions } = setup({ status: "published", publishedAt: T, visibility: "approved" })
    const who = screen.getByRole("combobox", { name: "Quién puede leerla" })
    fireEvent.change(who, { target: { value: "public" } })
    expect(actions.setVisibility).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole("dialog", { name: "Abrirlo a cualquiera" })).getByRole("button", { name: "Abrirlo a cualquiera" }))
    await waitFor(() => expect(actions.setVisibility).toHaveBeenCalledWith(id(1), "public"))
    fireEvent.change(who, { target: { value: "approved" } })
    await waitFor(() => expect(actions.setVisibility).toHaveBeenLastCalledWith(id(1), "approved"))
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
