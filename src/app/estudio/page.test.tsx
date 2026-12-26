import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  listForOwner: vi.fn(),
  getForEditing: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  }),
}))
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }))
vi.mock("@/features/content/actions", () => ({ listForOwner: mocks.listForOwner, getForEditing: mocks.getForEditing }))
vi.mock("@/features/studio", () => ({
  Stage: ({ children }: { children: React.ReactNode }) => children,
  EntryList: ({ entries }: { entries: { title: string }[] }) => entries.map((entry) => entry.title).join(),
  OpenEditor: ({ entry, entries }: { entry: { id: string }; entries: unknown[] }) => `editor ${entry.id} ${entries.length}`,
  Unavailable: () => "sin conexión",
}))

import EntryPage, * as entryPage from "./[id]/page"
import StudioPage, * as studioPage from "./page"

const ID = "00000000-0000-4000-8000-000000000001"
const list = async () => renderToStaticMarkup(await StudioPage())
const entry = async (id = ID) => renderToStaticMarkup(await EntryPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }))
const OK = { ok: true, entries: [{ title: "Uno" }, { title: "Dos" }] }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.listForOwner.mockResolvedValue(OK)
  mocks.getForEditing.mockResolvedValue({ ok: true, entry: { id: ID } })
})

describe("/estudio", () => {
  it("shows the owner their entries, and opens one", async () => {
    expect(await list()).toBe("Uno,Dos")
    expect(await entry()).toBe(`editor ${ID} 2`)
    expect(mocks.getForEditing).toHaveBeenCalledWith(ID)
  })

  it("is not there for anyone else: signed out or with another account, the actions give one answer and so does this", async () => {
    mocks.listForOwner.mockResolvedValue({ ok: false, error: "not_owner" })
    mocks.getForEditing.mockResolvedValue({ ok: false, error: "not_owner" })
    await expect(list()).rejects.toThrow("404")
    await expect(entry()).rejects.toThrow("404")
  })

  it.each(["not_found", "invalid"])("is not there for an entry that is %s either", async (error) => {
    mocks.getForEditing.mockResolvedValue({ ok: false, error })
    await expect(entry("x")).rejects.toThrow("404")
  })

  it("tells the owner, and only them, that the entries could not be read", async () => {
    mocks.listForOwner.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await list()).toBe("sin conexión")
    mocks.getForEditing.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await entry()).toBe("sin conexión")
  })

  it("opens an entry even when the others could not be read", async () => {
    mocks.listForOwner.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await entry()).toBe(`editor ${ID} 0`)
  })

  it("is made for each request, stays out of search and names nothing", () => {
    for (const page of [studioPage, entryPage]) {
      expect(page.dynamic).toBe("force-dynamic")
      expect(page.metadata).toEqual({ robots: { index: false, follow: false } })
    }
  })
})
