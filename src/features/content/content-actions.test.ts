// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  currentOwner: vi.fn(),
  currentVisitor: vi.fn(),
  updateTag: vi.fn(),
  repository: {} as Record<string, ReturnType<typeof import("vitest").vi.fn>>,
  built: 0,
}))
vi.mock("@/features/auth/session", () => ({ currentOwner: mocks.currentOwner, currentVisitor: mocks.currentVisitor }))
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag, unstable_cache: vi.fn() }))
vi.mock("./prisma-content-repository", () => ({
  PrismaContentRepository: class {
    constructor() {
      mocks.built++
      return mocks.repository
    }
  },
}))

import * as actions from "./actions"
import { emptyDraft } from "./entry-draft"
import { PUBLIC_CONTENT_TAG } from "./public-content"

const ID = "00000000-0000-4000-8000-000000000001"
const OWNER = { handle: "patricio" }
const METHODS = ["createEntry", "saveDraft", "publish", "setStatus", "setVisibility", "reorder", "listForOwner", "getForEditing", "listPublished", "getPublished"]

/** Every owner action with arguments it would accept. */
const OWNER_ACTIONS: [string, () => Promise<unknown>][] = [
  ["createEntry", () => actions.createEntry("now")],
  ["saveDraft", () => actions.saveDraft(ID, 1, emptyDraft("now"))],
  ["publish", () => actions.publish(ID)],
  ["unpublish", () => actions.unpublish(ID)],
  ["archive", () => actions.archive(ID)],
  ["setVisibility", () => actions.setVisibility(ID, "public")],
  ["reorder", () => actions.reorder("now", [ID])],
  ["listForOwner", () => actions.listForOwner()],
  ["getForEditing", () => actions.getForEditing(ID)],
]
/** The ones that can change what the public cache holds. */
const PURGING = ["publish", "unpublish", "archive", "setVisibility", "reorder"]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.built = 0
  mocks.repository = Object.fromEntries(METHODS.map((name) => [name, vi.fn()]))
  mocks.currentOwner.mockResolvedValue(OWNER)
  mocks.currentVisitor.mockResolvedValue(null)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("without the owner", () => {
  it.each(OWNER_ACTIONS)("%s answers not_owner, whatever is asked, and never reaches the repository or the cache", async (_name, run) => {
    mocks.currentOwner.mockResolvedValue(null)
    expect(await run()).toEqual({ ok: false, error: "not_owner" })
    expect(mocks.built).toBe(0)
    expect(mocks.updateTag).not.toHaveBeenCalled()
  })

  it("says not_owner for nonsense too: the arguments are not even looked at", async () => {
    mocks.currentOwner.mockResolvedValue(null)
    expect(await actions.publish("nonsense" as never)).toEqual({ ok: false, error: "not_owner" })
    expect(await actions.saveDraft(ID, 1, "nonsense" as never)).toEqual({ ok: false, error: "not_owner" })
  })
})

