import { describe, expect, it } from "vitest"
import { CONTENT_FACETS } from "../entry"
import { entryPath, facetOfStar, STAR_SEGMENTS } from "./entry-path"

describe("entryPath", () => {
  it("gives each star its own word in Spanish", () => {
    expect(CONTENT_FACETS.map((facet) => entryPath({ facet, slug: "uno-dos" }))).toEqual([
      "/leer/historias/uno-dos",
      "/leer/escritos/uno-dos",
      "/leer/proyectos/uno-dos",
      "/leer/ahora/uno-dos",
    ])
  })

  it("sends a public project to its place in the work, where search engines know it", () => {
    expect(entryPath({ facet: "projects", slug: "voltaicco", visibility: "public" })).toBe("/trabajo/voltaicco")
    expect(entryPath({ facet: "projects", slug: "voltaicco", visibility: "approved" })).toBe("/leer/proyectos/voltaicco")
  })

  it("reads the word back, and nothing else", () => {
    for (const facet of CONTENT_FACETS) expect(facetOfStar(STAR_SEGMENTS[facet])).toBe(facet)
    for (const other of ["", "stories", "Historias", "constructor", "__proto__"]) expect(facetOfStar(other)).toBeNull()
  })
})
