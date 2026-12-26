/**
 * Owner commands for accounts: `pnpm accounts:list`, `accounts:approve <username>`, `accounts:reject <username>`,
 * `accounts:reset-password <username>`, `accounts:make-owner <username> [--transfer]`. Connects with DIRECT_URL (the owner role, which bypasses row-level security),
 * taken from the environment only. Run by Node itself (type stripping), no extra tooling; the logic lives in
 * src/features/auth/owner/accounts.ts.
 */
import { Pool } from "@neondatabase/serverless"
import type { OwnerDb, OwnerQueries } from "../../src/features/auth/owner/accounts"

type AccountsModule = typeof import("../../src/features/auth/owner/accounts")
type UsernameModule = typeof import("../../src/features/auth/username")

// Loaded by URL with their real extension: Node needs it, and the app's TypeScript setup refuses it in an import.
const fromRoot = (file: string) => new URL(`../../${file}`, import.meta.url).href
const { runAccountsCommand }: AccountsModule = await import(fromRoot("src/features/auth/owner/accounts.ts"))
const { normalizeUsername }: UsernameModule = await import(fromRoot("src/features/auth/username.ts"))

const connectionString = process.env.DIRECT_URL
if (!connectionString) {
  console.error("DIRECT_URL (the owner role's connection URL) is not set in the environment.")
  process.exit(1)
}

let outcomeUnknown = false
const pool = new Pool({ connectionString })
const db: OwnerDb = {
  query: async <T>(sql: string, params?: unknown[]) => ({ rows: (await pool.query(sql, params)).rows as T[] }),
  async transaction<T>(fn: (tx: OwnerQueries) => Promise<T>): Promise<T> {
    const client = await pool.connect()
    let committing = false
    try {
      await client.query("BEGIN")
      const result = await fn({ query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await client.query(sql, params)).rows as R[] }) })
      committing = true
      await client.query("COMMIT")
      return result
    } catch (error) {
      // Once COMMIT is sent, a lost connection does not say whether it went through.
      outcomeUnknown = committing
      // A broken connection cannot roll back either; the first error is the one worth showing.
      await client.query("ROLLBACK").catch(() => {})
      throw error
    } finally {
      client.release()
    }
  },
}

let code = 1
try {
  code = await runAccountsCommand(process.argv.slice(2), {
    db,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    normalize: normalizeUsername,
  })
} catch (error) {
  // The name and the SQLSTATE only: a driver's message can carry connection details.
  const { name, code: sqlState } = (error ?? {}) as { name?: string; code?: unknown }
  const cause = [name ?? "unknown error", typeof sqlState === "string" ? sqlState : null].filter(Boolean).join(", ")
  console.error(
    outcomeUnknown
      ? `The command failed while saving (${cause}). It may or may not have been applied: check with accounts:list, and run a password reset again.`
      : `The command failed (${cause}). Nothing was committed.`,
  )
} finally {
  await pool.end()
}
process.exit(code)
