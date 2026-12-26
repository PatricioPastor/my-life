// @vitest-environment node
/**
 * The content repository through the real Prisma engine and the real migrations, on PGlite, connected as app_user: the
 * same column grants and row-level security as production. The owner's checks switch back with RESET ROLE.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaPGlite } from "pglite-prisma-adapter"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClient } from "@/generated/prisma/client"
import { verifyOwner, type VerifiedOwner } from "@/shared/db/verified-owner"

vi.mock("server-only", () => ({}))

import type { ContentDocument } from "./document"
import { emptyDraft, type EntryDraft } from "./entry-draft"
import type { ContentFacet } from "./entry"
import { PrismaContentRepository } from "./prisma-content-repository"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")
const UNKNOWN = "00000000-0000-4000-8000-0000000000ff"
const owner = verifyOwner({ username: "patricio", approval: "approved", isOwner: true })!
const forged = { handle: "patricio" } as unknown as VerifiedOwner

let db: PGlite
let prisma: PrismaClient
let repo: PrismaContentRepository

async function asSuperuser<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec("RESET ROLE")
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec("SET ROLE app_user")
  }
}

/** Every stored row, to prove that something refused changed nothing. */
const stored = async () => ({
  entries: await asSuperuser("SELECT * FROM content_entries ORDER BY id"),
  drafts: await asSuperuser("SELECT * FROM content_drafts ORDER BY entry_id"),
  assets: await asSuperuser("SELECT * FROM content_assets ORDER BY id"),
})

const doc = (text: string, more: Partial<ContentDocument> = {}): ContentDocument => ({
  version: 1,
  blocks: [{ type: "paragraph", content: [{ text }] }],
  annotations: {},
  ...more,
})
const linking = (entryId: string): ContentDocument => ({
  version: 1,
  blocks: [{ type: "paragraph", content: [{ text: "Mira " }, { text: "esto", annotation: "a" }, { text: "." }] }],
  annotations: { a: { type: "entry", entryId } },
})
const showing = (assetId: string): ContentDocument => ({ version: 1, blocks: [{ type: "image", assetId }], annotations: {} })
const draft = (patch: Partial<EntryDraft>): EntryDraft => ({ ...emptyDraft("writings"), body: doc("Texto."), ...patch })

let counter = 0
const newImage = () =>
  repo.createAsset(owner, { kind: "image", publicId: `content/${++counter}`, format: "jpg", bytes: 10, width: 4, height: 3, durationMs: null, alt: "Una foto", caption: "" })

async function published(title: string, patch: Partial<EntryDraft> = {}, visibility: "public" | "approved" = "public", facet: ContentFacet = "writings") {
  const entry = await repo.createEntry(owner, facet)
  expect(await repo.saveDraft(owner, entry.id, 1, draft({ title, ...patch }))).toMatchObject({ ok: true })
  await repo.setVisibility(owner, entry.id, visibility)
  const result = await repo.publish(owner, entry.id)
  if (!result.ok) throw new Error(JSON.stringify(result))
  return { id: entry.id, slug: result.slug }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name === "migration_lock.toml") continue
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
  await db.exec("SET TIME ZONE 'UTC'; SET ROLE app_user")
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) })
  repo = new PrismaContentRepository(() => prisma)
}, 60_000)

beforeEach(async () => {
  await asSuperuser("DELETE FROM content_entries")
  await asSuperuser("DELETE FROM content_assets")
})

afterAll(async () => {
  await prisma?.$disconnect()
  await db?.close()
})

