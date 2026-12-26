import { describe, expect, it } from "vitest"
import type { ContentBlock } from "@/features/content/document"
import { sectionsOf, slugOf } from "./sections"

const sub = (text: string): ContentBlock => ({ type: "heading", level: 2, content: [{ text }] })
const para = (text: string): ContentBlock => ({ type: "paragraph", content: [{ text }] })

describe("slugOf", () => {
  it("makes a readable id of a Spanish title: lowercase, no accents, words joined by hyphens", () => {
    expect(slugOf("Dónde está hoy")).toBe("donde-esta-hoy")
    expect(slugOf("Calidad, accesibilidad y costo")).toBe("calidad-accesibilidad-y-costo")
    expect(slugOf("La integración IoT")).toBe("la-integracion-iot")
    expect(slugOf("  ¿Por qué? ¡Así!  ")).toBe("por-que-asi")
    expect(slugOf("Año 2026")).toBe("ano-2026")
  })
})

describe("sectionsOf", () => {
  it("lists every subheading in order, with its title and where it is among the blocks", () => {
    const blocks = [para("Intro."), { type: "separator" } as const, sub("El problema"), para("Uno."), sub("Arquitectura")]
    expect(sectionsOf(blocks)).toEqual([
      { id: "el-problema", title: "El problema", block: 2 },
      { id: "arquitectura", title: "Arquitectura", block: 4 },
    ])
  })

  it("reads a title in several runs as one, and leaves a smaller heading inside its section", () => {
    const split: ContentBlock = { type: "heading", level: 2, content: [{ text: "La " }, { text: "mesa", em: true }] }
    const small: ContentBlock = { type: "heading", level: 3, content: [{ text: "Un detalle" }] }
    expect(sectionsOf([split, small])).toEqual([{ id: "la-mesa", title: "La mesa", block: 0 }])
  })

  it("keeps every id unique, numbering a title that repeats (or that collides with a numbered one)", () => {
    const ids = sectionsOf([sub("Notas"), sub("Notas 2"), sub("Notas"), sub("Notas")]).map((s) => s.id)
    expect(ids).toEqual(["notas", "notas-2", "notas-3", "notas-4"])
  })

  it("is stable: the same text always gives the same ids", () => {
    const blocks = [sub("El problema"), sub("Dónde está hoy")]
    expect(sectionsOf(blocks)).toEqual(sectionsOf([...blocks]))
  })

  it("names a title with no letters or digits by its place", () => {
    expect(sectionsOf([sub("¿?"), sub("—")]).map((s) => s.id)).toEqual(["seccion-1", "seccion-2"])
  })

  it("has no sections when the text has no subheading", () => {
    expect(sectionsOf([para("Solo texto.")])).toEqual([])
  })
})
