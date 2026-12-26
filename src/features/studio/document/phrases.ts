import type { Editor } from "@tiptap/core"
import type { Mark, MarkType, Node } from "@tiptap/pm/model"
import { Plugin, type EditorState } from "@tiptap/pm/state"
import { newPhraseId, type PhraseAttrs } from "./bridge"

/** A phrase where it is in the document. */
export interface Phrase extends PhraseAttrs {
  from: number
  to: number
  text: string
}

const phraseMark = (node: Node): Mark | undefined => node.marks.find((mark) => mark.type.name === "phrase")

/** Every phrase, in reading order. One that is interrupted, or goes on in another block, counts once for each piece. */
export function findPhrases(doc: Node): Phrase[] {
  const found: Phrase[] = []
  doc.descendants((block, start) => {
    if (!block.isTextblock) return
    let open: Phrase | null = null
    block.forEach((child, offset) => {
      const attrs = phraseMark(child)?.attrs as PhraseAttrs | undefined
      const from = start + 1 + offset
      if (!attrs) open = null
      else if (open?.id === attrs.id) {
        open.to = from + child.nodeSize
        open.text += child.text ?? ""
      } else {
        open = { ...attrs, from, to: from + child.nodeSize, text: child.text ?? "" }
        found.push(open)
      }
    })
    return false
  })
  return found
}

const sameThing = (a: PhraseAttrs, b: PhraseAttrs) => a.kind === b.kind && a.target === b.target && a.caption === b.caption

/**
 * Keeps one id on one phrase after every edit. Splitting a paragraph inside a phrase, writing a link over its middle or
 * pasting a copy leaves the same id in two places: the later ones get their own. Joining the halves again makes them one.
 */
export function uniquePhrases(): Plugin {
  return new Plugin({
    appendTransaction(transactions, _before, state) {
      if (!transactions.some((tr) => tr.docChanged)) return null
      const type: MarkType = state.schema.marks.phrase
      const seen = new Set<string>()
      const tr = state.tr
      let last: { phrase: Phrase; id: string } | null = null
      for (const phrase of findPhrases(state.doc)) {
        const joins: boolean = last !== null && last.phrase.to === phrase.from && sameThing(last.phrase, phrase)
        const id: string = joins ? last!.id : seen.has(phrase.id) ? newPhraseId() : phrase.id
        seen.add(id)
        if (id !== phrase.id) {
          const { kind, target, caption } = phrase
          tr.addMark(phrase.from, phrase.to, type.create({ id, kind, target, caption }))
        }
        last = { phrase, id }
      }
      return tr.docChanged ? tr : null
    },
  })
}

/** The phrase the cursor or the selection is in. */
export function phraseAt(state: EditorState): Phrase | null {
  const { from, to } = state.selection
  return findPhrases(state.doc).find((phrase) => phrase.from <= from && to <= phrase.to && (from < phrase.to || from !== to)) ?? null
}

/** The selected words without the spaces around them. Null when there are none, or they are in more than one block. */
export function selectedPhrase(state: EditorState): { from: number; to: number } | null {
  const { $from, $to, empty } = state.selection
  if (empty || !$from.sameParent($to) || !$from.parent.isTextblock) return null
  const text = state.doc.textBetween($from.pos, $to.pos, undefined, " ")
  const from = $from.pos + (text.length - text.trimStart().length)
  const to = $to.pos - (text.length - text.trimEnd().length)
  return from < to ? { from, to } : null
}

export function addPhrase(editor: Editor, range: { from: number; to: number }, attrs: Omit<PhraseAttrs, "id">): string {
  const id = newPhraseId()
  editor.view.dispatch(editor.state.tr.addMark(range.from, range.to, editor.schema.marks.phrase.create({ ...attrs, id })))
  return id
}

/** Changes what a phrase carries. False when the phrase is gone. */
export function updatePhrase(editor: Editor, id: string, change: Partial<Omit<PhraseAttrs, "id">>): boolean {
  const phrase = findPhrases(editor.state.doc).find((item) => item.id === id)
  if (!phrase) return false
  const { kind, target, caption } = { ...phrase, ...change }
  editor.view.dispatch(editor.state.tr.addMark(phrase.from, phrase.to, editor.schema.marks.phrase.create({ id, kind, target, caption })))
  return true
}

/** The words stay; what they carried goes. */
export function removePhrase(editor: Editor, id: string): boolean {
  const phrase = findPhrases(editor.state.doc).find((item) => item.id === id)
  if (!phrase) return false
  editor.view.dispatch(editor.state.tr.removeMark(phrase.from, phrase.to, editor.schema.marks.phrase))
  return true
}