describe("as the owner", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["createEntry", () => actions.createEntry("memories" as never)],
    ["saveDraft id", () => actions.saveDraft("x", 1, emptyDraft("now"))],
    ["saveDraft revision", () => actions.saveDraft(ID, 1.5, emptyDraft("now"))],
    ["publish", () => actions.publish({ toString: () => ID } as never)],
    ["publish revision", () => actions.publish(ID, "1" as never)],
    ["unpublish", () => actions.unpublish(undefined as never)],
    ["archive", () => actions.archive(null as never)],
    ["setVisibility", () => actions.setVisibility(ID, "everyone" as never)],
    ["reorder ids", () => actions.reorder("now", [ID, "x"])],
    ["reorder twice", () => actions.reorder("now", [ID, ID])],
    ["reorder shape", () => actions.reorder("now", { length: 1 } as never)],
    ["getForEditing", () => actions.getForEditing(7 as never)],
  ])("refuses malformed arguments before the database: %s", async (_label, run) => {
    expect(await run()).toMatchObject({ ok: false, error: "invalid" })
    for (const method of Object.values(mocks.repository)) expect(method).not.toHaveBeenCalled()
  })

  it.each([
    ["a javascript: link", { version: 1, blocks: [{ type: "quote", content: [{ text: "a", link: "javascript:alert(1)" }] }], annotations: {} }, "body.blocks[0].content[0].link"],
    ["an unknown node", { version: 1, blocks: [{ type: "html" }], annotations: {} }, "body.blocks[0].type"],
    ["a prototype key", JSON.parse(`{"version":1,"blocks":[],"annotations":{},"__proto__":{"a":1}}`), "body.__proto__"],
    ["too much text", { version: 1, blocks: [{ type: "quote", content: [{ text: "a".repeat(20_001) }] }], annotations: {} }, "body.blocks[0].content"],
  ])("refuses a draft with %s, saying where, and saves nothing", async (_label, body, path) => {
    const result = await actions.saveDraft(ID, 1, { ...emptyDraft("now"), body } as never)
    expect(result).toMatchObject({ ok: false, error: "invalid", problem: { path } })
    expect(mocks.repository.saveDraft).not.toHaveBeenCalled()
  })

  it("passes on what the repository answers", async () => {
    mocks.repository.createEntry.mockResolvedValue({ id: ID })
    expect(await actions.createEntry("now")).toEqual({ ok: true, entry: { id: ID } })
    mocks.repository.saveDraft.mockResolvedValue({ ok: false, error: "conflict", revision: 4 })
    expect(await actions.saveDraft(ID, 1, emptyDraft("now"))).toEqual({ ok: false, error: "conflict", revision: 4 })
    mocks.repository.publish.mockResolvedValue({ ok: true, slug: "a" })
    expect(await actions.publish(ID, 3)).toEqual({ ok: true, slug: "a" })
    expect(mocks.repository.publish).toHaveBeenCalledWith(OWNER, ID, 3)
    mocks.repository.setStatus.mockResolvedValue(true)
    expect(await actions.unpublish(ID)).toEqual({ ok: true })
    expect(await actions.archive(ID)).toEqual({ ok: true })
    expect(mocks.repository.setStatus.mock.calls.map((c) => c[2])).toEqual(["draft", "archived"])
    mocks.repository.listForOwner.mockResolvedValue([])
    expect(await actions.listForOwner()).toEqual({ ok: true, entries: [] })
  })

  it("answers not_found for an entry or an order that does not exist", async () => {
    for (const method of ["setStatus", "setVisibility", "reorder"]) mocks.repository[method].mockResolvedValue(false)
    mocks.repository.getForEditing.mockResolvedValue(null)
    for (const run of [() => actions.archive(ID), () => actions.setVisibility(ID, "public"), () => actions.reorder("now", [ID]), () => actions.getForEditing(ID)]) {
      expect(await run()).toEqual({ ok: false, error: "not_found" })
    }
  })

  it.each(OWNER_ACTIONS)("%s purges the public cache only when it can change what the public sees", async (name, run) => {
    for (const method of Object.values(mocks.repository)) method.mockResolvedValue(true)
    await run()
    expect(mocks.updateTag.mock.calls).toEqual(PURGING.includes(name) ? [[PUBLIC_CONTENT_TAG]] : [])
  })

  it.each(OWNER_ACTIONS.filter(([name]) => PURGING.includes(name)))(
    "%s purges even when the database fails: the change may have been saved before the answer was lost",
    async (_name, run) => {
      const order: string[] = []
      for (const method of Object.values(mocks.repository)) {
        method.mockImplementation(async () => {
          order.push("database")
          throw new Error("lost postgresql://app_user:hunter2@db")
        })
      }
      mocks.updateTag.mockImplementation(() => void order.push("purge"))
      expect(await run()).toEqual({ ok: false, error: "unavailable" })
      expect(order).toEqual(["database", "purge"])
      expect(vi.mocked(console.warn).mock.calls.flat().join(" ")).not.toContain("hunter2")
    },
  )
})

describe("reading, as a visitor", () => {
  it("asks with the approved visitor's handle, or as a guest", async () => {
    mocks.repository.listPublished.mockResolvedValue([])
    mocks.repository.getPublished.mockResolvedValue(null)
    expect(await actions.listPublished("now")).toEqual({ ok: true, entries: [] })
    mocks.currentVisitor.mockResolvedValue({ handle: "ana" })
    expect(await actions.getPublished("now", "un-slug")).toEqual({ ok: true, entry: null })
    expect(mocks.repository.listPublished).toHaveBeenCalledWith(null, "now")
    expect(mocks.repository.getPublished).toHaveBeenCalledWith("ana", "now", "un-slug")
    expect(mocks.currentOwner).not.toHaveBeenCalled()
  })

  it("sends the browser what an asset is, never where it is stored", async () => {
    const asset = { id: ID, kind: "image", publicId: "content/secreto", format: "jpg", bytes: 9, width: 4, height: 3, durationMs: null, alt: "Foto", caption: "" }
    mocks.repository.getPublished.mockResolvedValue({ id: ID, title: "T", assets: [asset] })
    expect(await actions.getPublished("now", "a")).toEqual({
      ok: true,
      entry: { id: ID, title: "T", assets: [{ id: ID, kind: "image", width: 4, height: 3, durationMs: null, alt: "Foto", caption: "" }] },
    })
  })

  it("answers nothing for a malformed address, like for one that is not there, and unavailable for a failure", async () => {
    expect(await actions.getPublished("now", "No Es Un Slug")).toEqual({ ok: true, entry: null })
    expect(await actions.getPublished("nope" as never, "a")).toEqual({ ok: true, entry: null })
    expect(await actions.listPublished("nope" as never)).toEqual({ ok: true, entries: [] })
    expect(mocks.built).toBe(0)
    mocks.repository.listPublished.mockRejectedValue(new Error("down"))
    expect(await actions.listPublished("now")).toEqual({ ok: false, error: "unavailable" })
  })
})
