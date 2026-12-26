// @vitest-environment node
/**
 * Runs every migration, in order, against a real PostgreSQL (PGlite: Postgres compiled to WASM, in memory, offline)
 * and checks the row-level security the application relies on, as the runtime role.
 *
 * What PGlite models faithfully: parsing and planning (including the policy expansion that raised "infinite recursion
 * detected in policy" for a policy that subqueried its own table), policies, column grants, constraints, foreign keys
 * and triggers, and SECURITY DEFINER functions.
 *
 * What it cannot model, and the stand-in:
 *  - Neon's owner role has BYPASSRLS but is not a superuser. PGlite's only login role is a superuser, which bypasses
 *    row-level security too. The effect that matters here (the owner of a SECURITY DEFINER function is not filtered by
 *    the FORCEd policies) is the same. Privileges the owner would lack as a non-superuser are not exercised.
 *  - `_prisma_migrations` is created by Prisma itself before the first migration, so the test creates a stub of it.
 *  - A single connection: every check is its own transaction, rolled back, with `SET LOCAL ROLE app_user` and
 *    `set_config('app.handle', ..., true)`, the shape `withVisitor` uses.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")

const APPROVED = "00000000-0000-4000-8000-000000000001" // alice's approved memory
const PENDING_OTHER = "00000000-0000-4000-8000-000000000002" // bob's pending memory
const PENDING_OWN = "00000000-0000-4000-8000-000000000003" // carol's own pending memory
const UNKNOWN = "00000000-0000-4000-8000-0000000000ff"

interface Failure {
  code?: string
  message: string
}
type Outcome<T> = { ok: true; value: T } | { ok: false; error: Failure }

let db: PGlite

/** Runs `work` in a transaction as app_user with the visitor's handle, then rolls everything back. */
async function asVisitor<T>(handle: string | null, work: (tx: Pick<PGlite, "query">) => Promise<T>): Promise<Outcome<T>> {
  let outcome: Outcome<T> | undefined
  await db.transaction(async (tx) => {
    try {
      await tx.exec("SET LOCAL ROLE app_user")
      if (handle !== null) await tx.query("SELECT set_config('app.handle', $1, true)", [handle])
      outcome = { ok: true, value: await work(tx) }
    } catch (error) {
      const failure = error as Failure
      outcome = { ok: false, error: { code: failure.code, message: failure.message } }
    }
    await tx.rollback()
  })
  return outcome!
}

const insertMemory = (handle: string, extra = "", values = "") =>
  `INSERT INTO memories (handle, public_id, caption, happened_on, width, height${extra})
   VALUES ('${handle}', 'pid-' || gen_random_uuid(), 'a caption', '2026-01-01', 10, 10${values}) RETURNING id`

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name === "migration_lock.toml") continue
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
  const seed = (id: string, handle: string, status: string) =>
    db.query(
      `INSERT INTO memories (id, handle, public_id, caption, happened_on, width, height, status)
       VALUES ($1::uuid, $2, 'seed-' || $1::text, 'seed', '2026-01-01', 10, 10, $3::memory_status)`,
      [id, handle, status],
    )
  await seed(APPROVED, "alice", "approved")
  await seed(PENDING_OTHER, "bob", "pending")
  await seed(PENDING_OWN, "carol", "pending")
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe("the harness", () => {
  it("does detect the recursion PostgreSQL raises for a policy that subqueries its own table inside a policy", async () => {
    const scratch = new PGlite()
    try {
      await scratch.exec(`
        CREATE ROLE reader NOLOGIN;
        CREATE TABLE t (id int PRIMARY KEY, parent int);
        ALTER TABLE t ENABLE ROW LEVEL SECURITY;
        ALTER TABLE t FORCE ROW LEVEL SECURITY;
        GRANT SELECT ON t TO reader;
        CREATE POLICY t_select ON t FOR SELECT TO reader
          USING (parent IS NULL OR EXISTS (SELECT 1 FROM t AS p WHERE p.id = t.parent));`)
      await scratch.exec("SET ROLE reader")
      await expect(scratch.query("SELECT * FROM t")).rejects.toThrow(/infinite recursion detected in policy for relation "t"/)
    } finally {
      await scratch.close()
    }
  })
})