describe("creating and editing", () => {
  it("creates a restricted, empty draft at the end of its facet", async () => {
    const first = await repo.createEntry(owner, "projects")
    const second = await repo.createEntry(owner, "projects")
    expect(first).toMatchObject({
      facet: "projects",
      status: "draft",
      visibility: "approved",
      revision: 1,
      hasUnpublishedChanges: true,
      publishedAt: null,
      draft: emptyDraft("projects"),
      assets: [],
    })
    expect((await repo.listForOwner(owner)).map((e) => e.id)).toEqual([first.id, second.id])
    expect(await repo.getForEditing(owner, first.id)).toEqual(first)
  })

  it("saves a draft, one revision up, and reads it back with its assets", async () => {
    const image = await newImage()
    const { id } = await repo.createEntry(owner, "writings")
    const data = draft({ slug: "mi-escrito", title: "Mi escrito", dateLabel: "Hoy", summary: "S", body: showing(image.id) })
    expect(await repo.saveDraft(owner, id, 1, data)).toEqual({ ok: true, revision: 2, updatedAt: expect.stringMatching(/^\d{4}-.*Z$/) })
    expect(await repo.getForEditing(owner, id)).toMatchObject({ revision: 2, draft: data, assets: [image] })
  })

  it("does not overwrite what another tab saved: the late save gets the current revision and changes nothing", async () => {
    const { id } = await repo.createEntry(owner, "writings")
    expect(await repo.saveDraft(owner, id, 1, draft({ title: "Pestaña A" }))).toMatchObject({ ok: true, revision: 2 })
    const before = await stored()
    expect(await repo.saveDraft(owner, id, 1, draft({ title: "Pestaña B" }))).toEqual({ ok: false, error: "conflict", revision: 2 })
    expect(await stored()).toEqual(before)
  })

  it("lets exactly one of two saves at the same time through", async () => {
    const { id } = await repo.createEntry(owner, "writings")
    const results = await Promise.all([repo.saveDraft(owner, id, 1, draft({ title: "A" })), repo.saveDraft(owner, id, 1, draft({ title: "B" }))])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect((await repo.getForEditing(owner, id))?.revision).toBe(2)
  })

  it("answers not_found for an unknown entry, and invalid for project fields on another facet, storing nothing", async () => {
    expect(await repo.saveDraft(owner, UNKNOWN, 1, draft({}))).toEqual({ ok: false, error: "not_found" })
    expect(await repo.getForEditing(owner, UNKNOWN)).toBeNull()
    const { id } = await repo.createEntry(owner, "writings")
    const project = await repo.createEntry(owner, "projects")
    const before = await stored()
    expect(await repo.saveDraft(owner, id, 1, { ...draft({}), project: emptyDraft("projects").project })).toEqual({ ok: false, error: "invalid" })
    expect(await repo.saveDraft(owner, project.id, 1, draft({}))).toEqual({ ok: false, error: "invalid" })
    expect(await stored()).toEqual(before)
  })
})

describe("publishing", () => {
  it("stores the published copy with an address from the title, and the assets it uses", async () => {
    const image = await newImage()
    const { id, slug } = await published("Un Título Ñoño", { dateLabel: "2026", summary: "Resumen", body: showing(image.id) })
    expect(slug).toBe("un-titulo-nono")
    const [row] = await asSuperuser("SELECT status::text AS status, slug, title, asset_ids, published_revision FROM content_entries WHERE id = $1", [id])
    expect(row).toEqual({ status: "published", slug, title: "Un Título Ñoño", asset_ids: [image.id], published_revision: 2 })
    expect(await repo.getForEditing(owner, id)).toMatchObject({ status: "published", hasUnpublishedChanges: false, publishedAt: expect.any(String) })
  })

  it("does not show later draft edits until they are published", async () => {
    const image = await newImage()
    const { id, slug } = await published("Primera versión", { body: doc("Lo publicado.") })
    await repo.saveDraft(owner, id, 2, draft({ slug: "otra-direccion", title: "SECRETO", summary: "SECRETO", body: { ...showing(image.id), blocks: [{ type: "image", assetId: image.id }, { type: "quote", content: [{ text: "SECRETO" }] }] } }))
    for (const handle of [null, "ana"]) {
      expect(JSON.stringify(await repo.listPublished(handle, "writings"))).not.toContain("SECRETO")
      const read = await repo.getPublished(handle, "writings", slug)
      expect(read).toMatchObject({ title: "Primera versión", body: doc("Lo publicado."), assets: [] })
      expect(await repo.getPublished(handle, "writings", "otra-direccion")).toBeNull()
    }
    expect((await repo.listForOwner(owner))[0]).toMatchObject({ title: "SECRETO", hasUnpublishedChanges: true })

    expect(await repo.publish(owner, id)).toEqual({ ok: true, slug: "otra-direccion" })
    expect(await repo.getPublished(null, "writings", "otra-direccion")).toMatchObject({ title: "SECRETO", assets: [image] })
  })

  it("keeps the address when only the title changes", async () => {
    const { id, slug } = await published("Antes")
    await repo.saveDraft(owner, id, 2, draft({ title: "Después" }))
    expect(await repo.publish(owner, id)).toEqual({ ok: true, slug })
  })

  it("says everything that is missing, and publishes nothing", async () => {
    const audio = await repo.createAsset(owner, { kind: "audio", publicId: `content/${++counter}`, format: "mp3", bytes: 10, width: null, height: null, durationMs: 1000, alt: "", caption: "" })
    const { id } = await repo.createEntry(owner, "projects")
    const body: ContentDocument = {
      version: 1,
      blocks: [{ type: "image", assetId: UNKNOWN }, { type: "image", assetId: audio.id }, ...linking(UNKNOWN).blocks],
      annotations: linking(UNKNOWN).annotations,
    }
    await repo.saveDraft(owner, id, 1, { ...emptyDraft("projects"), body })
    const before = await stored()
    expect(await repo.publish(owner, id)).toEqual({
      ok: false,
      error: "not_ready",
      issues: [
        { field: "title", code: "required" },
        { field: "summary", code: "required" },
        { field: "role", code: "required" },
        { field: "period", code: "required" },
        { field: "stack", code: "required" },
        { field: "body", code: "asset_missing", id: UNKNOWN },
        { field: "body", code: "asset_kind", id: audio.id },
        { field: "body", code: "entry_missing", id: UNKNOWN },
      ],
    })
    expect(await stored()).toEqual(before)
  })

  it("refuses an address another entry of the facet has, and publishes nothing", async () => {
    await published("Repetido")
    const { id } = await repo.createEntry(owner, "writings")
    await repo.saveDraft(owner, id, 1, draft({ title: "Repetido" }))
    const before = await stored()
    expect(await repo.publish(owner, id)).toEqual({ ok: false, error: "slug_taken", slug: "repetido" })
    expect(await stored()).toEqual(before)
    // Free in another facet.
    expect((await published("Repetido", {}, "public", "stories")).slug).toBe("repetido")
  })

  it("does not publish a draft another tab has moved past, when it is told which one", async () => {
    const { id } = await repo.createEntry(owner, "writings")
    await repo.saveDraft(owner, id, 1, draft({ title: "A" }))
    const before = await stored()
    expect(await repo.publish(owner, id, 1)).toEqual({ ok: false, error: "conflict", revision: 2 })
    expect(await stored()).toEqual(before)
    expect(await repo.publish(owner, id, 2)).toMatchObject({ ok: true })
    expect(await repo.publish(owner, UNKNOWN)).toEqual({ ok: false, error: "not_found" })
  })

  it("round-trips a project's fields", async () => {
    const project = { role: "Rol", period: "2026", stack: [{ name: "Zeta", items: ["b", "a"] }, { name: "Alfa", items: ["c"] }], logo: "/projects/x/logo.svg", mark: null }
    const { slug } = await published("Un proyecto", { summary: "S", project }, "public", "projects")
    expect((await repo.getPublished(null, "projects", slug))?.project).toEqual(project)
    expect((await repo.listPublished(null, "projects"))[0].project).toEqual(project)
  })
})

