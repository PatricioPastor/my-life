/**
 * `pnpm content:import-projects [--apply]`: brings content/projects/*.md into the database as published public entries.
 * Without --apply it only says what it would do. An address that already exists is skipped, so it can be run again.
 * Connects with DIRECT_URL (the owner role, which bypasses row-level security), taken from the environment only.
 * Run by Node itself, no extra tooling; the logic lives in src/features/studio/import/import-projects.ts.
 */
import { readdirSync, readFileSync } from "node:fs"
import * as nodeModule from "node:module"
import { Pool } from "@neondatabase/serverless"
import type { ImportQueries } from "../../src/features/studio/import/import-projects"

/** What `registerHooks` takes. Node 24 has it; the types this project uses are older. */
type Resolve = (specifier: string, context: { parentURL?: string }, next: (specifier: string, context: unknown) => unknown) => unknown
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: Resolve }) => void }

type ImportModule = typeof import("../../src/features/studio/import/import-projects")

const root = new URL("../../", import.meta.url)

// The app's modules are written for its bundler: "@/" is src/, and no import says its extension. Node needs both.
registerHooks({
  resolve(specifier, context, next) {
    const isApp = specifier.startsWith("@/") || (specifier.startsWith(".") && context.parentURL?.startsWith(new URL("src/", root).href))
    if (!isApp) return next(specifier, context)
    const target = specifier.startsWith("@/") ? new URL(`src/${specifier.slice(2)}`, root).href : new URL(specifier, context.parentURL).href
    for (const candidate of [`${target}.ts`, `${target}/index.ts`]) {
      try {
        return next(candidate, context)
      } catch {
        // Not this one.
      }
    }
    return next(target, context)
  },
})

const args = process.argv.slice(2)
if (args.some((arg) => arg !== "--apply")) {
  console.error("Usage: content:import-projects [--apply]")
  process.exit(1)
}
const connectionString = process.env.DIRECT_URL
if (!connectionString) {
  console.error("DIRECT_URL (the owner role's connection URL) is not set in the environment.")
  process.exit(1)
}

const { importProjects }: ImportModule = await import(new URL("src/features/studio/import/import-projects.ts", root).href)
const folder = new URL("content/projects/", root)
const files = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .sort()
  .map((name) => ({ path: `content/projects/${name}`, markdown: readFileSync(new URL(name, folder), "utf8") }))

let outcomeUnknown = false
let connected = false
const pool = new Pool({ connectionString })
let code = 1
try {
  code = await importProjects({
    files,
    apply: args.includes("--apply"),
    out: (line) => console.log(line),
    db: {
      async transaction<T>(fn: (tx: ImportQueries) => Promise<T>): Promise<T> {
        const client = await pool.connect()
        connected = true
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
          await client.query("ROLLBACK").catch(() => {})
          throw error
        } finally {
          client.release()
        }
      },
    },
  })
} catch (error) {
  // Before connecting, an error is about the files and says which one. After that, the name and the SQLSTATE only: a
  // driver's message can carry connection details.
  const { name, message, code: sqlState } = (error ?? {}) as { name?: string; message?: string; code?: unknown }
  const fromFiles = !connected && message?.startsWith("content/projects")
  const cause = [name ?? "unknown error", typeof sqlState === "string" ? sqlState : null].filter(Boolean).join(", ")
  console.error(
    fromFiles
      ? message
      : outcomeUnknown
        ? `The import failed while saving (${cause}). It may or may not have been applied: run it again without --apply to see.`
        : `The import failed (${cause}). Nothing was written.`,
  )
} finally {
  await pool.end()
}
process.exit(code)