describe("memories insert policy against a real PostgreSQL", () => {
  it("accepts the insert the code live before the migration issues (the new columns omitted)", async () => {
    const result = await asVisitor("carol", (tx) => tx.query(insertMemory("carol")))
    expect(result).toMatchObject({ ok: true })
  })

  it("accepts an explicit NULL relation", async () => {
    const result = await asVisitor("carol", (tx) => tx.query(insertMemory("carol", ', "related_memory_id"', ", NULL")))
    expect(result).toMatchObject({ ok: true })
  })

  it("accepts a relation to an approved memory", async () => {
    const result = await asVisitor("carol", (tx) =>
      tx.query(insertMemory("carol", ', "related_memory_id"', `, '${APPROVED}'`)),
    )
    expect(result).toMatchObject({ ok: true })
  })

  it("refuses a relation to a pending memory (even the visitor's own), another visitor's pending one and an unknown id, with the same error", async () => {
    const errors = []
    for (const target of [PENDING_OWN, PENDING_OTHER, UNKNOWN]) {
      const result = await asVisitor("carol", (tx) =>
        tx.query(insertMemory("carol", ', "related_memory_id"', `, '${target}'`)),
      )
      expect(result.ok).toBe(false)
      if (!result.ok) errors.push(result.error)
    }
    expect(errors.map((e) => e.code)).toEqual(["42501", "42501", "42501"])
    expect(new Set(errors.map((e) => e.message)).size).toBe(1)
    expect(errors[0].message).toContain("row-level security")
  })

  it("still refuses a row under another handle, or one that is not pending", async () => {
    const other = await asVisitor("carol", (tx) => tx.query(insertMemory("bob")))
    expect(other).toMatchObject({ ok: false, error: { code: "42501" } })
    const approved = await asVisitor("carol", (tx) => tx.query(insertMemory("carol", ", status", ", 'approved'")))
    expect(approved.ok).toBe(false)
  })
})

describe("the address", () => {
  it("is stored with a position and refused without one", async () => {
    const withPosition = await asVisitor("carol", (tx) =>
      tx.query(insertMemory("carol", ', "latitude", "longitude", "location_source", "place_address"', ", -34.6, -58.4, 'photo', 'Av. Rivadavia 1234, Junín'")),
    )
    expect(withPosition).toMatchObject({ ok: true })
    const without = await asVisitor("carol", (tx) =>
      tx.query(insertMemory("carol", ', "place_address"', ", 'Av. Rivadavia 1234, Junín'")),
    )
    expect(without).toMatchObject({ ok: false })
    expect(without.ok === false && without.error.message).toContain("memories_place_address_needs_location")
  })
})

describe("the time a memory happened", () => {
  it("is inserted by app_user under row-level security and read back as the same wall clock", async () => {
    const result = await asVisitor("carol", async (tx) => {
      const inserted = await tx.query<{ id: string }>(insertMemory("carol", ', "happened_time"', ", '18:42'"))
      const read = await tx.query<{ happened_time: string | null }>(
        "SELECT happened_time::text AS happened_time FROM memories WHERE id = $1",
        [inserted.rows[0].id],
      )
      return read.rows
    })
    expect(result).toEqual({ ok: true, value: [{ happened_time: "18:42:00" }] })
  })

  it("cannot be changed by app_user once the memory is saved (no UPDATE grant)", async () => {
    const result = await asVisitor("carol", (tx) =>
      tx.query(`UPDATE memories SET happened_time = '07:05' WHERE id = '${PENDING_OWN}'`),
    )
    expect(result).toMatchObject({ ok: false, error: { code: "42501" } })
  })
})

describe("what app_user can and cannot do", () => {
  it("cannot UPDATE related_memory_id (no grant)", async () => {
    const result = await asVisitor("carol", (tx) =>
      tx.query(`UPDATE memories SET related_memory_id = '${APPROVED}' WHERE id = '${PENDING_OWN}'`),
    )
    expect(result).toMatchObject({ ok: false, error: { code: "42501" } })
  })

  it("cannot see another visitor's pending memory, and sees approved ones", async () => {
    const result = await asVisitor("carol", (tx) => tx.query<{ id: string }>("SELECT id FROM memories ORDER BY id"))
    expect(result.ok && result.value.rows.map((r) => r.id)).toEqual([APPROVED, PENDING_OWN])
  })

  it("sees nothing of its own without a handle set", async () => {
    const result = await asVisitor(null, (tx) => tx.query<{ id: string }>("SELECT id FROM memories"))
    expect(result.ok && result.value.rows.map((r) => r.id)).toEqual([APPROVED])
  })
})