describe("who sees what", () => {
  it("shows a restricted entry to an approved visitor only: a guest's answer is the one for no entry at all", async () => {
    const image = await newImage()
    const { slug, id } = await published("Privado", { body: showing(image.id) }, "approved")
    expect(await repo.listPublished(null, "writings")).toEqual([])
    expect(await repo.getPublished(null, "writings", slug)).toBeNull()
    expect(await repo.getPublished("", "writings", slug)).toBeNull()
    expect((await repo.listPublished("ana", "writings")).map((e) => e.id)).toEqual([id])
    expect(await repo.getPublished("ana", "writings", slug)).toMatchObject({ id, visibility: "approved", assets: [image] })
  })

  it("applies a change of visibility at once, both ways", async () => {
    const { id, slug } = await published("Cambia")
    expect(await repo.setVisibility(owner, id, "approved")).toBe(true)
    expect(await repo.getPublished(null, "writings", slug)).toBeNull()
    expect(await repo.setVisibility(owner, id, "public")).toBe(true)
    expect(await repo.getPublished(null, "writings", slug)).not.toBeNull()
    expect(await repo.setVisibility(owner, UNKNOWN, "public")).toBe(false)
  })

  it.each(["draft", "archived"] as const)("hides an entry that goes back to %s from everyone but the owner, who keeps it", async (status) => {
    const { id, slug } = await published("Sale")
    expect(await repo.setStatus(owner, id, status)).toBe(true)
    for (const handle of [null, "ana"]) {
      expect(await repo.listPublished(handle, "writings")).toEqual([])
      expect(await repo.getPublished(handle, "writings", slug)).toBeNull()
    }
    expect((await repo.listForOwner(owner))[0]).toMatchObject({ id, status, title: "Sale" })
    expect(await repo.publish(owner, id)).toEqual({ ok: true, slug })
    expect(await repo.setStatus(owner, UNKNOWN, status)).toBe(false)
  })

  it("links to an entry the reader can see, and gives plain text for one they cannot, with no trace of it", async () => {
    const target = await published("Destino", {}, "approved")
    const { slug } = await published("Origen", { body: linking(target.id) })

    const approved = await repo.getPublished("ana", "writings", slug)
    expect(approved?.links).toEqual({ [target.id]: { id: target.id, facet: "writings", slug: "destino", title: "Destino" } })
    expect(Object.values(approved!.body.annotations)).toEqual([{ type: "entry", entryId: target.id }])

    const guest = await repo.getPublished(null, "writings", slug)
    expect(guest).toMatchObject({ body: doc("Mira esto."), links: {} })
    expect(JSON.stringify(guest)).not.toMatch(new RegExp(`${target.id}|destino`, "i"))

    // Unpublished, nobody can: not even the approved visitor.
    await repo.setStatus(owner, target.id, "draft")
    expect(await repo.getPublished("ana", "writings", slug)).toMatchObject({ body: doc("Mira esto."), links: {} })
  })

  it("gives readers no order number, status, revision or count, which would tell that hidden entries exist", async () => {
    const { slug } = await published("Uno")
    const keys = ["assets", "body", "dateLabel", "facet", "id", "links", "minutes", "project", "publishedAt", "slug", "summary", "title", "visibility"]
    expect(Object.keys((await repo.getPublished(null, "writings", slug))!).sort()).toEqual(keys)
    const listed = keys.filter((key) => !["assets", "body", "links"].includes(key))
    expect(Object.keys((await repo.listPublished(null, "writings"))[0]).sort()).toEqual(listed)
  })
})

