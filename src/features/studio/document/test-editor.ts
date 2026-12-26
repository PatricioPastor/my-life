import { Editor } from "@tiptap/core"
import type { ContentDocument } from "@/features/content"
import { fromEditor, toEditor, type EditorNode } from "./bridge"
import { PASTE_PROPS, studioExtensions } from "./schema"

// jsdom has no ClipboardEvent, which ProseMirror makes to paste. It carries no data here.
globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent

/** The real editor, for the tests. */
export function createStudioEditor(document: ContentDocument, onRefused?: (reason: string) => void): Editor {
  const element = window.document.createElement("div")
  window.document.body.append(element)
  return new Editor({ element, extensions: studioExtensions({ onRefused }), content: toEditor(document), editorProps: PASTE_PROPS })
}

export const documentOf = (editor: Editor) => fromEditor(editor.getJSON() as EditorNode)
