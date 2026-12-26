import { describe, expect, it } from "vitest"
import { parseDocument } from "@/features/content/document"
import { PROJECT } from "@/features/projects/project-fixture"
import { documentOf } from "./document-of"

describe("documentOf", () => {
  it("reads a Markdown case study as a document of the content format, losing nothing", () => {
    const document = documentOf(PROJECT.blocks)
    expect(document).toEqual({
      version: 1,
      blocks: [
        { type: "paragraph", content: [{ text: "Primera página, " }, { text: "con énfasis", em: true }, { text: "." }] },
        { type: "quote", content: [{ text: "Una cita." }] },
        { type: "separator" },
        { type: "heading", level: 2, content: [{ text: "Cómo está hecho" }] },
        { type: "paragraph", content: [{ text: "Segunda página, " }, { text: "con fuerza", strong: true }, { text: "." }] },
      ],
      annotations: {},
    })
    expect(parseDocument(document).ok).toBe(true)
  })
})