describe("the owner's files", () => {
  it("are found by id and by where they are, and only the ones that exist", async () => {
    const image = await newImage()
    expect(await repo.findAssets(owner, [image.id, UNKNOWN])).toEqual([image])
    expect(await repo.findAssets(owner, [])).toEqual([])
    expect(await repo.findAssetByPublicId(owner, image.publicId)).toEqual(image)
    expect(await repo.findAssetByPublicId(owner, "content/otro")).toBeNull()
  })

  it("change their description, and nothing else, at once for the readers", async () => {
    const image = await newImage()
    const { slug } = await published("Con foto", { body: showing(image.id) })
    expect(await repo.describeAsset(owner, image.id, "Otra cosa")).toBe(true)
    expect((await repo.getPublished(null, "writings", slug))?.assets).toEqual([{ ...image, alt: "Otra cosa" }])
    const before = await stored()
    expect(await repo.describeAsset(owner, UNKNOWN, "x")).toBe(false)
    expect(await stored()).toEqual(before)
  })
})

describe("the order", () => {
  it("follows the owner's list, the entries left out after it, and changes nothing if one is not of the facet", async () => {
    const [a, b, c] = [await published("A"), await published("B"), await published("C")]
    const other = await published("Otra", {}, "public", "stories")
    const titles = async () => (await repo.listPublished(null, "writings")).map((e) => e.title)
    expect(await titles()).toEqual(["A", "B", "C"])
    expect(await repo.reorder(owner, "writings", [c.id, a.id])).toBe(true)
    expect(await titles()).toEqual(["C", "A", "B"])
    for (const wrong of [[b.id, other.id], [b.id, UNKNOWN]]) expect(await repo.reorder(owner, "writings", wrong)).toBe(false)
    expect(await titles()).toEqual(["C", "A", "B"])
  })
})

describe("the owner's proof", () => {
  it("is asked by every method that writes or reads drafts: a forged one is refused and nothing changes", async () => {
    const { id } = await published("Intacto")
    const before = await stored()
    const attempts: (() => Promise<unknown>)[] = [
      () => repo.createEntry(forged, "now"),
      () => repo.saveDraft(forged, id, 2, draft({ title: "x" })),
      () => repo.publish(forged, id),
      () => repo.setStatus(forged, id, "archived"),
      () => repo.setVisibility(forged, id, "public"),
      () => repo.reorder(forged, "writings", [id]),
      () => repo.listForOwner(forged),
      () => repo.getForEditing(forged, id),
      () => repo.createAsset(forged, { kind: "image", publicId: "x", format: "jpg", bytes: 1, width: 1, height: 1, durationMs: null, alt: "", caption: "" }),
      () => repo.findAssets(forged, [UNKNOWN]),
      () => repo.findAssetByPublicId(forged, "x"),
      () => repo.describeAsset(forged, UNKNOWN, "x"),
    ]
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(/currentOwner/)
    expect(await stored()).toEqual(before)
  })
})