describe("the relation when the parent goes away", () => {
  it("deleting the parent (as the owner) nulls the child's related_memory_id", async () => {
    await db.query(`INSERT INTO memories (id, handle, public_id, caption, happened_on, width, height, status)
      VALUES ('00000000-0000-4000-8000-0000000000a1', 'alice', 'parent', 'p', '2026-01-01', 10, 10, 'approved')`)
    await db.query(`INSERT INTO memories (id, handle, public_id, caption, happened_on, width, height, related_memory_id)
      VALUES ('00000000-0000-4000-8000-0000000000a2', 'carol', 'child', 'c', '2026-01-01', 10, 10, '00000000-0000-4000-8000-0000000000a1')`)
    await db.query(`DELETE FROM memories WHERE id = '00000000-0000-4000-8000-0000000000a1'`)
    const { rows } = await db.query<{ related_memory_id: string | null }>(
      `SELECT related_memory_id FROM memories WHERE id = '00000000-0000-4000-8000-0000000000a2'`,
    )
    expect(rows).toEqual([{ related_memory_id: null }])
  })
})

describe("memory views (previous feature) are unaffected", () => {
  const upsert = `INSERT INTO memory_views (memory_id, handle) VALUES ('${APPROVED}', $1)
    ON CONFLICT (memory_id, handle) DO UPDATE SET open_count = memory_views.open_count + 1, last_viewed_at = now()
    RETURNING open_count`

  it("counts a first open of an approved memory, and bumps open_count on a repeat", async () => {
    const result = await asVisitor("carol", async (tx) => {
      await tx.query(upsert, ["carol"])
      const again = await tx.query<{ open_count: number }>(upsert, ["carol"])
      const memory = await tx.query<{ view_count: number }>(`SELECT view_count FROM memories WHERE id = '${APPROVED}'`)
      return { open: again.rows[0].open_count, views: memory.rows[0].view_count }
    })
    expect(result).toMatchObject({ ok: true, value: { open: 2, views: 1 } })
  })

  it("refuses the author, and a pending memory", async () => {
    const author = await asVisitor("alice", (tx) => tx.query(upsert, ["alice"]))
    expect(author).toMatchObject({ ok: false, error: { code: "42501" } })
    const pending = await asVisitor("carol", (tx) =>
      tx.query(`INSERT INTO memory_views (memory_id, handle) VALUES ('${PENDING_OTHER}', 'carol')`),
    )
    expect(pending).toMatchObject({ ok: false })
  })
})

