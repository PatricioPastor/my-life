import { describe, expect, it } from "vitest"
import type { ContentDocument } from "@/features/content"
import { issueLine } from "./issue-copy"

const ID = "00000000-0000-4000-8000-000000000001"
const body: ContentDocument = {
  version: 1,
  blocks: [
    { type: "paragraph", content: [{ text: "Mira " }, { text: "la ", annotation: "a" }, { text: "voz", strong: true, annotation: "a" }] },
    { type: "audio", assetId: ID },
  ],
  annotations: { a: { type: "entry", entryId: ID } },
}

describe("what is missing to publish", () => {
  it.each([
    [{ field: "title", code: "required" }, "Falta el título."],
    [{ field: "slug", code: "required" }, "Falta la dirección: el título no da ninguna."],
    [{ field: "slug", code: "invalid" }, "La dirección lleva minúsculas, números y guiones entre palabras."],
    [{ field: "summary", code: "required" }, "Falta el resumen."],
    [{ field: "role", code: "required" }, "Falta el rol."],
    [{ field: "period", code: "required" }, "Falta el período."],
    [{ field: "stack", code: "required" }, "Faltan las tecnologías."],
    [{ field: "logo", code: "invalid" }, "El logo es la ruta a un SVG, como /projects/voltaicco/logo.svg."],
    [{ field: "body", code: "required" }, "Falta el texto."],
  ] as const)("%j: %s", (issue, line) => expect(issueLine(issue, body)).toBe(line))

  it("says which phrase or file it is about", () => {
    expect(issueLine({ field: "body", code: "entry_missing", id: ID }, body)).toBe("«la voz» lleva a una entrada que ya no existe.")
    expect(issueLine({ field: "body", code: "asset_missing", id: ID }, body)).toBe("Un audio del texto ya no existe. Quítalo o súbelo otra vez.")
    expect(issueLine({ field: "body", code: "asset_kind", id: ID }, body)).toBe("Un audio del texto ya no existe. Quítalo o súbelo otra vez.")
  })
})
