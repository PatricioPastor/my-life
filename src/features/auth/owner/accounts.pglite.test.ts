// @vitest-environment node
/**
 * The owner commands (scripts/accounts) against the real migrations on PGlite. The superuser stands in for the owner
 * (DIRECT_URL), which has BYPASSRLS on Neon.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { verifyPassword } from "better-auth/crypto"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { normalizeUsername } from "../username"
import { runAccountsCommand } from "./accounts"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")
const OLD_HASH = "old-salt:old-hash"

let db: PGlite

async function seed(username: string, approval: string, createdAt: string) {
  await db.query(
    `INSERT INTO users (id, name, email, username, approval, created_at, updated_at)
     VALUES ($1, $2, replace($2, '.', '-') || '@users.invalid', $2, $3::account_approval, $4::timestamptz, $4::timestamptz)`,
    [`u-${username}`, username, approval, createdAt],
  )
  await db.query(
    `INSERT INTO accounts (id, account_id, provider_id, user_id, password, updated_at) VALUES ($1, $2, 'credential', $2, $3, now())`,
    [`a-${username}`, `u-${username}`, OLD_HASH],
  )
  await db.query(
    `INSERT INTO sessions (id, token, user_id, expires_at, updated_at) VALUES ($1, $1, $2, now() + interval '1 day', now())`,
    [`s-${username}`, `u-${username}`],
  )
}

async function run(...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await runAccountsCommand(argv, {
    db,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    normalize: normalizeUsername,
  })
  return { code, out: out.join("\n"), err: err.join("\n") }
}

interface Row {
  username: string
  approval: string
  password: string
  sessions: number
}

const snapshot = async () =>
  (
    await db.query<Row>(
      `SELECT u.username, u.approval::text AS approval, a.password,
              (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id) AS sessions
       FROM users u JOIN accounts a ON a.user_id = u.id ORDER BY u.username`,
    )
  ).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name === "migration_lock.toml") continue
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
}, 60_000)

beforeEach(async () => {
  await db.exec("DELETE FROM users")
  await seed("old.approved", "approved", "2026-01-01T00:00:00Z")
  await seed("newer_pending", "pending", "2026-03-01T00:00:00Z")
  await seed("older_pending", "pending", "2026-02-01T00:00:00Z")
  await seed("gone", "rejected", "2026-01-15T00:00:00Z")
})

afterAll(async () => {
  await db?.close()
})

describe("accounts:list", () => {
  it("lists pending accounts first (oldest first), then the rest", async () => {
    const { code, out } = await run("list")
    expect(code).toBe(0)
    const order = out.split("\n").map((line) => line.trim().split(/\s+/).slice(0, 2).join(" "))
    expect(order).toEqual(["older_pending pending", "newer_pending pending", "old.approved approved", "gone rejected"])
  })
})

describe("accounts:approve and accounts:reject", () => {
  it("approves an account (the username normalized like at sign-in), keeping its sessions", async () => {
    const { code, out } = await run("approve", "@Older_Pending")
    expect(code).toBe(0)
    expect(out).toContain("older_pending")
    const row = (await snapshot()).find((r) => r.username === "older_pending")
    expect(row).toMatchObject({ approval: "approved", sessions: 1 })
  })

  it("rejects an account and removes its sessions", async () => {
    const { code } = await run("reject", "old.approved")
    expect(code).toBe(0)
    expect((await snapshot()).find((r) => r.username === "old.approved")).toMatchObject({ approval: "rejected", sessions: 0 })
  })

  it.each([["approve"], ["reject"], ["reset-password"]])("%s of an unknown username exits 1 with a message and changes nothing", async (command) => {
    const before = await snapshot()
    const { code, err, out } = await run(command, "nobody")
    expect(code).toBe(1)
    expect(err).toContain('No account "nobody"')
    expect(out).toBe("")
    expect(await snapshot()).toEqual(before)
  })
})

describe("accounts:reset-password", () => {
  it("stores a new random password in Better Auth's hash format, removes the sessions and prints it once", async () => {
    const { code, out } = await run("reset-password", "old.approved")
    expect(code).toBe(0)
    const password = /password: (\S+)/.exec(out)?.[1] ?? ""
    expect(password.length).toBeGreaterThanOrEqual(16)
    expect(out.split(password)).toHaveLength(2)
    const row = (await snapshot()).find((r) => r.username === "old.approved")!
    expect(row.sessions).toBe(0)
    expect(row.password).not.toBe(OLD_HASH)
    expect(await verifyPassword({ hash: row.password, password })).toBe(true)
    // Random every time.
    const again = /password: (\S+)/.exec((await run("reset-password", "old.approved")).out)?.[1]
    expect(again).not.toBe(password)
  })
})

describe("usage", () => {
  it.each([[[]], [["approve"]], [["frobnicate", "ana"]]])("exits 1 with the usage for %j and changes nothing", async (argv) => {
    const before = await snapshot()
    const { code, err } = await run(...argv)
    expect(code).toBe(1)
    expect(err).toContain("Usage")
    expect(await snapshot()).toEqual(before)
  })
})
