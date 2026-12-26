import { describe, expect, it } from "vitest"
import { parseProject } from "@/features/projects/parse-project"
import type { ContentDocument } from "./document"
import { DRAFT_LIMITS, emptyDraft, parseEntryDraft, publishIssues, slugify, type EntryDraft, type ProjectFields } from "./entry-draft"

const BODY: ContentDocument = { version: 1, blocks: [{ type: "paragraph", content: [{ text: "Hola" }] }], annotations: {} }
const PROJECT: ProjectFields = {
  role: "Diseño y desarrollo",
  period: "2026",
  stack: [{ name: "Frontend", items: ["Next.js 16", "React 19"] }, { name: "Testing", items: ["Vitest"] }],
  logo: "/projects/consola/logo.svg",
  mark: null,
}
const DRAFT: EntryDraft = { slug: null, title: "Un título", dateLabel: "Marzo 2026", summary: "", project: null, body: BODY }
const CASE: EntryDraft = { ...DRAFT, summary: "Una consola.", project: PROJECT }

const path = (input: unknown) => {
  const result = parseEntryDraft(input)
  return result.ok ? null : result.error.path
}

describe("parseEntryDraft", () => {
  it("accepts a draft, with or without project fields, and the empty one a new entry starts with", () => {
    for (const draft of [DRAFT, CASE, emptyDraft("stories"), emptyDraft("projects")]) {
      expect(parseEntryDraft(JSON.parse(JSON.stringify(draft)))).toEqual({ ok: true, draft })
    }
    expect(emptyDraft("projects").project).toEqual({ role: "", period: "", stack: [], logo: null, mark: null })
    expect(emptyDraft("now").project).toBeNull()
  })

  it("accepts half-written fields: a draft is saved while it is typed", () => {
    const half = { ...CASE, slug: "a medio-", title: "", project: { role: "", period: "", stack: [{ name: "", items: [] }], logo: "/pro", mark: null } }
    expect(parseEntryDraft(half).ok).toBe(true)
  })

  it.each([
    ["not an object", "x", ""],
    ["a missing field", { ...DRAFT, title: undefined }, "title"],
    ["an unknown field", { ...DRAFT, status: "published" }, "status"],
    ["a prototype key", JSON.parse(JSON.stringify(DRAFT).replace("{", `{"__proto__":{"status":"published"},`)), "__proto__"],
    ["a line break in the title", { ...DRAFT, title: "a\nb" }, "title"],
    ["a control character", { ...DRAFT, summary: "a\u0000" }, "summary"],
    ["half a surrogate pair", { ...DRAFT, dateLabel: "\ud800" }, "dateLabel"],
    ["an unknown project field", { ...CASE, project: { ...PROJECT, url: "x" } }, "project.url"],
    ["a stack that is not a list", { ...CASE, project: { ...PROJECT, stack: { Frontend: ["a"] } } }, "project.stack"],
    ["a stack item that is not text", { ...CASE, project: { ...PROJECT, stack: [{ name: "a", items: [1] }] } }, "project.stack[0].items[0]"],
    ["a malformed body, with the path inside it", { ...DRAFT, body: { ...BODY, blocks: [{ type: "script" }] } }, "body.blocks[0].type"],
    ["no body", { ...DRAFT, body: null }, "body"],
  ])("refuses %s, saying where", (_label, input, where) => {
    expect(path(input)).toBe(where)
  })

  it.each(["slug", "title", "dateLabel", "summary"] as const)("caps %s", (field) => {
    expect(path({ ...DRAFT, [field]: "a".repeat(DRAFT_LIMITS[field]) })).toBeNull()
    expect(path({ ...DRAFT, [field]: "a".repeat(DRAFT_LIMITS[field] + 1) })).toBe(field)
  })

  it("caps the stack", () => {
    const group = (n: number) => ({ name: "a", items: Array.from({ length: n }, () => "b") })
    const stack = (groups: unknown[]) => path({ ...CASE, project: { ...PROJECT, stack: groups } })
    expect(stack([group(DRAFT_LIMITS.stackItems)])).toBeNull()
    expect(stack([group(DRAFT_LIMITS.stackItems + 1)])).toBe("project.stack[0].items")
    expect(stack(Array.from({ length: DRAFT_LIMITS.stackGroups + 1 }, () => group(1)))).toBe("project.stack")
  })
})

