import type { Editor } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { AssetKind } from "@/features/content"
import { newPhraseId } from "./bridge"
import { phraseAt } from "./phrases"

/**
 * What is drawn on the text without being in it: where each upload on its way will land, the phrase the cursor is in, and
 * the slots between blocks the interface fills (a card under its paragraph where there is no margin for it). None of it
 * is in the document, so an upload that fails leaves nothing behind and is never saved.
 */

export interface Target {
  id: string
  /** The phrase it is for. For a file of its own, both are the gap between two blocks where it goes. */
  from: number
  to: number
}

interface Drawn {
  targets: readonly Target[]
  /** No room beside the text: cards open under their paragraph. */
  narrow: boolean
}
type Change = { add: Target } | { drop: string } | { narrow: boolean }

const key = new PluginKey<Drawn>("targets")

export const targetsOf = (state: EditorState): readonly Target[] => key.getState(state)?.targets ?? []
export const uploadSlot = (id: string) => `upload:${id}`
export const phraseSlot = (id: string) => `phrase:${id}`

function apply(tr: Transaction, before: Drawn): Drawn {
  let { targets, narrow } = before
  if (tr.docChanged) {
    targets = targets.flatMap((target) => {
      if (target.from === target.to) {
        const at = tr.doc.resolve(tr.mapping.map(target.from))
        const gap = at.depth === 0 ? at.pos : at.after(1)
        return [{ ...target, from: gap, to: gap }]
      }
      const from = tr.mapping.map(target.from, 1)
      const to = tr.mapping.map(target.to, -1)
      return from < to ? [{ ...target, from, to }] : []
    })
  }
  const change = tr.getMeta(key) as Change | undefined
  if (change && "add" in change) targets = [...targets.filter(({ id }) => id !== change.add.id), change.add]
  if (change && "drop" in change) targets = targets.filter(({ id }) => id !== change.drop)
  if (change && "narrow" in change) narrow = change.narrow
  return { targets, narrow }
}

/** `slot` gives the element a card is drawn in: the same one every time for the same name. */
export function targets(slot: (name: string) => HTMLElement): Plugin<Drawn> {
  const widget = (at: number, name: string) =>
    Decoration.widget(at, () => slot(name), { key: name, side: -1, ignoreSelection: true, stopEvent: () => true })
  return new Plugin<Drawn>({
    key,
    state: { init: () => ({ targets: [], narrow: false }), apply },
    props: {
      decorations(state) {
        const { targets: waiting, narrow } = key.getState(state)!
        const drawn: Decoration[] = []
        for (const { id, from, to } of waiting) {
          if (from === to) drawn.push(widget(from, uploadSlot(id)))
          else {
            drawn.push(Decoration.inline(from, to, { class: "phrase-waiting" }))
            if (narrow) drawn.push(widget(state.doc.resolve(to).after(1), uploadSlot(id)))
          }
        }
        const phrase = phraseAt(state)
        if (phrase) {
          drawn.push(Decoration.inline(phrase.from, phrase.to, { class: "phrase-on" }))
          if (narrow) drawn.push(widget(state.doc.resolve(phrase.to).after(1), phraseSlot(phrase.id)))
        }
        return DecorationSet.create(state.doc, drawn)
      },
    },
  })
}

const send = (editor: Editor, change: Change, tr = editor.state.tr) => editor.view.dispatch(tr.setMeta(key, change).setMeta("addToHistory", tr.docChanged))

export const addTarget = (editor: Editor, target: Target) => send(editor, { add: target })
export const dropTarget = (editor: Editor, id: string) => send(editor, { drop: id })
export const setNarrow = (editor: Editor, narrow: boolean) => {
  if (key.getState(editor.state)?.narrow !== narrow) send(editor, { narrow })
}

/** The gap where a new block goes: in place of the empty line the cursor is on, or after the block it is in. */
export function gapAtCursor(state: EditorState): number {
  const { $to } = state.selection
  if ($to.depth === 0) return $to.pos
  return $to.parent.type.name === "paragraph" && $to.parent.content.size === 0 ? $to.before(1) : $to.after(1)
}

/** Puts a block in a gap. An empty line there gives way to it, and there is always a line after it to go on writing. */
export function insertBlock(tr: Transaction, gap: number, name: string, attrs?: Record<string, unknown>): Transaction {
  const { nodes } = tr.doc.type.schema
  const next = tr.doc.resolve(gap).nodeAfter
  const end = next?.type === nodes.paragraph && next.content.size === 0 ? gap + next.nodeSize : gap
  const block = nodes[name].create(attrs)
  return tr.replaceWith(gap, end, end === tr.doc.content.size ? [block, nodes.paragraph.create()] : [block])
}

/**
 * Puts an uploaded file where it was asked for. When its phrase is gone, at the end of the text: the file is up, and
 * taking it out is one click.
 */
export function landAsset(editor: Editor, id: string, asset: { kind: AssetKind; assetId: string; caption: string | null }): "there" | "end" {
  const { state } = editor
  const target = targetsOf(state).find((item) => item.id === id)
  const { kind, assetId, caption } = asset
  if (target && target.from !== target.to) {
    const mark = state.schema.marks.phrase.create({ id: newPhraseId(), kind, target: assetId, caption })
    send(editor, { drop: id }, state.tr.addMark(target.from, target.to, mark))
    return "there"
  }
  const last = state.doc.lastChild
  const end = state.doc.content.size - (last?.type.name === "paragraph" && last.content.size === 0 ? last.nodeSize : 0)
  send(editor, { drop: id }, insertBlock(state.tr, target?.from ?? end, kind, { assetId, caption }))
  return target ? "there" : "end"
}
