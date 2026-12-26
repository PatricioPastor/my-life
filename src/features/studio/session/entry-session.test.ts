import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { emptyDraft, type ContentDocument, type ContentFacet, type EntryDraft, type EntryForEditing } from "@/features/content"
import { EntrySession, type SessionActions } from "./entry-session"

const ID = "00000000-0000-4000-8000-000000000001"
const COPY = "00000000-0000-4000-8000-000000000002"
const body = (text: string): ContentDocument => ({ version: 1, blocks: [{ type: "paragraph", content: [{ text }] }], annotations: {} })
const T = "2026-12-26T12:00:00.000Z"

const entry = (over: Partial<EntryForEditing> = {}, draft: Partial<EntryDraft> = {}, facet: ContentFacet = "writings"): EntryForEditing => ({
  id: ID,
  facet,
  slug: "borrador-abc",
  status: "draft",
  visibility: "approved",
  revision: 3,
  hasUnpublishedChanges: true,
  publishedAt: null,
  updatedAt: T,
  draft: { ...emptyDraft(facet), title: "La cocina", body: body("Texto."), ...draft },
  assets: [],
  ...over,
})
const PUBLISHED = { status: "published", slug: "la-cocina", publishedAt: T, hasUnpublishedChanges: false } as const

/** The server's side: it saves over the last revision and refuses the rest, like the real one. */
function setup(initial = entry(), { uploading = 0 } = {}) {
  let server = { revision: initial.revision, draft: initial.draft }
  const actions = {
    saveDraft: vi.fn(async (id: string, revision: number, draft: EntryDraft) => {
      if (id === COPY) return { ok: true, revision: 2, updatedAt: T } as const
      if (revision !== server.revision) return { ok: false, error: "conflict", revision: server.revision } as const
      server = { revision: revision + 1, draft }
      return { ok: true, revision: revision + 1, updatedAt: T } as const
    }),
    getForEditing: vi.fn(async () => ({ ok: true, entry: entry({ revision: server.revision, updatedAt: T }, server.draft) }) as const),
    createEntry: vi.fn(async (facet: ContentFacet) => ({ ok: true, entry: entry({ id: COPY, revision: 1 }, emptyDraft(facet), facet) }) as const),
    publish: vi.fn(async () => ({ ok: true, slug: "la-cocina" }) as const),
    unpublish: vi.fn(async () => ({ ok: true }) as const),
    setVisibility: vi.fn(async () => ({ ok: true }) as const),
  } satisfies Record<keyof SessionActions, unknown>
  const session = new EntrySession(initial, {
    actions: actions as unknown as SessionActions,
    storage: localStorage,
    isOnline: () => true,
    uploading: () => uploading,
  })
  let text = initial.draft.body
  const write = vi.fn((next: ContentDocument) => void (text = next))
  session.attach({ read: () => text, write })
  session.start()
  return {
    session,
    actions,
    write,
    view: () => session.getSnapshot(),
    type: (words: string) => {
      text = body(words)
      session.bodyChanged()
    },
    /** Another tab saves. */
    elsewhere: (draft: Partial<EntryDraft>) => void (server = { revision: server.revision + 1, draft: { ...server.draft, ...draft } }),
    server: () => server,
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ now: Date.parse(T) + 60_000 })
})
afterEach(() => vi.useRealTimers())

describe("writing", () => {
  it("saves the fields and the text together, on its own", async () => {
    const t = setup()
    t.session.setFields({ title: "El patio", summary: "S" })
    t.type("Otro texto.")
    expect(t.view().save).toMatchObject({ status: "pending", unsaved: true })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.server()).toEqual({ revision: 4, draft: { ...entry().draft, title: "El patio", summary: "S", body: body("Otro texto.") } })
    expect(t.view().save).toMatchObject({ status: "saved", unsaved: false })
  })

  it("keeps a field on one line, without what cannot be stored", () => {
    const t = setup()
    t.session.setFields({ title: "Dos\nlíneas\u0000 y\tmás" })
    expect(t.view().fields.title).toBe("Dos líneas y más")
  })

  it("tells whether readers have the last version", async () => {
    const t = setup(entry(PUBLISHED))
    expect(t.view().hasUnpublishedChanges).toBe(false)
    t.type("Más.")
    expect(t.view().hasUnpublishedChanges).toBe(true)
    await t.session.flush()
    expect(t.view().hasUnpublishedChanges).toBe(true)
    await t.session.publish()
    expect(t.view().hasUnpublishedChanges).toBe(false)
  })
})

