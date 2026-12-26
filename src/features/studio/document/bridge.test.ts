import { describe, expect, it } from "vitest"
import { parseDocument, type Annotation, type ContentBlock, type ContentDocument, type InlineRun } from "@/features/content"
import { fromEditor, newPhraseId, toEditor, type EditorNode } from "./bridge"
import { createStudioEditor } from "./test-editor"

const ASSET = "00000000-0000-4000-8000-000000000001"
const ENTRY = "00000000-0000-4000-8000-000000000002"

/** One of everything the format has. */
const FULL: ContentDocument = {
  version: 1,
  blocks: [
    { type: "heading", level: 2, content: [{ text: "La mesa" }] },
    {
      type: "paragraph",
      content: [
        { text: "Primero " },
        { text: "la radio", strong: true },
        { text: ", " },
        { text: "la voz ", annotation: "a" },
        { text: "de mi abuela", em: true, strong: true, annotation: "a" },
        { text: " y ", em: true },
        { text: "un enlace", link: "https://example.com/a?b=1#c" },
        { text: "otra", annotation: "toString_2" },
      ],
    },
    { type: "paragraph", content: [] },
    { type: "heading", level: 3, content: [{ text: "Más ", em: true }, { text: "chico", annotation: "c" }] },
    { type: "quote", content: [{ text: "Una cita\ncon dos líneas", annotation: "d" }] },
    { type: "separator" },
    { type: "image", assetId: ASSET, caption: "" },
    { type: "video", assetId: ASSET, caption: "Un video" },
    { type: "audio", assetId: ASSET },
  ],
  annotations: {
    a: { type: "audio", assetId: ASSET, caption: "1998" },
    toString_2: { type: "entry", entryId: ENTRY },
    c: { type: "image", assetId: ASSET, caption: "" },
    d: { type: "video", assetId: ASSET },
  },
}

/** Through the real editor: its schema has to accept and give back every node, mark and attribute. */
function throughEditor(document: ContentDocument): ContentDocument {
  const editor = createStudioEditor(document)
  const result = fromEditor(editor.getJSON() as EditorNode)
  editor.destroy()
  return result
}

/** A small seeded generator: the same documents on every run. */
function randomDocument(seed: number): ContentDocument {
  let state = seed
  const next = (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * max)
  }
  const annotations: Record<string, Annotation> = {}
  const text = () => ["uno", " dos", "ñandú 🎧", "  ", "a\tb", "x"][next(6)]
  const runs = (): InlineRun[] =>
    Array.from({ length: next(6) }, (): InlineRun[] => {
      const marks = { ...(next(3) === 0 ? { strong: true as const } : {}), ...(next(3) === 0 ? { em: true as const } : {}) }
      const kind = next(4)
      if (kind === 0) return [{ text: text(), ...marks, link: "mailto:a@b.co" }]
      if (kind === 1) {
        const id = `k${Object.keys(annotations).length}`
        annotations[id] = [
          { type: "audio" as const, assetId: ASSET, caption: "c" },
          { type: "image" as const, assetId: ASSET },
          { type: "entry" as const, entryId: ENTRY },
        ][next(3)]
        return [{ text: text(), annotation: id }, { text: text(), strong: true, annotation: id }]
      }
      return [{ text: text(), ...marks }]
    }).flat()
  const blocks = Array.from({ length: next(7) }, (): ContentBlock => {
    const kind = next(7)
    if (kind === 0) return { type: "separator" }
    if (kind === 1) return { type: "image", assetId: ASSET, caption: "pie" }
    if (kind === 2) return { type: "heading", level: next(2) ? 2 : 3, content: runs() }
    if (kind === 3) return { type: "quote", content: runs() }
    return { type: "paragraph", content: runs() }
  })
  return { version: 1, blocks: [...blocks, { type: "separator" }], annotations }
}

/** Neighbouring runs with the same marks are one run: the only thing that may differ. */
function joined(document: ContentDocument): ContentDocument {
  const marks = ({ strong, em, link, annotation }: InlineRun) => JSON.stringify([strong, em, link, annotation])
  return {
    ...document,
    blocks: document.blocks.map((block) => {
      if (!("content" in block)) return block
      const content: InlineRun[] = []
      for (const run of block.content) {
        const last = content.at(-1)
        if (last && marks(last) === marks(run)) last.text += run.text
        else content.push({ ...run })
      }
      return { ...block, content }
    }),
  }
}

describe("between the document and the editor", () => {
  it("loses nothing: every block, mark, annotation and caption comes back as it was", () => {
    expect(parseDocument(FULL).ok).toBe(true)
    expect(fromEditor(toEditor(FULL))).toEqual(FULL)
    expect(throughEditor(FULL)).toEqual(FULL)
  })

  it("holds for any document", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const document = randomDocument(seed)
      expect(parseDocument(document).ok).toBe(true)
      const back = throughEditor(document)
      expect(back).toEqual(joined(document))
      expect(parseDocument(back)).toEqual({ ok: true, document: back })
    }
  })

  it("opens an empty document on a paragraph to write in, which is not content", () => {
    const empty: ContentDocument = { version: 1, blocks: [], annotations: {} }
    expect(toEditor(empty)).toEqual({ type: "doc", content: [{ type: "paragraph" }] })
    expect(throughEditor(empty)).toEqual(empty)
  })
})

describe("from the editor", () => {
  const phrase = (id: string) => ({ type: "phrase", attrs: { id, kind: "entry", target: ENTRY, caption: null } })

  it("gives a phrase that turns up twice an id of its own, so the document is always valid", () => {
    const document = fromEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "a", marks: [phrase("p")] }, { type: "text", text: "-" }, { type: "text", text: "b", marks: [phrase("p")] }] },
        { type: "paragraph", content: [{ type: "text", text: "c", marks: [phrase("p")] }] },
      ],
    })
    expect(parseDocument(document).ok).toBe(true)
    expect(Object.values(document.annotations)).toEqual(Array(3).fill({ type: "entry", entryId: ENTRY }))
  })

  it("drops what the database refuses, and the run it leaves empty", () => {
    const document = fromEditor({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "a\u0000\u0007b\ud83d" }, { type: "text", text: "\u0001", marks: [{ type: "bold" }] }] }],
    })
    expect(document.blocks).toEqual([{ type: "paragraph", content: [{ text: "ab" }] }])
  })

  it("makes ids the format accepts", () => {
    const ids = new Set(Array.from({ length: 200 }, newPhraseId))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,40}$/)
  })
})
