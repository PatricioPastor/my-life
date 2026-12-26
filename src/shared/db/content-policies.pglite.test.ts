// @vitest-environment node
/**
 * The content tables' grants, policies and constraints against a real PostgreSQL (PGlite) with every migration applied,
 * in raw SQL as the runtime roles: what the database allows whatever the application code asks. See
 * migrations.pglite.test.ts for what PGlite models and what it does not.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const PUBLIC = id(1)
const RESTRICTED = id(2)
const DRAFT = id(3)
const ARCHIVED = id(4)
const ASSET_PUBLIC = id(11)
const ASSET_RESTRICTED = id(12)
const ASSET_DRAFT = id(13)
const ASSET_ARCHIVED = id(14)
const ASSET_UNUSED = id(15)

type Tx = Pick<PGlite, "query">
type Outcome = { ok: true; rows: Record<string, unknown>[]; affected: number } | { ok: false; code?: string; message: string }
interface Who {
  role?: "app_user" | "auth_user"
  handle?: string
  owner?: string
}
const ANONYMOUS: Who = { handle: "" }
const UNSET: Who = {}
const VISITOR: Who = { handle: "ana" }
const OWNER: Who = { handle: "patricio", owner: "on" }
const NOT_OWNERS: [string, Who][] = [
  ["app_user without settings", UNSET],
  ["an anonymous visitor", ANONYMOUS],
  ["an approved visitor", VISITOR],
  ["an owner setting that is not on", { handle: "ana", owner: "off" }],
  ["an empty owner setting", { handle: "ana", owner: "" }],
]

let db: PGlite

/** Runs one statement in its own transaction as `who`, then rolls it back. */
async function as(who: Who, sql: string, params: unknown[] = []): Promise<Outcome> {
  let outcome: Outcome | undefined
  await db.transaction(async (tx) => {
    try {
      await tx.exec(`SET LOCAL ROLE ${who.role ?? "app_user"}`)
      if (who.handle !== undefined) await tx.query("SELECT set_config('app.handle', $1, true)", [who.handle])
      if (who.owner !== undefined) await tx.query("SELECT set_config('app.owner', $1, true)", [who.owner])
      const result = await (tx as Tx).query<Record<string, unknown>>(sql, params)
      outcome = { ok: true, rows: result.rows, affected: result.affectedRows ?? 0 }
    } catch (error) {
      const { code, message } = error as { code?: string; message: string }
      outcome = { ok: false, code, message }
    }
    await tx.rollback()
  })
  return outcome!
}

