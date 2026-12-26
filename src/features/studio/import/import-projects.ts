import { parseEntryDraft, publishIssues, type ContentBlock, type EntryDraft, type InlineRun } from "@/features/content"
import { collectProjects, type Project, type ProjectFile } from "@/features/projects/parse-project"
import type { Block, InlineRun as StoryRun } from "@/shared/content"

/**
 * Brings the case studies of content/projects into the database, once each, as published public entries with the same
 * address, order and content. scripts/content/import-projects.ts runs it over DIRECT_URL (the owner role, which row-level
 * security does not apply to). It knows nothing of the files or the connection, so it runs on PGlite in its tests.
 */

export interface ImportQueries {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}
export interface ImportDb {
  transaction<T>(fn: (tx: ImportQueries) => Promise<T>): Promise<T>
}
export interface ImportOptions {
  db: ImportDb
  files: readonly ProjectFile[]
  /** Without it, it only says what it would do. */
  apply: boolean
  out: (line: string) => void
}

const toRun = ({ kind, text }: StoryRun): InlineRun => ({ text, ...(kind === "strong" ? { strong: true } : kind === "em" ? { em: true } : {}) })

function toBlock(block: Block): ContentBlock {
  switch (block.type) {
    case "subheading":
      return { type: "heading", level: 2, content: [{ text: block.text }] }
    case "break":
      return { type: "separator" }
    default:
      return { type: block.type, content: block.runs.map(toRun) }
  }
}

/** A project as the editor's draft, checked with the rules that publishing one asks for. */
function toDraft({ meta, blocks }: Project): EntryDraft {
  const { slug, title, summary, role, period, stack, logo = null, mark = null } = meta
  const parsed = parseEntryDraft({
    slug,
    title,
    dateLabel: "",
    summary,
    project: { role, period, stack, logo, mark },
    body: { version: 1, blocks: blocks.map(toBlock), annotations: {} },
  })
  if (!parsed.ok) throw new Error(`content/projects, ${slug}: ${parsed.error.message}`)
  const issues = publishIssues("projects", parsed.draft)
  if (issues.length > 0) throw new Error(`content/projects, ${slug}: ${issues.map(({ field, code }) => `${field} (${code})`).join(", ")}.`)
  return parsed.draft
}

/** Returns the exit code. Everything is read and checked before the database is asked, and written in one transaction. */
export async function importProjects({ db, files, apply, out }: ImportOptions): Promise<number> {
  const projects = collectProjects(files).map((project) => ({ meta: project.meta, draft: toDraft(project) }))
  const lines = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ slug: string; status: string }>(
      `SELECT slug, status::text AS status FROM content_entries WHERE facet = 'projects' AND slug = ANY($1::text[])`,
      [projects.map(({ meta }) => meta.slug)],
    )
    const said: string[] = []
    let created = 0
    for (const { meta, draft } of projects) {
      const taken = rows.find((row) => row.slug === meta.slug)
      if (taken) {
        said.push(`Skipped ${meta.slug}: it already exists (${taken.status}).`)
        continue
      }
      created++
      said.push(`${apply ? "Created" : "Would create"} ${meta.slug} (${meta.title}, order ${meta.order}).`)
      if (!apply) continue
      const fields = [draft.title, draft.dateLabel, draft.summary, JSON.stringify(draft.project), JSON.stringify(draft.body)]
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO content_entries
           (facet, slug, status, visibility, sort_order, title, date_label, summary, project, body, published_revision, published_at)
         VALUES ('projects', $1, 'published', 'public', $2, $3, $4, $5, $6::jsonb, $7::jsonb, 1, $8::timestamptz)
         RETURNING id`,
        [meta.slug, meta.order, ...fields, `${meta.updated}T00:00:00Z`],
      )
      await tx.query(
        `INSERT INTO content_drafts (entry_id, slug, title, date_label, summary, project, body, revision)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, 1)`,
        [inserted.rows[0].id, draft.slug, ...fields],
      )
    }
    if (created === 0) said.push("Nothing to do.")
    else if (!apply) said.push("Dry run: nothing was written. Add --apply to write it.")
    return said
  })
  // Said only once the transaction is committed.
  for (const line of lines) out(line)
  return 0
}
