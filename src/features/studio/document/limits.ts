import type { Node } from "@tiptap/pm/model"
import { Plugin } from "@tiptap/pm/state"
import { DOCUMENT_LIMITS } from "@/features/content"
import { fromEditor, type EditorNode } from "./bridge"
import { findPhrases } from "./phrases"

const number = new Intl.NumberFormat("es")

/** Why a document in the editor would not fit the format, in Spanish. Null when it does. */
export function limitProblem(doc: Node): string | null {
  const L = DOCUMENT_LIMITS
  if (doc.childCount > L.blocks) return `Un texto tiene hasta ${number.format(L.blocks)} párrafos y archivos.`
  let chars = 0
  let runs = 0
  let problem: string | null = null
  doc.forEach((block) => {
    if (!block.isTextblock) return
    chars += block.content.size
    runs += block.childCount
    if (block.content.size > L.blockChars) problem ??= `Un párrafo tiene hasta ${number.format(L.blockChars)} caracteres. Divídelo en dos.`
    if (block.childCount > L.runsPerBlock) problem ??= "Este párrafo tiene demasiados cambios de estilo. Divídelo en dos."
  })
  if (problem) return problem
  if (chars > L.textChars) return `Un texto tiene hasta ${number.format(L.textChars)} caracteres.`
  const phrases = findPhrases(doc).length
  if (phrases > L.annotations) return `Un texto tiene hasta ${L.annotations} frases marcadas.`
  // Three bytes a character is the most UTF-8 takes here. The exact weight is only worked out when it could matter.
  const atMost = chars * 3 + runs * 2200 + doc.childCount * 1300 + phrases * 1300
  if (atMost > L.bytes && new TextEncoder().encode(JSON.stringify(fromEditor(doc.toJSON() as EditorNode))).length > L.bytes) {
    return "El texto pesa más de lo que se puede guardar."
  }
  return null
}

/** Refuses the edit that would go over a limit, saying why, and leaves everything as it was. Making it smaller always works. */
export function limits(onRefused: (reason: string) => void): Plugin {
  return new Plugin({
    filterTransaction(tr) {
      if (!tr.docChanged) return true
      const problem = limitProblem(tr.doc)
      if (problem === null || (tr.doc.nodeSize < tr.before.nodeSize && limitProblem(tr.before) !== null)) return true
      onRefused(problem)
      return false
    },
  })
}