describe("a newer copy on the device", () => {
  /** A page that typed and died before the server had it. */
  async function crashed() {
    const t = setup()
    t.actions.saveDraft.mockRejectedValue(new Error())
    t.session.setFields({ title: "Sin guardar" })
    await vi.advanceTimersByTimeAsync(2000)
    t.session.stop()
  }

  it("is offered, and changes nothing until it is accepted", async () => {
    await crashed()
    const t = setup()
    expect(t.view()).toMatchObject({ offer: { draft: { title: "Sin guardar" } }, fields: { title: "La cocina" } })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.actions.saveDraft).not.toHaveBeenCalled()

    t.session.acceptOffer()
    expect(t.view()).toMatchObject({ offer: null, fields: { title: "Sin guardar" } })
    expect(t.write).toHaveBeenCalledWith(body("Texto."))
    await t.session.flush()
    expect(t.server().draft.title).toBe("Sin guardar")
    expect(setup(entry({ revision: 4 }, { title: "Sin guardar" })).view().offer).toBeNull()
  })

  it("can be discarded for good", async () => {
    await crashed()
    setup().session.discardOffer()
    expect(setup().view().offer).toBeNull()
  })
})

describe("a conflict", () => {
  async function conflicted() {
    const t = setup()
    t.elsewhere({ title: "La otra", slug: "la-otra" })
    t.session.setFields({ title: "La mía" })
    await t.session.flush()
    expect(t.view().save.status).toBe("conflict")
    await t.session.openConflict()
    expect(t.view().conflict).toMatchObject({ theirs: { draft: { title: "La otra" } } })
    return t
  }

  it("keeping mine first puts the other one apart, as a draft, and then saves over it", async () => {
    const t = await conflicted()
    await t.session.settle("mine")
    expect(t.actions.createEntry).toHaveBeenCalledExactlyOnceWith("writings")
    expect(t.actions.saveDraft).toHaveBeenCalledWith(COPY, 1, { ...entry().draft, title: "La otra (otra versión)", slug: null })
    expect(t.server()).toMatchObject({ revision: 5, draft: { title: "La mía" } })
    expect(t.view()).toMatchObject({ conflict: null, save: { status: "saved" }, fields: { title: "La mía" } })
  })

  it("taking the other one first puts mine apart, and then shows it", async () => {
    const t = await conflicted()
    await t.session.settle("theirs")
    expect(t.actions.saveDraft).toHaveBeenCalledWith(COPY, 1, expect.objectContaining({ title: "La mía (otra versión)" }))
    expect(t.server()).toMatchObject({ revision: 4, draft: { title: "La otra" } })
    expect(t.view()).toMatchObject({ conflict: null, save: { status: "saved", revision: 4 }, fields: { title: "La otra", slug: "la-otra" } })
    expect(t.write).toHaveBeenCalledWith(body("Texto."))
  })

  it.each(["mine", "theirs"] as const)("changes neither when the one to put apart could not be kept (%s)", async (choice) => {
    const t = await conflicted()
    t.actions.createEntry.mockResolvedValueOnce({ ok: false, error: "unavailable" } as never)
    await t.session.settle(choice)
    expect(t.server()).toMatchObject({ revision: 4, draft: { title: "La otra" } })
    expect(t.view()).toMatchObject({ fields: { title: "La mía" }, save: { status: "conflict" }, conflict: { failed: true } })
    await t.session.settle(choice)
    expect(t.view().conflict).toBeNull()
  })

  it("does not make a second copy when the first try got half way", async () => {
    const t = await conflicted()
    t.actions.saveDraft.mockRejectedValueOnce(new Error())
    await t.session.settle("mine")
    t.actions.saveDraft.mockResolvedValueOnce({ ok: false, error: "conflict", revision: 2 })
    await t.session.settle("mine")
    expect(t.actions.createEntry).toHaveBeenCalledOnce()
    expect(t.server().draft.title).toBe("La mía")
  })

  it("is over by itself when both say the same", async () => {
    const t = setup()
    t.elsewhere({ title: "Igual" })
    t.session.setFields({ title: "Igual" })
    await t.session.flush()
    await t.session.openConflict()
    expect(t.view()).toMatchObject({ conflict: null, save: { status: "saved", revision: 4 } })
    expect(t.actions.createEntry).not.toHaveBeenCalled()
  })
})

