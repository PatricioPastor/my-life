import type { Editor } from "@tiptap/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DOCUMENT_LIMITS, parseDocument, type ContentDocument } from "@/features/content"
import { toLink } from "./links"
import { addPhrase, findPhrases, phraseAt, removePhrase, selectedPhrase, updatePhrase } from "./phrases"
import { createStudioEditor, documentOf } from "./test-editor"

const ASSET = "00000000-0000-4000-8000-000000000001"
const ENTRY = "00000000-0000-4000-8000-000000000002"
const AUDIO = { type: "audio", assetId: ASSET, caption: "1998" } as const
/** Positions: M is at 1, "la voz" goes from 6 to 12. */
const DOCUMENT: ContentDocument = {
  version: 1,
  blocks: [
    { type: "paragraph", content: [{ text: "Mira " }, { text: "la voz", annotation: "a" }, { text: " de ella" }] },
    { type: "paragraph", content: [{ text: "Fin" }] },
  ],
  annotations: { a: AUDIO },
}

let editor: Editor
const refused = vi.fn()
beforeEach(() => {
  refused.mockClear()
  editor = createStudioEditor(DOCUMENT, refused)
})
afterEach(() => editor.destroy())

/** The document, always valid, as its runs and what each phrase carries. */
function state() {
  const document = documentOf(editor)
  expect(parseDocument(document)).toEqual({ ok: true, document })
  return document
}
const carried = () => findPhrases(editor.state.doc).map(({ text }) => text)
const ids = () => findPhrases(editor.state.doc).map(({ id }) => id)

describe("a phrase through edits", () => {
  it("splits with its paragraph into two phrases that carry the same, and is one again when they are joined", () => {
    editor.chain().setTextSelection(8).splitBlock().run()
    expect(carried()).toEqual(["la", " voz"])
    expect(new Set(ids()).size).toBe(2)
    expect(Object.values(state().annotations)).toEqual([AUDIO, AUDIO])
    editor.commands.joinBackward()
    expect(carried()).toEqual(["la voz"])
    expect(state()).toEqual(DOCUMENT)
  })

  it("undoes a split in one step", () => {
    editor.chain().setTextSelection(8).splitBlock().run()
    editor.commands.undo()
    expect(state()).toEqual(DOCUMENT)
  })

  it("grows with what is typed inside it, and not with what is typed after it", () => {
    editor.view.dispatch(editor.state.tr.insertText("mi ", 9))
    editor.view.dispatch(editor.state.tr.insertText("!", 15))
    expect(state().blocks[0]).toEqual({
      type: "paragraph",
      content: [{ text: "Mira " }, { text: "la mi voz", annotation: "a" }, { text: "! de ella" }],
    })
  })

  it("comes back when it is cut and pasted, and a copy gets an id of its own", () => {
    editor.commands.setTextSelection({ from: 6, to: 12 })
    const { dom } = editor.view.serializeForClipboard(editor.state.selection.content())
    editor.commands.deleteSelection()
    expect(state().annotations).toEqual({})
    editor.view.pasteHTML(dom.innerHTML)
    expect(state().annotations).toEqual({ a: AUDIO })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    editor.view.pasteHTML(dom.innerHTML)
    expect(carried()).toEqual(["la voz", "la voz"])
    expect(new Set(ids()).size).toBe(2)
    expect(Object.values(state().annotations)).toEqual([AUDIO, AUDIO])
  })

  it("leaves nothing behind when its words are deleted", () => {
    editor.commands.deleteRange({ from: 5, to: 13 })
    expect(state().annotations).toEqual({})
  })

  it("gives way to a link over its middle, and takes the place of one", () => {
    editor.chain().setTextSelection({ from: 8, to: 9 }).setLink({ href: "https://example.com" }).run()
    expect(state().blocks[0]).toMatchObject({ content: [{}, { text: "la" }, { text: " ", link: "https://example.com" }, { text: "voz" }, {}] })
    addPhrase(editor, { from: 6, to: 12 }, { kind: "entry", target: ENTRY, caption: null })
    expect(carried()).toEqual(["la voz"])
    expect(Object.values(state().annotations)).toEqual([{ type: "entry", entryId: ENTRY }])
  })

  it("keeps bold and italic inside", () => {
    editor.chain().setTextSelection({ from: 6, to: 8 }).toggleBold().run()
    expect(state().blocks[0]).toMatchObject({ content: [{}, { text: "la", strong: true, annotation: "a" }, { text: " voz", annotation: "a" }, {}] })
    expect(carried()).toEqual(["la voz"])
  })

  it("can be changed and removed, keeping the words", () => {
    expect(updatePhrase(editor, "a", { caption: "2009" })).toBe(true)
    expect(state().annotations.a).toEqual({ ...AUDIO, caption: "2009" })
    expect(removePhrase(editor, "a")).toBe(true)
    expect(state().blocks[0]).toEqual({ type: "paragraph", content: [{ text: "Mira la voz de ella" }] })
    expect(updatePhrase(editor, "a", { caption: "x" })).toBe(false)
  })
})

