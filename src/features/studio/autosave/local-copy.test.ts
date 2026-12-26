import { beforeEach, describe, expect, it, vi } from "vitest"
import { emptyDraft, type EntryDraft } from "@/features/content"
import { openLocalCopy } from "./local-copy"

const ID = "00000000-0000-4000-8000-000000000001"
const draft = (title: string): EntryDraft => ({ ...emptyDraft("now"), title })
const T0 = Date.parse("2026-12-26T12:00:00.000Z")
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString()
const open = (minutes = 0, id = ID) => openLocalCopy(id, localStorage, () => T0 + minutes * 60_000)

beforeEach(() => localStorage.clear())

describe("the copy on the device", () => {
  it("is offered when it is newer than the server's, and stays until it is dismissed", () => {
    open(10).write(draft("Mía"), 3)
    const server = { revision: 3, updatedAt: at(0), draft: draft("Servidor") }
    expect(open(20).offer(server)).toEqual({ draft: draft("Mía"), at: T0 + 600_000 })
    const page = open(30)
    expect(page.offer(server)).not.toBeNull()
    page.dismiss()
    expect(open(40).offer(server)).toBeNull()
  })

  it("is not lost to what is typed before deciding", () => {
    open(10).write(draft("Mía"), 3)
    const server = { revision: 3, updatedAt: at(0), draft: draft("Servidor") }
    const page = open(20)
    page.offer(server)
    page.write(draft("Lo de ahora"), 3)
    page.clear()
    expect(open(30).offer(server)?.draft.title).toBe("Mía")
  })

  it("is not offered when the server's is newer, or is the same text", () => {
    open(10).write(draft("Vieja"), 3)
    expect(open(30).offer({ revision: 4, updatedAt: at(20), draft: draft("Servidor") })).toBeNull()
    open(10).write(draft("Igual"), 3)
    expect(open(30).offer({ revision: 3, updatedAt: at(0), draft: draft("Igual") })).toBeNull()
  })

  it("counts as newer when it was made over the server's own revision, whatever this device's clock says", () => {
    open(-60).write(draft("Mía"), 4)
    expect(open(0).offer({ revision: 4, updatedAt: at(0), draft: draft("Servidor") })?.draft.title).toBe("Mía")
  })

  it("belongs to one entry", () => {
    open(10).write(draft("Mía"), 3)
    expect(open(10, "00000000-0000-4000-8000-000000000002").offer({ revision: 1, updatedAt: at(0), draft: draft("") })).toBeNull()
  })

  it("is cleared only by the page that wrote it", () => {
    open(10).write(draft("De otra pestaña"), 3)
    open(11).clear()
    expect(open(12).offer({ revision: 3, updatedAt: at(0), draft: draft("") })?.draft.title).toBe("De otra pestaña")
  })

  it("ignores what it cannot read, and says when it could not write", () => {
    open().write(draft("a"), 1)
    for (const key of Object.keys(localStorage)) localStorage.setItem(key, `{"v":1,"at":9e15,"revision":9,"draft":{"title":7}}`)
    expect(open().offer({ revision: 1, updatedAt: at(0), draft: draft("") })).toBeNull()
    const full = { ...localStorage, getItem: () => null, setItem: vi.fn(() => { throw new DOMException("full", "QuotaExceededError") }), removeItem: vi.fn() } as unknown as Storage
    expect(openLocalCopy(ID, full).write(draft("a"), 1)).toBe(false)
    expect(openLocalCopy(ID, null).write(draft("a"), 1)).toBe(false)
  })
})