describe("publishing", () => {
  it("saves first, publishes that very revision and says where it is", async () => {
    const t = setup()
    t.type("Última palabra.")
    await t.session.publish()
    expect(t.server().draft.body).toEqual(body("Última palabra."))
    expect(t.actions.publish).toHaveBeenCalledExactlyOnceWith(ID, 4)
    expect(t.view()).toMatchObject({ status: "published", slug: "la-cocina", hasAddress: true, hasUnpublishedChanges: false, publishing: { phase: "done" } })
  })

  it("says what is missing, field by field, without asking the server", async () => {
    const t = setup(entry({}, { title: " ", body: { version: 1, blocks: [], annotations: {} } }, "projects"))
    await t.session.publish()
    expect(t.actions.publish).not.toHaveBeenCalled()
    expect(t.view().publishing).toMatchObject({ phase: "missing" })
    expect(t.view().publishing.issues.map((issue) => issue.field)).toEqual(["title", "summary", "role", "period", "stack", "body"])
  })

  it("says what only the server knows: a file that is gone, an address that is taken", async () => {
    const t = setup()
    const issues = [{ field: "body", code: "asset_missing", id: ID }]
    t.actions.publish.mockResolvedValueOnce({ ok: false, error: "not_ready", issues } as never)
    await t.session.publish()
    expect(t.view().publishing).toMatchObject({ phase: "missing", issues })
    t.actions.publish.mockResolvedValueOnce({ ok: false, error: "slug_taken", slug: "la-cocina" } as never)
    await t.session.publish()
    expect(t.view().publishing).toMatchObject({ phase: "taken", slug: "la-cocina" })
    expect(t.view().status).toBe("draft")
  })

  it("does not publish what it could not save, nor while a file is on its way", async () => {
    const t = setup()
    t.actions.saveDraft.mockRejectedValue(new Error())
    t.type("x")
    await t.session.publish()
    expect(t.view().publishing.phase).toBe("unsaved")
    const busy = setup(entry(), { uploading: 1 })
    await busy.session.publish()
    expect(busy.view().publishing.phase).toBe("uploading")
    expect(t.actions.publish).not.toHaveBeenCalled()
    expect(busy.actions.publish).not.toHaveBeenCalled()
  })

  it("turns into a conflict when another tab saved after this one", async () => {
    const t = setup()
    t.actions.publish.mockResolvedValue({ ok: false, error: "conflict", revision: 9 } as never)
    await t.session.publish()
    expect(t.view()).toMatchObject({ save: { status: "conflict" }, publishing: { phase: "idle" }, status: "draft" })
  })

  it("can fail, and says so", async () => {
    const t = setup()
    t.actions.publish.mockRejectedValue(new Error())
    await t.session.publish()
    expect(t.view().publishing.phase).toBe("failed")
  })

  it("is taken back with one action, and keeps its address", async () => {
    const t = setup(entry(PUBLISHED))
    await t.session.unpublish()
    expect(t.view()).toMatchObject({ status: "draft", hasAddress: true, slug: "la-cocina", publishing: { phase: "idle" } })
    t.actions.unpublish.mockResolvedValue({ ok: false, error: "unavailable" } as never)
    const failing = setup(entry(PUBLISHED))
    failing.actions.unpublish.mockResolvedValue({ ok: false, error: "unavailable" } as never)
    await failing.session.unpublish()
    expect(failing.view()).toMatchObject({ status: "published", publishing: { phase: "failed" } })
  })
})

describe("who can read it", () => {
  it("changes at once, and goes back when the server does not take it", async () => {
    const t = setup()
    const done = t.session.setVisibility("public")
    expect(t.view().visibility).toBe("public")
    await expect(done).resolves.toBe(true)
    t.actions.setVisibility.mockResolvedValue({ ok: false, error: "unavailable" } as never)
    await expect(t.session.setVisibility("approved")).resolves.toBe(false)
    expect(t.view().visibility).toBe("public")
  })
})