const ids = async (who: Who, table: string, column = "id") => {
  const result = await as(who, `SELECT ${column} AS id FROM ${table} ORDER BY 1`)
  if (!result.ok) throw new Error(result.message)
  return result.rows.map((r) => r.id)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name === "migration_lock.toml") continue
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
  for (const asset of [ASSET_PUBLIC, ASSET_RESTRICTED, ASSET_DRAFT, ASSET_ARCHIVED, ASSET_UNUSED]) {
    await db.query(
      `INSERT INTO content_assets (id, kind, public_id, format, bytes, width, height) VALUES ($1::uuid, 'image', 'pid-' || $1::text, 'jpg', 10, 4, 3)`,
      [asset],
    )
  }
  const seed = async (entry: string, slug: string, status: string, visibility: string, asset: string) => {
    await db.query(
      `INSERT INTO content_entries (id, facet, slug, status, visibility, title, body, asset_ids, published_at)
       VALUES ($1, 'writings', $2, $3::content_status, $4::content_visibility, 'title', '{"version":1}', ARRAY[$5]::uuid[], now())`,
      [entry, slug, status, visibility, asset],
    )
    await db.query(`INSERT INTO content_drafts (entry_id, title, body) VALUES ($1, 'secret draft', '{"version":1}')`, [entry])
  }
  await seed(PUBLIC, "public", "published", "public", ASSET_PUBLIC)
  await seed(RESTRICTED, "restricted", "published", "approved", ASSET_RESTRICTED)
  await seed(DRAFT, "draft", "draft", "public", ASSET_DRAFT)
  await seed(ARCHIVED, "archived", "archived", "public", ASSET_ARCHIVED)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe("reading content", () => {
  it("shows a guest, and app_user without settings, only the public published entry and its asset", async () => {
    for (const who of [ANONYMOUS, UNSET]) {
      expect(await ids(who, "content_entries")).toEqual([PUBLIC])
      expect(await ids(who, "content_assets")).toEqual([ASSET_PUBLIC])
    }
  })

  it("adds the restricted published entry and its asset for an approved visitor, and nothing else", async () => {
    expect(await ids(VISITOR, "content_entries")).toEqual([PUBLIC, RESTRICTED])
    expect(await ids(VISITOR, "content_assets")).toEqual([ASSET_PUBLIC, ASSET_RESTRICTED])
  })

  it.each(NOT_OWNERS)("never shows a draft to %s, not by id, not joined, not counted", async (_label, who) => {
    expect(await ids(who, "content_drafts", "entry_id")).toEqual([])
    const joined = await as(who, `SELECT d.title FROM content_entries e JOIN content_drafts d ON d.entry_id = e.id WHERE e.id = $1`, [PUBLIC])
    expect(joined).toMatchObject({ ok: true, rows: [] })
    expect(await as(who, `SELECT count(*)::int AS n FROM content_drafts`)).toMatchObject({ rows: [{ n: 0 }] })
  })

  it("shows everything to the owner, drafts and unused assets included", async () => {
    expect(await ids(OWNER, "content_entries")).toEqual([PUBLIC, RESTRICTED, DRAFT, ARCHIVED])
    expect(await ids(OWNER, "content_drafts", "entry_id")).toEqual([PUBLIC, RESTRICTED, DRAFT, ARCHIVED])
    expect(await ids(OWNER, "content_assets")).toHaveLength(5)
  })

  it("forgets the owner setting when the transaction ends, on the same connection", async () => {
    await as(OWNER, "SELECT 1")
    expect(await ids(UNSET, "content_drafts", "entry_id")).toEqual([])
  })

  it("stops showing an asset as soon as the published entry no longer carries it", async () => {
    await db.query(`UPDATE content_entries SET asset_ids = '{}' WHERE id = $1`, [PUBLIC])
    try {
      expect(await ids(VISITOR, "content_assets")).toEqual([ASSET_RESTRICTED])
    } finally {
      await db.query(`UPDATE content_entries SET asset_ids = ARRAY[$2]::uuid[] WHERE id = $1`, [PUBLIC, ASSET_PUBLIC])
    }
  })
})

const insertEntry = `INSERT INTO content_entries (facet, slug, sort_order) VALUES ('now', 'nuevo', 1) RETURNING status::text AS status, visibility::text AS visibility`
const insertAsset = `INSERT INTO content_assets (kind, public_id, format, bytes, width, height) VALUES ('image', 'x', 'jpg', 1, 1, 1) RETURNING delivery_type`