describe("publishIssues", () => {
  const fields = (draft: EntryDraft, facet: Parameters<typeof publishIssues>[0] = "writings") => publishIssues(facet, draft).map((i) => `${i.field} ${i.code}`)

  it("finds nothing in a complete entry", () => {
    expect(publishIssues("writings", DRAFT)).toEqual([])
    expect(publishIssues("projects", CASE)).toEqual([])
  })

  it("requires a title and something in the body; the date and the summary are optional", () => {
    expect(fields({ ...DRAFT, title: "  ", dateLabel: "", body: { ...BODY, blocks: [{ type: "separator" }] } })).toEqual(["title required", "body required"])
  })

  it("requires a project's role, period, summary and stack", () => {
    const empty = { ...DRAFT, project: { role: "", period: " ", stack: [], logo: null, mark: null } }
    expect(fields(empty, "projects")).toEqual(["summary required", "role required", "period required", "stack required"])
    expect(fields({ ...DRAFT, project: null }, "projects")).toContain("role required")
  })

  it("requires a kebab address when one is written", () => {
    expect(fields({ ...DRAFT, slug: "mi-escrito-2" })).toEqual([])
    for (const slug of ["Mi", "a b", "a--b", "-a", "ñ", ""]) expect(fields({ ...DRAFT, slug }), slug).toEqual(["slug invalid"])
  })

  it("requires a title it can make an address from when none is written", () => {
    expect(fields({ ...DRAFT, title: "¿?" })).toEqual(["slug required"])
    expect(fields({ ...DRAFT, title: "¿?", slug: "x" })).toEqual([])
  })

  // The studio replaces content/projects/*.md: what one accepts, the other must too.
  it.each<[string, Partial<ProjectFields>]>([
    ["a good project", {}],
    ["a category twice", { stack: [{ name: "A", items: ["x"] }, { name: "A", items: ["y"] }] }],
    ["a category named by a number", { stack: [{ name: "2024", items: ["x"] }] }],
    ["a category without technologies", { stack: [{ name: "A", items: [] }] }],
    ["a blank technology", { stack: [{ name: "A", items: ["x", " "] }] }],
    ["a technology twice in a category", { stack: [{ name: "A", items: ["x", "x"] }] }],
    ["a technology in two categories", { stack: [{ name: "A", items: ["x"] }, { name: "B", items: ["x"] }] }],
    ["a logo outside public/projects", { logo: "/brand/logo.svg" }],
    ["a logo that climbs", { logo: "/projects/../logo.svg" }],
    ["a mark that is not an SVG", { mark: "/projects/a/mark.png" }],
    ["a mark on another site", { mark: "https://example.com/projects/mark.svg" }],
  ])("agrees with parse-project.ts on %s", (_label, patch) => {
    const project = { ...PROJECT, ...patch }
    const yaml = [
      "slug: consola",
      "title: Consola",
      "updated: 2026-10-06",
      `role: ${project.role}`,
      `period: "${project.period}"`,
      "summary: Una consola.",
      "stack:",
      ...project.stack.map((g) => `  "${g.name}": [${g.items.map((i) => JSON.stringify(i)).join(", ")}]`),
      "order: 1",
      ...(["logo", "mark"] as const).flatMap((key) => (project[key] === null ? [] : [`${key}: ${project[key]}`])),
    ]
    let markdownAccepts = true
    try {
      parseProject(`---\n${yaml.join("\n")}\n---\n\nHola.\n`)
    } catch {
      markdownAccepts = false
    }
    expect(publishIssues("projects", { ...CASE, project }).length === 0).toBe(markdownAccepts)
  })
})

describe("slugify", () => {
  it.each([
    ["Un Título con Ñandú y ¿signos?", "un-titulo-con-nandu-y-signos"],
    ["  --2024: año --", "2024-ano"],
    ["¿?", ""],
    ["日本", ""],
  ])("makes %j into %j", (title, slug) => {
    expect(slugify(title)).toBe(slug)
  })

  it("stays within the limit without a loose hyphen at the end", () => {
    const slug = slugify("palabra ".repeat(40))
    expect(slug.length).toBeLessThanOrEqual(DRAFT_LIMITS.slug)
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })
})
