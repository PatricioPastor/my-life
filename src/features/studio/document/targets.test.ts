import type { Editor } from "@tiptap/core"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { ContentDocument } from "@/features/content"
import { addTarget, dropTarget, landAsset, targetsOf } from "./targets"
import { createStudioEditor, documentOf } from "./test-editor"

const ASSET = "00000000-0000-4000-8000-000000000001"
const DOCUMENT: ContentDocument = {
  version: 1,
  blocks: [{ type: "paragraph", content: [{ text: "Mira la voz de ella" }] }, { type: "paragraph", content: [{ text: "Fin" }] }],
  annotations: {},
}
const audio = { kind: "audio", assetId: ASSET, caption: null } as const

let editor: Editor
beforeEach(() => void (editor = createStudioEditor(DOCUMENT)))
afterEach(() => editor.destroy())

describe("the place of an upload, while it is on its way", () => {
  it("is not in the document, so nothing of it is saved", () => {
    addTarget(editor, { id: "u", from: 6, to: 12 })
    expect(documentOf(editor)).toEqual(DOCUMENT)
    expect(targetsOf(editor.state)).toEqual([{ id: "u", from: 6, to: 12 }])
    expect(editor.view.dom.querySelector(".phrase-waiting")?.textContent).toBe("la voz")
  })

  it("follows its phrase through the edits, and the file lands on it", () => {
    addTarget(editor, { id: "u", from: 6, to: 12 })
    editor.view.dispatch(editor.state.tr.insertText("Oye. ", 1))
    expect(landAsset(editor, "u", audio)).toBe("there")
    const { blocks, annotations } = documentOf(editor)
    expect(blocks[0]).toMatchObject({ content: [{ text: "Oye. Mira " }, { text: "la voz" }, { text: " de ella" }] })
    expect(Object.values(annotations)).toEqual([{ type: "audio", assetId: ASSET }])
    expect(targetsOf(editor.state)).toEqual([])
  })

  it("lands a block where it was asked for, with somewhere to go on writing", () => {
    addTarget(editor, { id: "u", from: 21, to: 21 })
    editor.view.dispatch(editor.state.tr.insertText("Oye. ", 1))
    expect(landAsset(editor, "u", { ...audio, caption: "1998" })).toBe("there")
    expect(documentOf(editor).blocks.map((block) => block.type)).toEqual(["paragraph", "audio", "paragraph"])
    expect(documentOf(editor).blocks[1]).toEqual({ type: "audio", assetId: ASSET, caption: "1998" })
  })

  it("takes the place of the empty line it was asked from", () => {
    editor.chain().setTextSelection(20).splitBlock().run()
    addTarget(editor, { id: "u", from: 21, to: 21 })
    landAsset(editor, "u", audio)
    expect(documentOf(editor).blocks.map((block) => block.type)).toEqual(["paragraph", "audio", "paragraph"])
  })

  it("puts the file at the end when its phrase was deleted meanwhile: an upload is never lost", () => {
    addTarget(editor, { id: "u", from: 6, to: 12 })
    editor.commands.deleteRange({ from: 5, to: 14 })
    expect(landAsset(editor, "u", audio)).toBe("end")
    expect(documentOf(editor).blocks.at(-1)).toEqual({ type: "audio", assetId: ASSET })
  })

  it("is forgotten when the upload is cancelled, leaving the text as it was", () => {
    addTarget(editor, { id: "u", from: 6, to: 12 })
    dropTarget(editor, "u")
    expect(targetsOf(editor.state)).toEqual([])
    expect(documentOf(editor)).toEqual(DOCUMENT)
  })
})
