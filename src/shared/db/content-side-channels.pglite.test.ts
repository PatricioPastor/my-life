// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, expect, it } from "vitest"

const DIR = path.join(process.cwd(), "prisma", "migrations")
const REAL = "00000000-0000-4000-8000-000000000001"
let db: PGlite

/** What app_user gets for a statement, as rows or as the error's code and message; always rolled back. */
async function guest(sql: string, owner?: string) {
  let outcome: unknown
  await db.transaction(async (tx) => {
    await tx.exec("SET LOCAL ROLE app_user")
    if (owner !== undefined) await tx.query("SELECT set_config('app.owner', $1, true)", [owner])
    outcome = await tx.query(sql).then((r) => r.rows, (e: { code?: string; message: string }) => `${e.code} ${e.message}`)
    await tx.rollback()
  })
  return outcome
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(DIR).sort()) {
    if (name !== "migration_lock.toml") await db.exec(readFileSync(path.join(DIR, name, "migration.sql"), "utf8"))
  }
  await db.exec(`INSERT INTO content_entries (id, facet, slug) VALUES ('${REAL}', 'now', 'secreto');
    INSERT INTO content_drafts (entry_id, body) VALUES ('${REAL}', '{}');
    INSERT INTO content_assets (kind, public_id, format, bytes, width, height) VALUES ('image', 'secreto', 'jpg', 1, 1, 1)`)
}, 60_000)
afterAll(() => db?.close())

// S2: a unique or foreign key violation would tell a guest that something hidden exists.
it.each(["", "ON CONFLICT DO NOTHING"])("answers a guest's insert the same for a taken and a free key (%s)", async (tail) => {
  const entry = (slug: string) => `INSERT INTO content_entries (facet, slug) VALUES ('now', '${slug}') ${tail}`
  const asset = (id: string) =>
    `INSERT INTO content_assets (kind, public_id, format, bytes, width, height) VALUES ('image', '${id}', 'jpg', 1, 1, 1) ${tail}`
  const draft = (id: string) => `INSERT INTO content_drafts (entry_id, body) VALUES ('${id}', '{}') ${tail}`
  const free = REAL.replace(/1$/, "2")
  for (const [taken, other] of [
    [entry("secreto"), entry("libre")],
    [asset("secreto"), asset("libre")],
    [draft(REAL), draft(free)],
  ]) {
    const answer = await guest(taken)
    expect(answer).toMatch(/^42501 new row violates row-level security/)
    expect(await guest(other)).toBe(answer)
  }
})

// S7: only the exact setting opens anything.
it.each(["", "ON", "On", "true", "1", " on", "on ", "on\n"])("shows nothing hidden with app.owner = %j", async (value) => {
  for (const table of ["content_entries", "content_drafts", "content_assets"]) {
    expect(await guest(`SELECT 1 FROM ${table}`, value)).toEqual([])
  }
})