describe("the phrase to mark", () => {
  it("is what is selected, without the spaces around it", () => {
    editor.commands.setTextSelection({ from: 5, to: 13 })
    expect(selectedPhrase(editor.state)).toEqual({ from: 6, to: 12 })
  })

  it("is none for a cursor, for spaces and across paragraphs", () => {
    editor.commands.setTextSelection(3)
    expect(selectedPhrase(editor.state)).toBeNull()
    editor.commands.setTextSelection({ from: 5, to: 6 })
    expect(selectedPhrase(editor.state)).toBeNull()
    editor.commands.selectAll()
    expect(selectedPhrase(editor.state)).toBeNull()
  })

  it("is found from the cursor", () => {
    editor.commands.setTextSelection(7)
    expect(phraseAt(editor.state)).toMatchObject({ id: "a", from: 6, to: 12, text: "la voz" })
    editor.commands.setTextSelection(3)
    expect(phraseAt(editor.state)).toBeNull()
  })
})

describe("typing", () => {
  const type = (text: string) => {
    for (const char of text) {
      const { from, to } = editor.state.selection
      if (!editor.view.someProp("handleTextInput", (f) => f(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)))) {
        editor.view.dispatch(editor.state.tr.insertText(char, from, to))
      }
    }
  }
  it.each([
    ["## ", { type: "heading", level: 2, content: [{ text: "x" }] }],
    ["### ", { type: "heading", level: 3, content: [{ text: "x" }] }],
    ["> ", { type: "quote", content: [{ text: "x" }] }],
  ])("%s starts its block", (prefix, block) => {
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).splitBlock().run()
    type(`${prefix}x`)
    expect(state().blocks.at(-1)).toEqual(block)
  })

  it("--- draws a separator and goes on after it", () => {
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).splitBlock().run()
    type("---x")
    expect(state().blocks.slice(-2)).toEqual([{ type: "separator" }, { type: "paragraph", content: [{ text: "x" }] }])
  })
})

describe("the limits of the format", () => {
  it("refuses the edit that goes over one, says why and changes nothing", () => {
    const before = state()
    editor.view.dispatch(editor.state.tr.insertText("a".repeat(DOCUMENT_LIMITS.blockChars), 1))
    expect(state()).toEqual(before)
    expect(refused).toHaveBeenCalledExactlyOnceWith("Un párrafo tiene hasta 20.000 caracteres. Divídelo en dos.")
  })

  it("counts paragraphs and marked phrases", () => {
    const block = editor.schema.nodes.paragraph.create()
    editor.view.dispatch(editor.state.tr.insert(0, Array(DOCUMENT_LIMITS.blocks).fill(block)))
    expect(refused).toHaveBeenLastCalledWith("Un texto tiene hasta 1000 párrafos y archivos.")
    const mark = (i: number) => editor.schema.marks.phrase.create({ id: `p${i}`, kind: "entry", target: ENTRY, caption: null })
    const words = Array.from({ length: DOCUMENT_LIMITS.annotations }, (_, i) => [editor.schema.text("a", [mark(i)]), editor.schema.text(" ")]).flat()
    const paragraphs = [words.slice(0, 300), words.slice(300)].map((content) => editor.schema.nodes.paragraph.create(null, content))
    editor.view.dispatch(editor.state.tr.insert(0, paragraphs))
    expect(refused).toHaveBeenLastCalledWith("Un texto tiene hasta 300 frases marcadas.")
    expect(state()).toEqual(DOCUMENT)
  })

  it("weighs the document in bytes, not in letters", () => {
    const heavy = Array.from({ length: 9 }, () => editor.schema.nodes.paragraph.create(null, editor.schema.text("語".repeat(20_000))))
    editor.view.dispatch(editor.state.tr.insert(0, heavy))
    expect(refused).toHaveBeenLastCalledWith("El texto pesa más de lo que se puede guardar.")
    editor.view.dispatch(editor.state.tr.insert(0, heavy.slice(0, 8)))
    expect(state().blocks).toHaveLength(10)
  })
})

describe("the link field", () => {
  it.each([
    ["https://example.com/a", "https://example.com/a"],
    [" example.com/a ", "https://example.com/a"],
    ["ana@example.com", "mailto:ana@example.com"],
    ["MAILTO:ana@example.com", "MAILTO:ana@example.com"],
    ["javascript:alert(1)", null],
    ["data:text/html,x", null],
    ["ftp://example.com", null],
    ["dos palabras.com", null],
    ["hola", null],
    ["", null],
  ])("%j is %j", (typed, link) => expect(toLink(typed)).toBe(link))
})
