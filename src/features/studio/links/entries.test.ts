import { describe, expect, it } from "vitest"
import type { OwnerEntrySummary } from "@/features/content"
import { findEntries, linkNote, tagsOf } from "./entries"

const entry = (id: string, over: Partial<OwnerEntrySummary> = {}): OwnerEntrySummary => ({
  id, facet: "stories", slug: id, status: "published", visibility: "public", title: id, dateLabel: "", summary: "", revision: 1,
  hasUnpublishedChanges: false, publishedAt: null, updatedAt: "2026-12-26T12:00:00.000Z", ...over,
})

describe("the entries a phrase can lead to", () => {
  const entries = [
    entry("a", { title: "Por qué creé esto" }),
    entry("b", { title: "El camión", facet: "writings", status: "draft" }),
    entry("c", { title: "", summary: "Sobre creer" }),
    entry("d", { title: "Vieja", status: "archived" }),
  ]
  const ids = (query: string, except = "") => findEntries(entries, query, except).map(({ id }) => id)

  it("are all but this one and the archived ones", () => expect(ids("", "a")).toEqual(["b", "c"]))
  it("are found by any words, without accents or capitals, in the title, the summary or the star", () => {
    expect(ids("CREE esto")).toEqual(["a"])
    expect(ids("cree")).toEqual(["a", "c"])
    expect(ids("escritos cam")).toEqual(["b"])
    expect(ids("nada")).toEqual([])
  })
})

describe("what a reader without access will see", () => {
  it.each([
    [{ status: "published", visibility: "public" }, "public", null],
    [{ status: "published", visibility: "approved" }, "approved", null],
    [{ status: "published", visibility: "approved" }, "public", "Es solo para aprobados. Los demás leerán la frase como texto."],
    [{ status: "draft", visibility: "public" }, "public", "Es un borrador. Hasta que lo publiques, todos leerán la frase como texto."],
    [{ status: "archived", visibility: "public" }, "approved", "Está archivada. Todos leerán la frase como texto."],
  ] as const)("%j from a %s entry: %s", (target, from, note) => expect(linkNote(entry("x", target), from)).toBe(note))

  it("is also in the list, as tags", () => {
    expect(tagsOf(entry("x"))).toEqual([])
    expect(tagsOf(entry("x", { status: "draft", visibility: "approved" }))).toEqual(["Borrador", "Solo aprobados"])
  })
})
