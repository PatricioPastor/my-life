/**
 * Owner commands for accounts: `pnpm accounts:list`, `accounts:approve <username>`, `accounts:reject <username>`,
 * `accounts:reset-password <username>`. Connects with DIRECT_URL (the owner role, which bypasses row-level security),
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

const pool = new Pool({ connectionString })
const db: OwnerDb = {
  query: async <T>(sql: string, params?: unknown[]) => ({ rows: (await pool.query(sql, params)).rows as T[] }),
  async transaction<T>(fn: (tx: OwnerQueries) => Promise<T>): Promise<T> {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const result = await fn({ query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await client.query(sql, params)).rows as R[] }) })
      await client.query("COMMIT")
      return result
    } catch (error) {
      await client.query("ROLLBACK")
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
  // The name only: a driver's message can carry connection details.
  console.error(`The command failed (${error instanceof Error ? error.name : "unknown error"}). Nothing was committed.`)
} finally {
  await pool.end()
}
process.exit(code)
