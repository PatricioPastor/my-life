// @vitest-environment node
/** Who can reach an asset, through the real migrations, grants and row-level security, on PGlite, as app_user. */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaPGlite } from "pglite-prisma-adapter"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClient } from "@/generated/prisma/client"
import { verifyOwner, type VerifiedOwner } from "@/shared/db/verified-owner"

vi.mock("server-only", () => ({}))

import { emptyDraft } from "../../entry-draft"
import { PrismaContentRepository } from "../../prisma-content-repository"
import { PrismaAssetFinder } from "./find-asset"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")
const owner = verifyOwner({ username: "patricio", approval: "approved", isOwner: true })!
let db: PGlite
let prisma: PrismaClient
let repo: PrismaContentRepository
let finder: PrismaAssetFinder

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
  finder = new PrismaAssetFinder(() => prisma)
}, 60_000)
afterAll(async () => {
  await prisma?.$disconnect()
  await db?.close()
})
beforeEach(async () => {
  await db.exec("RESET ROLE; DELETE FROM content_entries; DELETE FROM content_assets; SET ROLE app_user")
})

let counter = 0
const newAsset = () =>
  repo.createAsset(owner, { kind: "image", publicId: `content/${++counter}`, format: "jpg", bytes: 10, width: 4, height: 3, durationMs: null, alt: "", caption: "" })

/** An entry whose draft shows the asset. */
async function entryWith(assetId: string) {
  const { id } = await repo.createEntry(owner, "stories")
  await save(id, 1, assetId)
  return id
}
const save = (id: string, revision: number, assetId: string | null, title = "Una historia") =>
  repo.saveDraft(owner, id, revision, {
    ...emptyDraft("stories"),
    title,
    body: { version: 1, blocks: assetId ? [{ type: "image", assetId }] : [{ type: "paragraph", content: [{ text: "Nada." }] }], annotations: {} },
  })
const who = async (id: string) => ({
  guest: (await finder.asReader(null, id)) !== null,
  approved: (await finder.asReader("ana", id)) !== null,
  owner: (await finder.asOwner(owner, id)) !== null,
})

const NOBODY_ELSE = { guest: false, approved: false, owner: true }

describe("PrismaAssetFinder", () => {
  it("follows the entry through every state: the same asset, asked for again", async () => {
    const asset = await newAsset()
    expect(await who(asset.id)).toEqual(NOBODY_ELSE)
    const id = await entryWith(asset.id)
    expect(await who(asset.id)).toEqual(NOBODY_ELSE)

    await repo.publish(owner, id)
    expect(await who(asset.id)).toEqual({ guest: false, approved: true, owner: true })
    await repo.setVisibility(owner, id, "public")
    expect(await who(asset.id)).toEqual({ guest: true, approved: true, owner: true })
    await repo.setVisibility(owner, id, "approved")
    expect(await who(asset.id)).toEqual({ guest: false, approved: true, owner: true })
    await repo.setVisibility(owner, id, "public")
    for (const status of ["archived", "draft"] as const) {
      await repo.setStatus(owner, id, status)
      expect(await who(asset.id), status).toEqual(NOBODY_ELSE)
      await repo.publish(owner, id)
    }
    // Taken out of the text: it goes when that is published, not before.
    await save(id, 2, null)
    expect((await who(asset.id)).guest).toBe(true)
    await repo.publish(owner, id)
    expect(await who(asset.id)).toEqual(NOBODY_ELSE)
  })

  it("lets a guest see an asset a public entry shares with a restricted one", async () => {
    const asset = await newAsset()
    const [open, closed] = [await entryWith(asset.id), await entryWith(asset.id)]
    await repo.setVisibility(owner, open, "public")
    const other = await repo.publish(owner, open)
    expect(other.ok).toBe(true)
    await save(closed, 2, asset.id)
    expect((await who(asset.id)).guest).toBe(true)
  })

  it("follows two published entries that share it: closing the public one takes it from guests only", async () => {
    const asset = await newAsset()
    const [open, closed] = [await entryWith(asset.id), await entryWith(asset.id)]
    await save(closed, 2, asset.id, "Otra historia")
    await repo.setVisibility(owner, open, "public")
    for (const id of [open, closed]) expect((await repo.publish(owner, id)).ok).toBe(true)
    expect(await who(asset.id)).toEqual({ guest: true, approved: true, owner: true })
    await repo.setVisibility(owner, open, "approved")
    expect(await who(asset.id)).toEqual({ guest: false, approved: true, owner: true })
    // And taking that one away altogether leaves it with the other's readers.
    await repo.setStatus(owner, open, "archived")
    expect(await who(asset.id)).toEqual({ guest: false, approved: true, owner: true })
    await repo.setStatus(owner, closed, "archived")
    expect(await who(asset.id)).toEqual(NOBODY_ELSE)
  })

  it("gives the whole asset for the server to sign, and null for an id there is not", async () => {
    const asset = await newAsset()
    expect(await finder.asOwner(owner, asset.id)).toEqual(asset)
    expect(await who("00000000-0000-4000-8000-0000000000ff")).toEqual({ guest: false, approved: false, owner: false })
  })

  it("refuses an owner nobody verified, and takes an empty handle for a guest", async () => {
    const asset = await newAsset()
    await expect(finder.asOwner({ handle: "patricio" } as unknown as VerifiedOwner, asset.id)).rejects.toThrow()
    const id = await entryWith(asset.id)
    await repo.publish(owner, id)
    expect(await finder.asReader("", asset.id)).toBeNull()
  })
})
