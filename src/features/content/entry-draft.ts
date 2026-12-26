import { emptyDocument, isCleanText, isEmptyDocument, parseDocument, type ContentDocument } from "./document"
import type { ContentFacet } from "./entry"

/**
 * What the owner edits, and when it can be published. Two sets of rules, both client-safe:
 *  - `parseEntryDraft`: the shape and the sizes. A draft is saved while it is being typed, so its fields may be blank or
 *    half written, but never malformed.
 *  - `publishIssues`: what a reader needs. The project fields follow features/projects/parse-project.ts.
 */

export interface StackCategory {
  name: string
  items: string[]
}

export interface ProjectFields {
  role: string
  period: string
  /** Categories and their technologies, both in the order they are shown. */
  stack: StackCategory[]
  /** Site paths to an SVG in public/projects. */
  logo: string | null
  mark: string | null
}

export interface EntryDraft {
  /** The address. Null leaves it to the title on the first publish, and as it is after that. */
  slug: string | null
  title: string
  dateLabel: string
  summary: string
  /** Set in `projects`, and only there. */
  project: ProjectFields | null
  body: ContentDocument
}

export const DRAFT_LIMITS = {
  slug: 80,
  title: 160,
  dateLabel: 60,
  summary: 400,
  role: 120,
  period: 40,
  path: 200,
  stackGroups: 12,
  stackGroupName: 40,
  stackItems: 30,
  stackItem: 60,
} as const

/** Where a draft is malformed (`body.blocks[0].type`), with a code and a message in English for the log and the tests. */
export interface DraftProblem {
  path: string
  code: string
  message: string
}
export type ParseDraftResult = { ok: true; draft: EntryDraft } | { ok: false; error: DraftProblem }

export function emptyDraft(facet: ContentFacet): EntryDraft {
  const project = facet === "projects" ? { role: "", period: "", stack: [], logo: null, mark: null } : null
  return { slug: null, title: "", dateLabel: "", summary: "", project, body: emptyDocument() }
}

class Malformed extends Error {
  constructor(readonly problem: DraftProblem) {
    super(problem.message)
  }
}

function refuse(path: string, code: string, message: string): never {
  throw new Malformed({ path, code, message: path === "" ? message : `${path}: ${message}` })
}

function fieldsOf(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) refuse(path, "invalid_type", "must be an object.")
  const at = (key: string) => (path === "" ? key : `${path}.${key}`)
  for (const key of Object.keys(value)) if (!keys.includes(key)) refuse(at(key), "unknown_key", `is not a field here; expected ${keys.join(", ")}.`)
  for (const key of keys) if (!Object.hasOwn(value, key)) refuse(at(key), "invalid_type", "is missing.")
  return value as Record<string, unknown>
}

/** One line of text, up to `max` characters. */
function line(value: unknown, max: number, path: string): string {
  if (typeof value !== "string") refuse(path, "invalid_type", "must be a string.")
  if (value.length > max) refuse(path, "too_large", `has ${value.length} characters; the most is ${max}.`)
  if (!isCleanText(value) || /[\t\n]/.test(value)) refuse(path, "invalid_text", "must be one line, without control characters.")
  return value
}

const lineOrNull = (value: unknown, max: number, path: string) => (value === null ? null : line(value, max, path))

function listOf<T>(value: unknown, max: number, path: string, read: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) refuse(path, "invalid_type", "must be a list.")
  if (value.length > max) refuse(path, "too_large", `has ${value.length} items; the most is ${max}.`)
  return value.map((item, i) => read(item, `${path}[${i}]`))
}

function projectFields(value: unknown): ProjectFields | null {
  if (value === null) return null
  const L = DRAFT_LIMITS
  const fields = fieldsOf(value, ["role", "period", "stack", "logo", "mark"], "project")
  return {
    role: line(fields.role, L.role, "project.role"),
    period: line(fields.period, L.period, "project.period"),
    stack: listOf(fields.stack, L.stackGroups, "project.stack", (item, path) => {
      const group = fieldsOf(item, ["name", "items"], path)
      return {
        name: line(group.name, L.stackGroupName, `${path}.name`),
        items: listOf(group.items, L.stackItems, `${path}.items`, (name, at) => line(name, L.stackItem, at)),
      }
    }),
    logo: lineOrNull(fields.logo, L.path, "project.logo"),
    mark: lineOrNull(fields.mark, L.path, "project.mark"),
  }
}

