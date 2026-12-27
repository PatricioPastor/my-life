// @vitest-environment node
/** The import over the real migrations, on PGlite, as the owner role; what it leaves is read back through the site's repository. */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaPGlite } from "pglite-prisma-adapter"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClient } from "@/generated/prisma/client"
import { verifyOwner } from "@/shared/db/verified-owner"

vi.mock("server-only", () => ({}))

import { plainText } from "@/features/content"
import { PrismaContentRepository } from "@/features/content/prisma-content-repository"
import { importProjects, type ImportDb } from "./import-projects"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")
const VOLTAICCO = { path: "content/projects/voltaicco.md", markdown: readFileSync(path.join(process.cwd(), "src/features/studio/import/fixtures/voltaicco.md"), "utf8") }
const other = (over = "") => ({
  path: "content/projects/otro.md",
  markdown: `---\nslug: otro\ntitle: Otro\nupdated: 2025-03-02\nrole: Diseño\nperiod: 2025\nsummary: Algo.\nstack:\n  Uno: [a]\norder: 2\n${over}---\n\nHola *a* **todos**.\n\n## Más\n\n> Cita\n\n---\n\nFin.\n`,
})
const owner = verifyOwner({ username: "patricio", approval: "approved", isOwner: true })!

let db: PGlite
let prisma: PrismaClient
let importDb: ImportDb
let lines: string[]

const run = (files: { path: string; markdown: string }[], apply: boolean) => {
  lines = []
  return importProjects({ db: importDb, files, apply, out: (line) => lines.push(line) })
}
const stored = async () => (await db.query("SELECT * FROM content_entries ORDER BY slug")).rows
const reading = async <T>(read: (repo: PrismaContentRepository) => Promise<T>) => {
  await db.exec("SET ROLE app_user")
  try {
    return await read(new PrismaContentRepository(() => prisma))
  } finally {
    await db.exec("RESET ROLE")
  }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name !== "migration_lock.toml") await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
  await db.exec("SET TIME ZONE 'UTC'")
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) })
  importDb = {
    transaction: (fn) => db.transaction((tx) => fn({ query: async (sql, params) => ({ rows: (await tx.query(sql, params)).rows as never[] }) })) as never,
  }
}, 60_000)
beforeEach(async () => void (await db.exec("DELETE FROM content_entries")))
afterAll(async () => {
  await prisma?.$disconnect()
  await db?.close()
})

describe("importing the projects", () => {
  it("writes nothing unless it is told to, and says what it would do", async () => {
    expect(await run([VOLTAICCO], false)).toBe(0)
    expect(await stored()).toEqual([])
    expect(lines).toEqual(["Would create voltaicco (Voltaicco, order 1).", "Dry run: nothing was written. Add --apply to write it."])
  })

  it("publishes each one for everyone, with its address, order and content", async () => {
    expect(await run([other(), VOLTAICCO], true)).toBe(0)
    expect(lines).toEqual(["Created voltaicco (Voltaicco, order 1).", "Created otro (Otro, order 2)."])

    const listed = await reading((repo) => repo.listPublished(null, "projects"))
    expect(listed.map((entry) => entry.slug)).toEqual(["voltaicco", "otro"])
    expect(listed[0]).toMatchObject({
      title: "Voltaicco",
      visibility: "public",
      summary: "Monitor de UPS para electrodependientes.",
      project: {
        role: "Proyecto IoT · diseño y desarrollo",
        period: "2026",
        logo: "/projects/voltaicco/logo.svg",
        mark: "/projects/voltaicco/mark.svg",
      },
      // The date the site's map gives search engines stays the one in the file.
      publishedAt: "2026-10-07T00:00:00.000Z",
    })
    expect(listed[0].project?.stack.map((group) => group.name)).toEqual(["Frontend", "Backend", "Dependencias", "Testing", "Infraestructura"])

    const entry = await reading((repo) => repo.getPublished(null, "projects", "otro"))
    expect(entry).toMatchObject({ project: { period: "2025", logo: null, mark: null } })
    expect(entry?.body).toEqual({
      version: 1,
      blocks: [
        { type: "paragraph", content: [{ text: "Hola " }, { text: "a", em: true }, { text: " " }, { text: "todos", strong: true }, { text: "." }] },
        { type: "heading", level: 2, content: [{ text: "Más" }] },
        { type: "quote", content: [{ text: "Cita" }] },
        { type: "separator" },
        { type: "paragraph", content: [{ text: "Fin." }] },
      ],
      annotations: {},
    })
    const voltaicco = await reading((repo) => repo.getPublished(null, "projects", "voltaicco"))
    expect(plainText(voltaicco!.body)).toContain("MQTT pide una conexión que quede abierta")
  })

  it("leaves an entry the editor opens with nothing pending, saves and publishes at the same address", async () => {
    await run([VOLTAICCO], true)
    await reading(async (repo) => {
      const [{ id }] = await repo.listForOwner(owner)
      const entry = (await repo.getForEditing(owner, id))!
      expect(entry).toMatchObject({ status: "published", slug: "voltaicco", hasUnpublishedChanges: false, revision: 1 })
      expect(entry.draft.body).toEqual((await repo.getPublished(null, "projects", "voltaicco"))!.body)
      expect(await repo.saveDraft(owner, id, 1, { ...entry.draft, title: "Voltaicco 2" })).toMatchObject({ ok: true, revision: 2 })
      expect(await repo.publish(owner, id, 2)).toEqual({ ok: true, slug: "voltaicco" })
    })
  })

  it("skips an address that is taken, whatever state it is in, and can be run again", async () => {
    await run([VOLTAICCO], true)
    await db.exec("UPDATE content_entries SET title = 'Editado', status = 'archived'")
    const before = await stored()
    expect(await run([VOLTAICCO], true)).toBe(0)
    expect(lines).toEqual(["Skipped voltaicco: it already exists (archived).", "Nothing to do."])
    expect(await stored()).toEqual(before)
    await run([VOLTAICCO, other()], true)
    expect((await stored()).map((row) => (row as { slug: string }).slug)).toEqual(["otro", "voltaicco"])
  })

  it("does not mistake another star's entry for a project", async () => {
    await reading(async (repo) => {
      const { id, draft } = await repo.createEntry(owner, "stories")
      await repo.saveDraft(owner, id, 1, { ...draft, title: "Voltaicco", body: { version: 1, blocks: [{ type: "quote", content: [{ text: "a" }] }], annotations: {} } })
      await repo.publish(owner, id)
    })
    await run([VOLTAICCO], true)
    expect(await stored()).toHaveLength(2)
  })

  it("writes all or nothing: a file the format refuses stops it before the database, naming it", async () => {
    await expect(run([VOLTAICCO, other("logo: /x.svg\n")], true)).rejects.toThrow("content/projects/otro.md")
    const long = other()
    await expect(run([VOLTAICCO, { ...long, markdown: long.markdown.replace("title: Otro", `title: ${"x".repeat(161)}`) }], true)).rejects.toThrow(/otro.*title/)
    expect(await stored()).toEqual([])
  })

  it("undoes everything when the database fails half way", async () => {
    let writes = 0
    const failing: ImportDb = {
      transaction: (fn) =>
        importDb.transaction((tx) =>
          fn({
            query: (sql, params) => {
              if (sql.includes("INSERT") && ++writes === 3) throw new Error("lost")
              return tx.query(sql, params)
            },
          }),
        ),
    }
    await expect(importProjects({ db: failing, files: [VOLTAICCO, other()], apply: true, out: () => {} })).rejects.toThrow("lost")
    expect(await stored()).toEqual([])
  })
})
