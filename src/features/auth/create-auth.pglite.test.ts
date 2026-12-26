// @vitest-environment node
/**
 * Real Better Auth over the real migrations, on PGlite (PostgreSQL in WASM, in memory, offline), connected as
 * auth_user: every request below goes through the same Prisma engine, column grants and row-level security as
 * production. PGlite has one connection, so the session runs `SET ROLE auth_user` and the owner's checks switch back
 * with `RESET ROLE` (the superuser stands in for the owner, which has BYPASSRLS on Neon).
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaPGlite } from "pglite-prisma-adapter"
import { verifyPassword } from "better-auth/crypto"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { PrismaClient } from "@/generated/prisma/client"

vi.mock("server-only", () => ({}))

import { createAuth, SIGN_IN_RATE_LIMIT } from "./create-auth"

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations")
const BASE = "http://localhost:3000"
const PASSWORD = "correct horse"

let db: PGlite
let prisma: PrismaClient
let auth: ReturnType<typeof createAuth>
let ipCounter = 0

/** A fresh client IP per call, so the rate limit only bites in its own test. */
const nextIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`

/** `raw` is sent as the JSON text itself, for what an object literal cannot say (a `__proto__` key). */
async function call(route: string, init: { body?: unknown; raw?: string; cookie?: string; ip?: string; method?: string } = {}) {
  const headers = new Headers({ origin: BASE, "x-forwarded-for": init.ip ?? nextIp() })
  const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body))
  if (body !== undefined) headers.set("content-type", "application/json")
  if (init.cookie) headers.set("cookie", init.cookie)
  const response = await auth.handler(
    new Request(`${BASE}/api/auth${route}`, {
      method: init.method ?? (body === undefined ? "GET" : "POST"),
      headers,
      body,
    }),
  )
  const text = await response.text()
  // A 404 for a path that is not an endpoint at all is plain text.
  const json = text && response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null
  const setCookie = response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ")
  return { status: response.status, json, text, cookie: setCookie }
}

/** Runs `sql` as the owner, then hands the connection back to auth_user. */
async function asOwner<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec("RESET ROLE")
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec("SET ROLE auth_user")
  }
}

const counts = async () =>
  (
    await asOwner<{ users: number; accounts: number; sessions: number }>(
      `SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM accounts) AS accounts,
              (SELECT count(*)::int FROM sessions) AS sessions`,
    )
  )[0]

const signUp = (body: Record<string, unknown>, ip?: string) => call("/sign-up/email", { body, ip })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`CREATE TABLE "_prisma_migrations" ("id" varchar(36) PRIMARY KEY)`)
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (name === "migration_lock.toml") continue
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  }
  // Neon runs in UTC; the PGlite adapter reads timestamptz values as UTC too.
  await db.exec("SET TIME ZONE 'UTC'")
  await db.exec("SET ROLE auth_user")
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) })
  auth = createAuth({ prisma, secret: "s".repeat(32), baseURL: BASE })
}, 60_000)

afterAll(async () => {
  await prisma?.$disconnect()
  await db?.close()
})

describe("sign-up", () => {
  it("creates a pending account with only a username and password, signs it in, and ignores every other field", async () => {
    const result = await signUp({
      username: "  @Ana.B_1 ",
      password: PASSWORD,
      email: "ana@gmail.com",
      name: "Someone Else",
      image: "https://example.com/a.png",
      approval: "approved",
      emailVerified: true,
    })
    expect(result.status).toBe(200)
    expect(result.json.user).toMatchObject({ username: "ana.b_1", name: "ana.b_1", approval: "pending" })
    // The synthetic email never leaves the server.
    expect(result.text).not.toContain("invalid")
    expect(result.text).not.toContain("gmail")
    expect(result.cookie).toContain("better-auth.session_token=")

    const [user] = await asOwner<Record<string, unknown>>(
      `SELECT id, name, email, email_verified, image, username, approval::text AS approval FROM users WHERE username = 'ana.b_1'`,
    )
    expect(user).toMatchObject({
      name: "ana.b_1",
      email: "ana-b_1@users.invalid",
      email_verified: false,
      image: null,
      approval: "pending",
    })
    const [account] = await asOwner<{ provider_id: string; password: string }>(
      `SELECT provider_id, password FROM accounts WHERE user_id = $1`,
      [user.id],
    )
    expect(account.provider_id).toBe("credential")
    expect(await verifyPassword({ hash: account.password, password: PASSWORD })).toBe(true)
    // Auto sign-in, for 30 days.
    const [session] = await asOwner<{ expires_at: Date }>(`SELECT expires_at FROM sessions WHERE user_id = $1`, [user.id])
    const days = (new Date(session.expires_at).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThanOrEqual(30)
  })

  it("refuses a taken username, whatever its case, with a clear code and stores nothing", async () => {
    const before = await counts()
    const result = await signUp({ username: "ANA.B_1", password: PASSWORD })
    expect(result.status).toBe(400)
    expect(result.json.code).toBe("USERNAME_IS_ALREADY_TAKEN")
    expect(await counts()).toEqual(before)
  })

  it.each([
    ["too short", "ab", "USERNAME_TOO_SHORT"],
    ["too long", "a".repeat(31), "USERNAME_TOO_LONG"],
    ["a dash", "ana-b", "INVALID_USERNAME"],
    ["an inner @", "an@a", "INVALID_USERNAME"],
    ["an accent", "anñ", "INVALID_USERNAME"],
    ["only dots", "...", "INVALID_USERNAME"],
    ["only underscores", "___", "INVALID_USERNAME"],
    ["only dots and underscores", "._.", "INVALID_USERNAME"],
    ["missing", undefined, "INVALID_USERNAME"],
  ])("refuses a username with %s and stores nothing", async (_label, username, code) => {
    const before = await counts()
    const result = await signUp({ username, password: PASSWORD, email: "x@example.com", name: "x" })
    expect(result.status).toBe(400)
    expect(result.json.code).toBe(code)
    expect(await counts()).toEqual(before)
  })

  it.each(["bea.", ".bea"])("accepts %s, a valid Instagram handle, and signs it in again", async (username) => {
    expect((await signUp({ username, password: PASSWORD })).json.user).toMatchObject({ username, approval: "pending" })
    expect((await call("/sign-in/username", { body: { username, password: PASSWORD } })).status).toBe(200)
  })

  it.each([
    ["nested in user", `{"username":"%","password":"${PASSWORD}","user":{"approval":"approved"}}`],
    ["nested in data", `{"username":"%","password":"${PASSWORD}","data":{"approval":"approved","image":"x"}}`],
    ["in a raw __proto__", `{"username":"%","password":"${PASSWORD}","__proto__":{"approval":"approved"}}`],
    ["in a raw constructor.prototype", `{"username":"%","password":"${PASSWORD}","constructor":{"prototype":{"approval":"approved"}}}`],
  ])("keeps an account pending when approval comes %s", async (label, raw) => {
    const username = `sneaky_${label.replace(/[^a-z]/g, "").slice(0, 20)}`
    const result = await call("/sign-up/email", { raw: raw.replace("%", username) })
    expect(result.status).toBe(200)
    expect(result.json.user.approval).toBe("pending")
    expect(await asOwner(`SELECT approval::text AS approval, image FROM users WHERE username = $1`, [username])).toEqual([
      { approval: "pending", image: null },
    ])
    // Nothing leaked onto every object either.
    expect(({} as { approval?: unknown }).approval).toBeUndefined()
  })

  it("ignores approval, email and image from server code too (auth.api.signUpEmail)", async () => {
    const body = { username: "from_api", password: PASSWORD, name: "Eve", email: "eve@gmail.com", image: "https://example.com/a.png", approval: "approved" }
    await auth.api.signUpEmail({ body: body as never })
    expect(
      await asOwner(`SELECT name, email, image, approval::text AS approval FROM users WHERE username = 'from_api'`),
    ).toEqual([{ name: "from_api", email: "from_api@users.invalid", image: null, approval: "pending" }])
  })

  it.each([
    ["as is_owner", `"is_owner":true`],
    ["as isOwner", `"isOwner":true`],
    ["nested in user", `"user":{"isOwner":true}`],
    ["in a raw __proto__", `"__proto__":{"isOwner":true}`],
    ["in a raw constructor.prototype", `"constructor":{"prototype":{"isOwner":true}}`],
  ])("never makes an owner from a sign-up body that sends it %s", async (label, extra) => {
    const username = `own_${label.replace(/[^a-z]/g, "").slice(0, 20)}`
    const result = await call("/sign-up/email", { raw: `{"username":"${username}","password":"${PASSWORD}",${extra}}` })
    expect(result.status).toBe(200)
    expect(result.json.user.isOwner).toBe(false)
    expect(await asOwner(`SELECT is_owner FROM users WHERE username = $1`, [username])).toEqual([{ is_owner: false }])
  })

  it("never makes an owner from server code either (auth.api and the internal adapter)", async () => {
    await auth.api.signUpEmail({ body: { username: "own_api", password: PASSWORD, name: "x", email: "x@x.com", isOwner: true } as never })
    const [{ id }] = await asOwner<{ id: string }>(`SELECT id FROM users WHERE username = 'own_api'`)
    await (await auth.$context).internalAdapter.updateUser(id, { isOwner: true }).catch(() => null)
    expect(await asOwner(`SELECT is_owner FROM users WHERE id = $1`, [id])).toEqual([{ is_owner: false }])
  })

  it("refuses a password over 128 characters and stores nothing", async () => {
    const before = await counts()
    const result = await signUp({ username: "long_pw", password: "p".repeat(129) })
    expect(result.status).toBe(400)
    expect(result.json.code).toBe("PASSWORD_TOO_LONG")
    expect(await counts()).toEqual(before)
    expect((await signUp({ username: "long_pw", password: "p".repeat(128) })).status).toBe(200)
  })

  it("refuses a password under 8 characters and stores nothing", async () => {
    const before = await counts()
    const result = await signUp({ username: "short_pw", password: "1234567" })
    expect(result.status).toBe(400)
    expect(result.json.code).toBe("PASSWORD_TOO_SHORT")
    expect(await counts()).toEqual(before)
    expect((await signUp({ username: "eight_pw", password: "12345678" })).status).toBe(200)
  })

  it("never leaves a user without credentials: a failed credential insert rolls the user back", async () => {
    const before = await counts()
    await asOwner(`REVOKE INSERT ("password") ON "accounts" FROM auth_user`)
    try {
      const result = await signUp({ username: "half_done", password: PASSWORD })
      expect(result.status).toBeGreaterThanOrEqual(400)
    } finally {
      await asOwner(`GRANT INSERT ("password") ON "accounts" TO auth_user`)
    }
    expect(await counts()).toEqual(before)
    expect(await asOwner(`SELECT 1 FROM users WHERE username = 'half_done'`)).toEqual([])
  })
})

describe("sign-in, session and sign-out", () => {
  it("signs in by username (normalized like a handle) and refuses a wrong password or an unknown user alike", async () => {
    await signUp({ username: "bea", password: PASSWORD })
    const ok = await call("/sign-in/username", { body: { username: "@BEA", password: PASSWORD } })
    expect(ok.status).toBe(200)
    expect(ok.cookie).toContain("better-auth.session_token=")
    expect(ok.text).not.toContain("invalid")

    const wrong = await call("/sign-in/username", { body: { username: "bea", password: "wrong password" } })
    const unknown = await call("/sign-in/username", { body: { username: "nobody", password: PASSWORD } })
    for (const refused of [wrong, unknown]) {
      expect(refused.status).toBe(401)
      expect(refused.json.code).toBe("INVALID_USERNAME_OR_PASSWORD")
      expect(refused.cookie).not.toContain("session_token=")
    }
  })

  it("exposes approval read-only in the session, read fresh from the database, and no email", async () => {
    const { cookie } = await signUp({ username: "carla", password: PASSWORD })
    const pending = await call("/get-session", { cookie })
    expect(pending.json.user).toMatchObject({ username: "carla", approval: "pending" })
    expect(pending.json.user.email).toBeUndefined()

    await asOwner(`UPDATE users SET approval = 'approved' WHERE username = 'carla'`)
    expect((await call("/get-session", { cookie })).json.user.approval).toBe("approved")
    // The client reads the visitor straight from this answer.
    const again = await call("/sign-in/username", { body: { username: "carla", password: PASSWORD } })
    expect(again.json.user).toMatchObject({ username: "carla", approval: "approved" })
    const server = await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(server?.user).toMatchObject({ username: "carla", approval: "approved" })

    await asOwner(`UPDATE users SET approval = 'rejected' WHERE username = 'carla'`)
    expect((await call("/get-session", { cookie })).json.user.approval).toBe("rejected")
  })

  it("exposes isOwner in the session, read fresh from the database", async () => {
    const { cookie } = await signUp({ username: "olga", password: PASSWORD })
    expect((await call("/get-session", { cookie })).json.user.isOwner).toBe(false)
    await asOwner(`UPDATE users SET is_owner = true, approval = 'approved' WHERE username = 'olga'`)
    expect((await call("/get-session", { cookie })).json.user.isOwner).toBe(true)
    const signedIn = await call("/sign-in/username", { body: { username: "olga", password: PASSWORD } })
    expect(signedIn.json.user).toMatchObject({ username: "olga", approval: "approved", isOwner: true })
    await asOwner(`UPDATE users SET is_owner = false WHERE username = 'olga'`)
    expect((await call("/get-session", { cookie })).json.user.isOwner).toBe(false)
  })

  it("extends a session used after a day back to 30 days (auth_user may update expires_at)", async () => {
    const { cookie, json } = await signUp({ username: "elsa", password: PASSWORD })
    await asOwner(`UPDATE sessions SET expires_at = now() + interval '28 days' WHERE user_id = $1`, [json.user.id])
    expect((await call("/get-session", { cookie })).json.user.username).toBe("elsa")
    const [session] = await asOwner<{ expires_at: Date }>(`SELECT expires_at FROM sessions WHERE user_id = $1`, [json.user.id])
    expect((new Date(session.expires_at).getTime() - Date.now()) / 86_400_000).toBeGreaterThan(29.9)
  })

  it("does not count session reads against the rate limit", async () => {
    const ip = "203.0.113.9"
    for (let i = 0; i < 3; i++) await call("/get-session", { ip })
    expect(await asOwner(`SELECT 1 FROM rate_limits WHERE key = $1`, [`${ip}|/get-session`])).toEqual([])
  })

  it("signs out: the session row is deleted and the cookie no longer resolves", async () => {
    const { cookie, json } = await signUp({ username: "dora", password: PASSWORD })
    const out = await call("/sign-out", { cookie, body: {} })
    expect(out.status).toBe(200)
    expect(await asOwner(`SELECT 1 FROM sessions WHERE user_id = $1`, [json.user.id])).toEqual([])
    expect((await call("/get-session", { cookie })).json).toBeNull()
  })
})

describe("what a visitor can never do", () => {
  it.each([
    "/update-user",
    "/change-email",
    "/change-password",
    "/set-password",
    "/delete-user",
    "/sign-in/email",
    "/sign-in/social",
    "/request-password-reset",
    "/reset-password",
    "/send-verification-email",
    "/is-username-available",
    "/list-sessions",
    "/revoke-sessions",
    "/update-session",
    "/list-accounts",
    "/unlink-account",
  ])("finds no %s endpoint", async (route) => {
    const { cookie } = await call("/sign-in/username", { body: { username: "bea", password: PASSWORD } })
    const result = await call(route, { cookie, body: { email: "eve@example.com", name: "eve", approval: "approved", username: "eve" } })
    expect(result.status).toBe(404)
  })

  it.each(["/update-user/", "//update-user", "/UPDATE-USER", "/update%2Duser", "/sign-up/email/../../update-user"])(
    "finds no endpoint behind the path variant %s, and changes nothing",
    async (route) => {
      const before = await asOwner(`SELECT name, email, image, username, approval::text AS approval FROM users ORDER BY id`)
      const { cookie } = await call("/sign-in/username", { body: { username: "bea", password: PASSWORD } })
      const result = await call(route, { cookie, body: { name: "eve", image: "x", approval: "approved" } })
      expect(result.status).toBe(404)
      expect(await asOwner(`SELECT name, email, image, username, approval::text AS approval FROM users ORDER BY id`)).toEqual(before)
    },
  )

  it("cannot change the email, name or username even through the server API, and nothing changes", async () => {
    const [before] = await asOwner(`SELECT name, email, username, approval::text AS approval FROM users WHERE username = 'bea'`)
    const { cookie } = await call("/sign-in/username", { body: { username: "bea", password: PASSWORD } })
    await expect(
      auth.api.updateUser({ headers: new Headers({ cookie }), body: { name: "eve", username: "eve" } as never }),
    ).rejects.toThrow()
    const context = await auth.$context
    const [{ id }] = await asOwner<{ id: string }>(`SELECT id FROM users WHERE username = 'bea'`)
    await context.internalAdapter
      .updateUser(id, { email: "bea@gmail.com", name: "eve", username: "eve", approval: "approved" })
      .catch(() => null)
    expect(await asOwner(`SELECT name, email, username, approval::text AS approval FROM users WHERE username = 'bea'`)).toEqual([
      before,
    ])
  })
})

describe("rate limiting", () => {
  it(`allows ${SIGN_IN_RATE_LIMIT.max} sign-in attempts per IP per window, then answers 429 from the database counter`, async () => {
    const ip = "203.0.113.7"
    const statuses = []
    for (let i = 0; i <= SIGN_IN_RATE_LIMIT.max; i++) {
      statuses.push((await call("/sign-in/username", { ip, body: { username: "bea", password: "wrong password" } })).status)
    }
    expect(statuses).toEqual([...Array(SIGN_IN_RATE_LIMIT.max).fill(401), 429])
    const rows = await asOwner<{ count: number }>(`SELECT count FROM rate_limits WHERE key = $1`, [`${ip}|/sign-in/username`])
    expect(rows).toEqual([{ count: SIGN_IN_RATE_LIMIT.max }])
    // Another IP is not affected.
    expect((await call("/sign-in/username", { body: { username: "bea", password: PASSWORD } })).status).toBe(200)
  })

  it("limits sign-ups per IP too", async () => {
    const ip = "203.0.113.8"
    const statuses = []
    for (let i = 0; i < 10; i++) statuses.push((await signUp({ username: `flood_${i}`, password: PASSWORD }, ip)).status)
    expect(statuses).toContain(429)
    expect(statuses.indexOf(429)).toBeLessThanOrEqual(5)
  })
})