describe("writing content", () => {
  it.each(NOT_OWNERS)("refuses every write from %s", async (_label, who) => {
    for (const insert of [insertEntry, insertAsset, `INSERT INTO content_drafts (entry_id, body) VALUES ('${DRAFT}', '{}')`]) {
      expect(await as(who, insert), insert).toMatchObject({ ok: false, code: "42501" })
    }
    // An update sees no row it may change, so it changes none.
    for (const update of [
      `UPDATE content_entries SET visibility = 'public', status = 'published'`,
      `UPDATE content_drafts SET title = 'x'`,
      `UPDATE content_assets SET alt = 'x'`,
    ]) {
      expect(await as(who, update), update).toMatchObject({ ok: true, affected: 0 })
    }
  })

  it("lets the owner create an entry, which starts as a restricted draft, and an asset, which is authenticated", async () => {
    expect(await as(OWNER, insertEntry)).toMatchObject({ ok: true, rows: [{ status: "draft", visibility: "approved" }] })
    expect(await as(OWNER, insertAsset)).toMatchObject({ ok: true, rows: [{ delivery_type: "authenticated" }] })
  })

  it.each([
    `DELETE FROM content_entries`,
    `DELETE FROM content_drafts`,
    `DELETE FROM content_assets`,
    `TRUNCATE content_entries CASCADE`,
    `UPDATE content_entries SET id = gen_random_uuid()`,
    `UPDATE content_entries SET facet = 'now'`,
    `UPDATE content_entries SET created_at = now()`,
    `UPDATE content_drafts SET entry_id = '${DRAFT}'`,
    `UPDATE content_assets SET public_id = 'other'`,
    `UPDATE content_assets SET delivery_type = 'upload'`,
    `INSERT INTO content_entries (facet, slug, status) VALUES ('now', 'x', 'published')`,
    `INSERT INTO content_entries (id, facet, slug) VALUES (gen_random_uuid(), 'now', 'x')`,
  ])("has no privilege for it, not even as the owner: %s", async (sql) => {
    expect(await as(OWNER, sql)).toMatchObject({ ok: false, code: "42501" })
  })

  it("gives auth_user nothing, even with the owner setting", async () => {
    for (const table of ["content_entries", "content_drafts", "content_assets"]) {
      expect(await as({ ...OWNER, role: "auth_user" }, `SELECT * FROM ${table}`), table).toMatchObject({ ok: false, code: "42501" })
    }
  })

  it("enables and forces row-level security on the three tables, with no DELETE policy", async () => {
    const { rows } = await db.query(
      `SELECT relname, relrowsecurity AND relforcerowsecurity AS forced FROM pg_class
       WHERE relname IN ('content_entries', 'content_drafts', 'content_assets') ORDER BY relname`,
    )
    expect(rows).toEqual(["content_assets", "content_drafts", "content_entries"].map((relname) => ({ relname, forced: true })))
    const policies = await db.query<{ cmd: string }>(`SELECT DISTINCT cmd FROM pg_policies WHERE tablename LIKE 'content\\_%' ORDER BY cmd`)
    expect(policies.rows.map((r) => r.cmd)).toEqual(["INSERT", "SELECT", "UPDATE"])
  })
})

describe("what the tables refuse to store", () => {
  it("keeps the slug kebab and unique in its facet", async () => {
    for (const slug of ["Mayus", "dos--guiones", "-x", "con espacio", "ñandu", ""]) {
      expect(await as(OWNER, `INSERT INTO content_entries (facet, slug) VALUES ('now', $1)`, [slug]), slug).toMatchObject({ ok: false, code: "23514" })
    }
    expect(await as(OWNER, `INSERT INTO content_entries (facet, slug) VALUES ('writings', 'public')`)).toMatchObject({ ok: false, code: "23505" })
    expect(await as(OWNER, `INSERT INTO content_entries (facet, slug) VALUES ('stories', 'public')`)).toMatchObject({ ok: true })
  })

  it.each([
    ["a title", "title = NULL"],
    ["a body", "body = NULL"],
    ["a body that is an object", `body = '[]'`],
    ["a publication date", "published_at = NULL"],
  ])("does not publish an entry without %s", async (_label, change) => {
    expect(await as(OWNER, `UPDATE content_entries SET ${change} WHERE id = $1`, [PUBLIC])).toMatchObject({ ok: false, code: "23514" })
  })

  it("does not publish a project without its fields, nor give them to another facet", async () => {
    const project = `INSERT INTO content_entries (facet, slug, status, title, body, published_at) VALUES ('projects', 'p', 'published', 't', '{}', now())`
    await expect(db.query(project)).rejects.toMatchObject({ code: "23514" })
    expect(await as(OWNER, `UPDATE content_entries SET project = '{}' WHERE id = $1`, [PUBLIC])).toMatchObject({ ok: false, code: "23514" })
  })

  it.each([
    ["an image without its size", `('image', 'a', 'jpg', 1, NULL, NULL, NULL)`],
    ["a video without its duration", `('video', 'a', 'mp4', 1, 4, 3, NULL)`],
    ["an audio with a size", `('audio', 'a', 'mp3', 1, 4, 3, 1000)`],
    ["an empty file", `('image', 'a', 'jpg', 0, 4, 3, NULL)`],
  ])("does not store %s", async (_label, values) => {
    const sql = `INSERT INTO content_assets (kind, public_id, format, bytes, width, height, duration_ms) VALUES ${values}`
    expect(await as(OWNER, sql)).toMatchObject({ ok: false, code: "23514" })
  })
})
