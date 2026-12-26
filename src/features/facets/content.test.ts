import { describe, expect, it } from "vitest"
import type { PublishedSummary } from "@/features/content/entry"
import { PROJECT } from "@/features/projects/project-fixture"
import { documentOf } from "@/features/reader"
import { STAR_HEX } from "@/shared/lib/palette"
import { contentFacetOf, FACETS, FACET_ANCHORS, facetAnchors, facetIdOf, findFacet, projectEntries, publishedEntries, WORK_FACETS } from "./content"

const summary = (over: Partial<PublishedSummary> = {}): PublishedSummary => ({
  id: "id-1", facet: "writings", slug: "uno", visibility: "public", title: "Uno", dateLabel: "Diciembre 2026", summary: "Sobre uno.", project: null, minutes: 2, publishedAt: "2026-12-26T10:00:00.000Z", ...over,
})
const PUBLISHED_PROJECT = summary({
  facet: "projects", slug: "consola", title: "Consola del sitio", dateLabel: "",
  project: { role: "Diseño", period: "2026", stack: [{ name: "Frontend", items: ["React 19", "Cobol"] }], logo: "/projects/consola/logo.svg", mark: null },
})

describe("facets content", () => {
  it("hangs the four facets in the design's positions", () => {
    expect(FACETS.map((f) => [f.id, f.name, f.x, f.y])).toEqual([
      ["stories", "Historias", 0.21, 0.68],
      ["writing", "Escritos", 0.57, 0.79],
      ["projects", "Proyectos", 0.75, 0.45],
      ["now", "Ahora", 0.39, 0.29],
    ])
  })

  it("describes every facet in a short Spanish sentence", () => {
    expect(FACETS.map((f) => f.description)).toEqual([
      "Relatos de mi vida, en primera persona.",
      "Ideas, notas y ensayos.",
      "Cosas que construí y estoy construyendo.",
      "En qué estoy enfocado hoy.",
    ])
  })

  it("has an honest line for each empty star, with no placeholder and no hint of anything hidden", () => {
    for (const { empty } of FACETS) {
      expect(empty).toMatch(/^Todavía no .+\.$/)
      expect(empty).not.toMatch(/\[|públic|aprobad|cuenta|restring/i)
    }
  })

  it("gives each facet its own ring color", () => {
    expect(FACETS.map((f) => STAR_HEX[f.color])).toEqual(["#FFC15E", "#F7B05B", "#F7934C", "#CC5803"])
  })

  it("hangs the sky anchors with the facet tint indices", () => {
    expect(FACET_ANCHORS).toEqual([
      { x: 0.21, y: 0.68, tint: 0 },
      { x: 0.57, y: 0.79, tint: 1 },
      { x: 0.75, y: 0.45, tint: 2 },
      { x: 0.39, y: 0.29, tint: 3 },
    ])
  })

  it("finds a facet by id", () => {
    expect(findFacet("now")?.name).toBe("Ahora")
    expect(findFacet("nope")).toBeUndefined()
    expect(findFacet(undefined)).toBeUndefined()
  })

  it("pairs each star with its content facet, and back", () => {
    expect(FACETS.map((f) => contentFacetOf(f.id))).toEqual(["stories", "writings", "projects", "now"])
    for (const { id } of FACETS) expect(facetIdOf(contentFacetOf(id))).toBe(id)
  })
})

describe("publishedEntries", () => {
  it("lists them as they come, with the date, the title and the summary, and the id that opens and edits them", () => {
    expect(publishedEntries([summary(), summary({ id: "id-2", slug: "dos", title: "Dos", summary: "", dateLabel: "" })])).toEqual([
      { id: "id-1", slug: "uno", meta: "Diciembre 2026", title: "Uno", summary: "Sobre uno." },
      { id: "id-2", slug: "dos", meta: "", title: "Dos" },
    ])
  })
})

describe("projectEntries", () => {
  it("reads a published project's role and period as its meta, and its stack with each mark it knows", () => {
    expect(projectEntries([PUBLISHED_PROJECT], [])).toEqual([
      {
        id: "id-1",
        slug: "consola",
        meta: "Diseño, 2026",
        title: "Consola del sitio",
        summary: "Sobre uno.",
        stack: [{ name: "Frontend", items: [{ name: "React 19", icon: "/tech/react.svg" }, { name: "Cobol" }] }],
        logo: "/projects/consola/logo.svg",
      },
    ])
  })

  it("reads a Markdown case study the same way, with its text", () => {
    const branded = { ...PROJECT, meta: { ...PROJECT.meta, mark: "/projects/consola/mark.svg" } }
    expect(projectEntries([], [branded])).toEqual([
      {
        slug: "consola",
        meta: "Diseño y desarrollo, 2026",
        title: "Consola de prueba",
        summary: "Una consola de prueba.",
        stack: [
          {
            name: "Frontend",
            items: [
              { name: "Next.js 16", icon: "/tech/nextjs.svg" },
              { name: "React 19", icon: "/tech/react.svg" },
            ],
          },
        ],
        mark: "/projects/consola/mark.svg",
        body: documentOf(PROJECT.blocks),
      },
    ])
  })

  it("falls back to the Markdown only for an address the site has not published", () => {
    const other = { ...PROJECT, meta: { ...PROJECT.meta, slug: "otra", title: "Otra", order: 2 } }
    expect(projectEntries([PUBLISHED_PROJECT], [PROJECT, other]).map((e) => e.title)).toEqual(["Consola del sitio", "Otra"])
  })
})

describe("WORK_FACETS", () => {
  it("keeps Proyectos lit and turns every other facet off, where they always hang", () => {
    expect(WORK_FACETS.map((f) => [f.id, f.off === true])).toEqual([
      ["stories", true],
      ["writing", true],
      ["projects", false],
      ["now", true],
    ])
    expect(WORK_FACETS.map(({ id, name, x, y, color }) => [id, name, x, y, color])).toEqual(FACETS.map(({ id, name, x, y, color }) => [id, name, x, y, color]))
    expect(FACETS.some((f) => f.off)).toBe(false)
  })

  it("hangs one anchor per facet, and marks the off ones", () => {
    expect(facetAnchors(WORK_FACETS)).toEqual([
      { x: 0.21, y: 0.68, tint: 0, off: true },
      { x: 0.57, y: 0.79, tint: 1, off: true },
      { x: 0.75, y: 0.45, tint: 2 },
      { x: 0.39, y: 0.29, tint: 3, off: true },
    ])
    expect(facetAnchors(FACETS)).toStrictEqual(FACET_ANCHORS)
  })
})