/** Reads unknown data as a draft: every field present, none unknown, all within `DRAFT_LIMITS` and the document's limits. */
export function parseEntryDraft(input: unknown): ParseDraftResult {
  try {
    const fields = fieldsOf(input, ["slug", "title", "dateLabel", "summary", "project", "body"], "")
    const draft = {
      slug: lineOrNull(fields.slug, DRAFT_LIMITS.slug, "slug"),
      title: line(fields.title, DRAFT_LIMITS.title, "title"),
      dateLabel: line(fields.dateLabel, DRAFT_LIMITS.dateLabel, "dateLabel"),
      summary: line(fields.summary, DRAFT_LIMITS.summary, "summary"),
      project: projectFields(fields.project),
    }
    const body = parseDocument(fields.body)
    if (!body.ok) return { ok: false, error: { ...body.error, path: body.error.path === "" ? "body" : `body.${body.error.path}` } }
    return { ok: true, draft: { ...draft, body: body.document } }
  } catch (error) {
    if (error instanceof Malformed) return { ok: false, error: error.problem }
    throw error
  }
}

export interface PublishIssue {
  field: "title" | "slug" | "summary" | "role" | "period" | "stack" | "logo" | "mark" | "body"
  code: "required" | "invalid" | "asset_missing" | "asset_kind" | "entry_missing"
  /** The asset or entry it is about, for the last three. */
  id?: string
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= DRAFT_LIMITS.slug && SLUG.test(value)

// The same two rules as parse-project.ts, which keeps them to itself (entry-draft.test.ts checks that they agree).
const SVG_PATH = /^\/projects\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/
const WHOLE_NUMBER = /^\d+$/

/** An address from a title: lowercase words without accents, joined by hyphens. Empty when nothing is left. */
export function slugify(title: string): string {
  return title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, DRAFT_LIMITS.slug + 1)
    .replace(/^-+|-+$/g, "")
    .slice(0, DRAFT_LIMITS.slug)
    .replace(/-+$/, "")
}

/** Categories and technologies: every name written, none a number alone (as a category), none twice. */
function stackIsValid(stack: readonly StackCategory[]): boolean {
  const names = stack.map((group) => group.name.trim())
  const items = stack.flatMap((group) => group.items.map((item) => item.trim()))
  return (
    names.every((name) => name !== "" && !WHOLE_NUMBER.test(name)) &&
    stack.every((group) => group.items.length > 0) &&
    items.every((item) => item !== "") &&
    new Set(names).size === names.length &&
    new Set(items).size === items.length
  )
}

/**
 * What stops a draft from being published, in the order the fields are shown; empty means it can be. The repository adds
 * what only the database knows (assets and entries that do not exist). `hasAddress`: it was published before, so it
 * already has one.
 */
export function publishIssues(facet: ContentFacet, draft: EntryDraft, hasAddress = false): PublishIssue[] {
  const issues: PublishIssue[] = []
  const add = (field: PublishIssue["field"], code: PublishIssue["code"]) => void issues.push({ field, code })
  const required = (field: "title" | "summary" | "role" | "period", value: string) => {
    if (value.trim() === "") add(field, "required")
  }

  required("title", draft.title)
  if (draft.slug !== null) {
    if (!isSlug(draft.slug)) add("slug", "invalid")
  } else if (!hasAddress && draft.title.trim() !== "" && slugify(draft.title) === "") add("slug", "required")

  if (facet === "projects") {
    const project = draft.project ?? emptyDraft("projects").project!
    required("summary", draft.summary)
    required("role", project.role)
    required("period", project.period)
    if (project.stack.length === 0) add("stack", "required")
    else if (!stackIsValid(project.stack)) add("stack", "invalid")
    for (const picture of ["logo", "mark"] as const) {
      if (project[picture] !== null && !SVG_PATH.test(project[picture])) add(picture, "invalid")
    }
  }
  if (isEmptyDocument(draft.body)) add("body", "required")
  return issues
}
