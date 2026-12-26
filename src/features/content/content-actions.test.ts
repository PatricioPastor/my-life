// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  currentOwner: vi.fn(),
  currentVisitor: vi.fn(),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  after: vi.fn(),
  describe: vi.fn(),
  destroy: vi.fn(),
  repository: {} as Record<string, ReturnType<typeof import("vitest").vi.fn>>,
  built: 0,
}))
const SECRET = Buffer.alloc(32, 7).toString("base64url")
vi.mock("@/features/auth/session", () => ({
  currentOwner: mocks.currentOwner,
  currentVisitor: mocks.currentVisitor,
  getSessionSecret: () => SECRET,
}))
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag, revalidateTag: mocks.revalidateTag, unstable_cache: vi.fn() }))
vi.mock("next/server", () => ({ after: mocks.after }))
vi.mock("@/features/memories/cloudinary-admin-assets", () => ({ readCloudinaryConfig: () => ({ cloudName: "nube", apiKey: "1", apiSecret: "shhh" }) }))
vi.mock("./media/upload/cloudinary-files", () => ({
  CloudinaryFiles: class {
    describe = mocks.describe
    destroy = mocks.destroy
  },
}))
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
const METHODS = ["createEntry", "saveDraft", "publish", "setStatus", "setVisibility", "reorder", "listForOwner", "getForEditing", "listPublished", "getPublished", "findAssets", "findAssetByPublicId", "createAsset", "describeAsset"]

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
  ["prepareAssetUpload", () => actions.prepareAssetUpload({ kind: "image", format: "jpg", bytes: 10 })],
  ["completeAssetUpload", () => actions.completeAssetUpload({ ticket: "x", alt: "Una foto" })],
  ["loadAssets", () => actions.loadAssets([ID])],
  ["describeAsset", () => actions.describeAsset(ID, "Una foto")],
]
/** The ones that can change what the public cache holds. */
const PURGING = ["publish", "unpublish", "archive", "setVisibility", "reorder", "describeAsset"]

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
    ["loadAssets", () => actions.loadAssets(["x"])],
    ["loadAssets shape", () => actions.loadAssets({ length: 1 } as never)],
    ["describeAsset id", () => actions.describeAsset("x", "a")],
    ["describeAsset text", () => actions.describeAsset(ID, "a".repeat(301))],
    ["describeAsset shape", () => actions.describeAsset(ID, { length: 1 } as never)],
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
    for (const method of ["setStatus", "setVisibility", "reorder", "describeAsset"]) mocks.repository[method].mockResolvedValue(false)
    mocks.repository.getForEditing.mockResolvedValue(null)
    for (const run of [() => actions.archive(ID), () => actions.setVisibility(ID, "public"), () => actions.reorder("now", [ID]), () => actions.getForEditing(ID), () => actions.describeAsset(ID, "a")]) {
      expect(await run()).toEqual({ ok: false, error: "not_found" })
    }
  })

  it.each(OWNER_ACTIONS)("%s purges the public cache only when it can change what the public sees", async (name, run) => {
    for (const method of Object.values(mocks.repository)) method.mockResolvedValue(true)
    await run()
    expect(mocks.updateTag.mock.calls).toEqual(PURGING.includes(name) ? [[PUBLIC_CONTENT_TAG]] : [])
    // And again a moment later (expirePublicContent), for a read that was already on its way.
    expect(mocks.after).toHaveBeenCalledTimes(PURGING.includes(name) ? 1 : 0)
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

describe("the owner's files", () => {
  it("lets one file up, and records it once it is there, under the owner", async () => {
    const prepared = await actions.prepareAssetUpload({ kind: "image", format: "jpg", bytes: 10 })
    if (!prepared.ok) throw new Error(prepared.error)
    const publicId = prepared.upload.fields.public_id
    mocks.repository.findAssetByPublicId.mockResolvedValue(null)
    mocks.describe.mockResolvedValue({ publicId, resourceType: "image", type: "authenticated", format: "jpg", bytes: 10, width: 4, height: 3, durationSeconds: null, isAudio: false })
    mocks.repository.createAsset.mockImplementation(async (_owner, asset) => ({ id: ID, ...asset }))
    const completed = await actions.completeAssetUpload({ ticket: prepared.upload.ticket, alt: "Una foto" })
    expect(completed).toEqual({ ok: true, asset: { id: ID, kind: "image", width: 4, height: 3, durationMs: null, alt: "Una foto", caption: "" } })
    expect(mocks.repository.createAsset).toHaveBeenCalledWith(OWNER, expect.objectContaining({ publicId }))
    expect(JSON.stringify([prepared, completed])).not.toContain("shhh")

    // The ticket is this owner's: another account that became the owner cannot use it.
    mocks.currentOwner.mockResolvedValue({ handle: "otra" })
    expect(await actions.completeAssetUpload({ ticket: prepared.upload.ticket, alt: "Una foto" })).toEqual({ ok: false, error: "ticket" })
  })

  it("says a file is unavailable, without a detail, when Cloudinary does not answer", async () => {
    const prepared = await actions.prepareAssetUpload({ kind: "audio", format: "mp3", bytes: 10 })
    if (!prepared.ok) throw new Error(prepared.error)
    mocks.repository.findAssetByPublicId.mockResolvedValue(null)
    mocks.describe.mockRejectedValue(new Error("hunter2"))
    expect(await actions.completeAssetUpload({ ticket: prepared.upload.ticket, alt: "" })).toEqual({ ok: false, error: "unavailable" })
    expect(vi.mocked(console.warn).mock.calls.flat().join(" ")).not.toContain("hunter2")
  })

  it("reads files for the editor without saying where they are kept, and trims a description", async () => {
    mocks.repository.findAssets.mockResolvedValue([{ id: ID, kind: "audio", publicId: "content/secreto", format: "mp3", bytes: 9, width: null, height: null, durationMs: 9, alt: "", caption: "" }])
    expect(await actions.loadAssets([ID, ID])).toEqual({ ok: true, assets: [{ id: ID, kind: "audio", width: null, height: null, durationMs: 9, alt: "", caption: "" }] })
    expect(mocks.repository.findAssets).toHaveBeenCalledWith(OWNER, [ID])
    mocks.repository.describeAsset.mockResolvedValue(true)
    expect(await actions.describeAsset(ID, " Una foto ")).toEqual({ ok: true })
    expect(mocks.repository.describeAsset).toHaveBeenCalledWith(OWNER, ID, "Una foto")
  })
})

describe("a file that is not right", () => {
  it.each(["", "   "])("an image is never left without its description (%j)", async (alt) => {
    mocks.repository.findAssets.mockResolvedValue([{ id: ID, kind: "image" }])
    expect(await actions.describeAsset(ID, alt)).toEqual({ ok: false, error: "invalid" })
    expect(mocks.repository.describeAsset).not.toHaveBeenCalled()
    expect(mocks.updateTag).not.toHaveBeenCalled()
  })

  it("a video or an audio can be", async () => {
    mocks.repository.findAssets.mockResolvedValue([{ id: ID, kind: "audio" }])
    mocks.repository.describeAsset.mockResolvedValue(true)
    expect(await actions.describeAsset(ID, "")).toEqual({ ok: true })
  })

  it("is logged when it was refused and could not be deleted, by its kind and nothing else", async () => {
    const prepared = await actions.prepareAssetUpload({ kind: "image", format: "jpg", bytes: 10 })
    if (!prepared.ok) throw new Error(prepared.error)
    const publicId = prepared.upload.fields.public_id
    mocks.repository.findAssetByPublicId.mockResolvedValue(null)
    mocks.describe.mockResolvedValue({ publicId, resourceType: "image", type: "authenticated", format: "png", bytes: 10, width: 4, height: 3, durationSeconds: null, isAudio: false })
    mocks.destroy.mockRejectedValue(new Error(`Cloudinary destroy failed for ${publicId} at https://api.cloudinary.com`))
    expect(await actions.completeAssetUpload({ ticket: prepared.upload.ticket, alt: "Una foto" })).toEqual({ ok: false, error: "type" })
    expect(vi.mocked(console.warn).mock.calls).toEqual([["[content] a refused image could not be deleted from Cloudinary (Error)"]])
  })
})

describe("when the session cannot be looked up", () => {
  const lost = () => Promise.reject(new Error("connect auth_user:hunter2@db"))

  it.each(OWNER_ACTIONS)("%s answers unavailable, without a detail, and touches nothing", async (_name, run) => {
    mocks.currentOwner.mockImplementation(lost)
    expect(await run()).toEqual({ ok: false, error: "unavailable" })
    expect(mocks.built).toBe(0)
    expect(mocks.updateTag).not.toHaveBeenCalled()
    expect(vi.mocked(console.warn).mock.calls.flat().join(" ")).not.toContain("hunter2")
  })

  it("so do the reads of a visitor, who is never taken for a guest", async () => {
    mocks.currentVisitor.mockImplementation(lost)
    expect(await actions.listPublished("now")).toEqual({ ok: false, error: "unavailable" })
    expect(await actions.getPublished("now", "un-slug")).toEqual({ ok: false, error: "unavailable" })
    expect(mocks.built).toBe(0)
  })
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