describe("the auth tables, as each role", () => {
  /** Runs `work` in a transaction as `role` (no visitor handle), then rolls everything back. */
  async function asRole<T>(role: "auth_user" | "app_user", work: (tx: Pick<PGlite, "query">) => Promise<T>): Promise<Outcome<T>> {
    let outcome: Outcome<T> | undefined
    await db.transaction(async (tx) => {
      try {
        await tx.exec(`SET LOCAL ROLE ${role}`)
        outcome = { ok: true, value: await work(tx) }
      } catch (error) {
        const failure = error as Failure
        outcome = { ok: false, error: { code: failure.code, message: failure.message } }
      }
      await tx.rollback()
    })
    return outcome!
  }

  // The exact column lists Better Auth sends through Prisma at sign-up (no approval, no image).
  const signUpUser = (username: string, email = `${username.replace(/\./g, "-")}@users.invalid`) =>
    `INSERT INTO users (id, name, email, email_verified, username, created_at, updated_at)
     VALUES ('u-${username}', '${username}', '${email}', false, '${username}', now(), now())
     RETURNING approval::text AS approval`
  const signUpAccount = (username: string) =>
    `INSERT INTO accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ('a-${username}', 'u-${username}', 'credential', 'u-${username}', 'salt:hash', now(), now())`
  const signUpSession = (username: string) =>
    `INSERT INTO sessions (id, token, user_id, expires_at, ip_address, user_agent, created_at, updated_at)
     VALUES ('s-${username}', 'tok-${username}', 'u-${username}', now() + interval '30 days', '127.0.0.1', 'test', now(), now())`
  const usersCount = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM users")).rows[0].n

  it("creates auth_user like app_user: no login, no BYPASSRLS", async () => {
    const { rows } = await db.query("SELECT rolcanlogin, rolbypassrls FROM pg_roles WHERE rolname = 'auth_user'")
    expect(rows).toEqual([{ rolcanlogin: false, rolbypassrls: false }])
  })

  it("enables and forces row-level security on all five tables", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relname IN ('users', 'sessions', 'accounts', 'verifications', 'rate_limits') ORDER BY relname`,
    )
    expect(rows.map((r) => [r.relname, r.relrowsecurity, r.relforcerowsecurity])).toEqual(
      ["accounts", "rate_limits", "sessions", "users", "verifications"].map((t) => [t, true, true]),
    )
  })

  it("lets auth_user do the sign-up, sign-in and sign-out shape, and a new account is pending", async () => {
    const result = await asRole("auth_user", async (tx) => {
      const user = await tx.query<{ approval: string }>(signUpUser("ana.b_1"))
      await tx.query(signUpAccount("ana.b_1"))
      await tx.query(signUpSession("ana.b_1"))
      await tx.query(`UPDATE sessions SET expires_at = now() + interval '31 days', updated_at = now() WHERE token = 'tok-ana.b_1'`)
      const read = await tx.query(
        `SELECT u.username, u.approval::text AS approval, a.password FROM users u JOIN accounts a ON a.user_id = u.id
         JOIN sessions s ON s.user_id = u.id WHERE s.token = 'tok-ana.b_1'`,
      )
      const signedOut = await tx.query(`DELETE FROM sessions WHERE token = 'tok-ana.b_1'`)
      return { inserted: user.rows[0].approval, read: read.rows, deleted: signedOut.affectedRows }
    })
    expect(result).toEqual({
      ok: true,
      value: { inserted: "pending", read: [{ username: "ana.b_1", approval: "pending", password: "salt:hash" }], deleted: 1 },
    })
  })

  it("lets auth_user keep rate limit counters and verifications", async () => {
    const result = await asRole("auth_user", async (tx) => {
      await tx.query(`INSERT INTO rate_limits (id, key, count, last_request) VALUES ('r1', '1.2.3.4|/sign-in/username', 1, 1)`)
      await tx.query(`UPDATE rate_limits SET count = count + 1, last_request = 2 WHERE key = '1.2.3.4|/sign-in/username'`)
      await tx.query(`DELETE FROM rate_limits WHERE last_request < 3`)
      await tx.query(`INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at)
        VALUES ('v1', 'x', 'y', now(), now(), now())`)
      return (await tx.query(`DELETE FROM verifications WHERE id = 'v1'`)).affectedRows
    })
    expect(result).toEqual({ ok: true, value: 1 })
  })

  it("refuses auth_user any write of approval, on insert or update, and stores nothing", async () => {
    const before = await usersCount()
    const insert = await asRole("auth_user", (tx) =>
      tx.query(`INSERT INTO users (id, name, email, username, approval, created_at, updated_at)
        VALUES ('u-eve', 'eve', 'eve@users.invalid', 'eve', 'approved', now(), now())`),
    )
    expect(insert).toMatchObject({ ok: false, error: { code: "42501" } })
    expect(insert.ok === false && insert.error.message).toContain("permission denied")

    await db.exec(signUpUser("frank"))
    try {
      const update = await asRole("auth_user", (tx) => tx.query(`UPDATE users SET approval = 'approved' WHERE username = 'frank'`))
      expect(update).toMatchObject({ ok: false, error: { code: "42501" } })
      const { rows } = await db.query("SELECT approval::text AS approval FROM users WHERE username = 'frank'")
      expect(rows).toEqual([{ approval: "pending" }])
    } finally {
      await db.exec(`DELETE FROM users WHERE username = 'frank'`)
    }
    expect(await usersCount()).toBe(before)
  })

  it("refuses auth_user any write of is_owner, on insert or update, lets it read the flag, and a new account is not the owner", async () => {
    for (const value of ["true", "false"]) {
      const insert = await asRole("auth_user", (tx) =>
        tx.query(`INSERT INTO users (id, name, email, username, is_owner, created_at, updated_at)
          VALUES ('u-eve', 'eve', 'eve@users.invalid', 'eve', ${value}, now(), now())`),
      )
      expect(insert, value).toMatchObject({ ok: false, error: { code: "42501" } })
    }
    const update = await asRole("auth_user", (tx) => tx.query(`UPDATE users SET is_owner = true`))
    expect(update).toMatchObject({ ok: false, error: { code: "42501" } })
    const read = await asRole("auth_user", async (tx) => {
      await tx.query(signUpUser("frank"))
      return (await tx.query(`SELECT is_owner FROM users WHERE username = 'frank'`)).rows
    })
    expect(read).toEqual({ ok: true, value: [{ is_owner: false }] })
  })

  it("keeps the insert policy as a second guard: even with the grant, auth_user cannot insert an owner", async () => {
    let outcome: unknown
    await db.transaction(async (tx) => {
      await tx.exec(`GRANT INSERT ("is_owner") ON users TO auth_user; SET LOCAL ROLE auth_user`)
      outcome = await tx
        .query(`INSERT INTO users (id, name, email, username, is_owner, created_at, updated_at)
          VALUES ('u-eve', 'eve', 'eve@users.invalid', 'eve', true, now(), now())`)
        .catch((error: Failure) => error.message)
      await tx.rollback()
    })
    expect(outcome).toContain("row-level security")
  })

  it("holds one owner at most, whoever writes", async () => {
    await db.exec(`${signUpUser("ana")}; ${signUpUser("bea")}; UPDATE users SET is_owner = true WHERE username = 'ana'`)
    try {
      await expect(db.exec(`UPDATE users SET is_owner = true WHERE username = 'bea'`)).rejects.toThrow(/users_single_owner_key/)
    } finally {
      await db.exec(`DELETE FROM users WHERE username IN ('ana', 'bea')`)
    }
  })

  it("refuses auth_user changing a username, name or email, deleting a user or touching a memory", async () => {
    for (const statement of [
      `UPDATE users SET username = 'x'`,
      `UPDATE users SET email = 'a@example.com'`,
      `UPDATE users SET name = 'x'`,
      `UPDATE accounts SET password = 'x'`,
      `DELETE FROM users`,
      `DELETE FROM accounts`,
      `SELECT 1 FROM memories LIMIT 1`,
      `SELECT 1 FROM memory_views LIMIT 1`,
      `SELECT 1 FROM content_entries LIMIT 1`,
      `SELECT 1 FROM content_drafts LIMIT 1`,
      `SELECT 1 FROM content_assets LIMIT 1`,
    ]) {
      expect(await asRole("auth_user", (tx) => tx.query(statement)), statement).toMatchObject({ ok: false, error: { code: "42501" } })
    }
  })

  it("only stores the synthetic email and a name equal to the username", async () => {
    for (const statement of [
      signUpUser("ana", "ana@gmail.com"),
      signUpUser("ana.b", "ana.b@users.invalid"),
      `INSERT INTO users (id, name, email, email_verified, username, created_at, updated_at)
       VALUES ('u-x', 'Ana', 'ana@users.invalid', false, 'ana', now(), now())`,
      signUpUser("Ana", "Ana@users.invalid"),
      signUpUser("ab", "ab@users.invalid"),
    ]) {
      expect(await asRole("auth_user", (tx) => tx.query(statement)), statement).toMatchObject({ ok: false, error: { code: "23514" } })
    }
  })

  it("only stores a username with at least one letter or digit", async () => {
    for (const username of ["...", "___", "._."]) {
      const refused = await asRole("auth_user", (tx) => tx.query(signUpUser(username)))
      expect(refused, username).toMatchObject({ ok: false, error: { code: "23514" } })
      expect(refused.ok === false && refused.error.message, username).toContain("users_username_format")
    }
    for (const username of ["bea.", ".bea", "_7_"]) {
      expect(await asRole("auth_user", (tx) => tx.query(signUpUser(username))), username).toMatchObject({ ok: true })
    }
  })

  it("gives neither role a privilege on the other's tables, not even on one column", async () => {
    const privileges = async (role: string, tables: string[]) => {
      const { rows } = await db.query<{ held: string }>(
        `SELECT t || ' ' || p AS held FROM unnest($2::text[]) AS t, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) AS p
         WHERE has_any_column_privilege($1, t, p)
         UNION ALL
         SELECT t || ' ' || p FROM unnest($2::text[]) AS t, unnest(ARRAY['DELETE', 'TRUNCATE', 'TRIGGER']) AS p
         WHERE has_table_privilege($1, t, p)`,
        [role, tables],
      )
      return rows.map((r) => r.held)
    }
    const authTables = ["users", "sessions", "accounts", "verifications", "rate_limits"]
    const memoryTables = ["memories", "memory_views"]
    expect(await privileges("app_user", authTables)).toEqual([])
    expect(await privileges("auth_user", memoryTables)).toEqual([])
    // The query does see a privilege where there is one.
    expect(await privileges("app_user", memoryTables)).toContain("memories SELECT")
    expect(await privileges("auth_user", authTables)).toContain("users SELECT")
  })

  it("makes neither role a member of another, nor another a member of them", async () => {
    const { rows } = await db.query(
      `SELECT r.rolname AS role, m.rolname AS member FROM pg_auth_members am
       JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member
       WHERE r.rolname IN ('app_user', 'auth_user') OR m.rolname IN ('app_user', 'auth_user')`,
    )
    expect(rows).toEqual([])
  })

  it("refuses app_user any access to the auth tables, even a read", async () => {
    for (const table of ["users", "sessions", "accounts", "verifications", "rate_limits"]) {
      const read = await asRole("app_user", (tx) => tx.query(`SELECT * FROM ${table}`))
      expect(read, table).toMatchObject({ ok: false, error: { code: "42501" } })
    }
    const write = await asRole("app_user", (tx) => tx.query(signUpUser("mallory")))
    expect(write).toMatchObject({ ok: false, error: { code: "42501" } })
  })
})
