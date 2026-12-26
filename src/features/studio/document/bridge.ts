import { emptyDocument, isCleanText, type Annotation, type ContentBlock, type ContentDocument, type InlineRun, type TextBlock } from "@/features/content"
import { isDocumentLink } from "./links"

/**
 * The two ways between a stored document and what the editor holds (ProseMirror's JSON for the schema in ./schema).
 * Pure. Nothing is lost either way: only runs that look the same are joined, and the empty paragraphs at the end, which
 * the editor needs to have somewhere to write, are not content.
 */

export interface EditorMark {
  type: string
  attrs?: Record<string, unknown>
}
export interface EditorNode {
  type: string
  attrs?: Record<string, unknown>
  marks?: EditorMark[]
  content?: EditorNode[]
  text?: string
}

/** What a phrase carries, as the attributes of its mark: the annotation and the id that ties its runs together. */
export interface PhraseAttrs {
  id: string
  kind: Annotation["type"]
  /** The asset, or the entry. */
  target: string
  /** Null for none: an empty caption is another thing. */
  caption: string | null
}

export function phraseAttrs(id: string, annotation: Annotation): PhraseAttrs {
  if (annotation.type === "entry") return { id, kind: "entry", target: annotation.entryId, caption: null }
  return { id, kind: annotation.type, target: annotation.assetId, caption: annotation.caption ?? null }
}

export function annotationOf({ kind, target, caption }: PhraseAttrs): Annotation {
  if (kind === "entry") return { type: "entry", entryId: target }
  return { type: kind, assetId: target, ...(caption === null ? {} : { caption }) }
}

/** An id no other phrase has. It is only used inside its document. */
export function newPhraseId(): string {
  const random = crypto.getRandomValues(new Uint32Array(2))
  return `f${random[0].toString(36)}${random[1].toString(36)}`
}

/** Without what the database refuses: control characters and halves of a surrogate pair. */
export function cleanText(text: string): string {
  return isCleanText(text) ? text : text.replace(/[^\P{Cc}\t\n]|\p{Cs}/gu, "")
}

// --- To the editor

function toMarks(run: InlineRun, document: ContentDocument): EditorMark[] {
  const marks: EditorMark[] = []
  if (run.strong) marks.push({ type: "bold" })
  if (run.em) marks.push({ type: "italic" })
  if (run.link !== undefined) marks.push({ type: "link", attrs: { href: run.link } })
  const annotation = run.annotation === undefined ? undefined : document.annotations[run.annotation]
  if (annotation) marks.push({ type: "phrase", attrs: { ...phraseAttrs(run.annotation!, annotation) } })
  return marks
}

function toNode(block: ContentBlock, document: ContentDocument): EditorNode {
  if (block.type === "separator") return { type: "separator" }
  if (!("content" in block)) return { type: block.type, attrs: { assetId: block.assetId, caption: block.caption ?? null } }
  const content = block.content.map((run): EditorNode => {
    const marks = toMarks(run, document)
    return { type: "text", text: run.text, ...(marks.length > 0 ? { marks } : {}) }
  })
  return {
    type: block.type,
    ...(block.type === "heading" ? { attrs: { level: block.level } } : {}),
    ...(content.length > 0 ? { content } : {}),
  }
}

export function toEditor(document: ContentDocument): EditorNode {
  const content = document.blocks.map((block) => toNode(block, document))
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] }
}

// --- From the editor

const sameRun = (a: InlineRun, b: InlineRun) =>
  a.strong === b.strong && a.em === b.em && a.link === b.link && a.annotation === b.annotation

/**
 * The document in the editor. An annotation id names one phrase: when it turns up on a second one (the plugin in
 * ./phrases keeps that from happening, this is what guarantees it) the second gets an id of its own.
 */
export function fromEditor(doc: EditorNode): ContentDocument {
  const result = emptyDocument()

  const runsOf = (nodes: readonly EditorNode[] = []): InlineRun[] => {
    const runs: InlineRun[] = []
    // The id of the phrase the last run belongs to, as the editor has it (`given`) and as the document does (`id`).
    let given: string | null = null
    let id = ""
    for (const node of nodes) {
      const text = cleanText(node.text ?? "")
      if (text === "") continue
      const run: InlineRun = { text }
      for (const mark of node.marks ?? []) {
        if (mark.type === "bold") run.strong = true
        else if (mark.type === "italic") run.em = true
        else if (mark.type === "link" && isDocumentLink(String(mark.attrs?.href))) run.link = String(mark.attrs?.href)
      }
      const phrase = node.marks?.find((mark) => mark.type === "phrase")?.attrs as PhraseAttrs | undefined
      if (phrase) {
        if (given !== phrase.id) {
          id = Object.hasOwn(result.annotations, phrase.id) ? newPhraseId() : phrase.id
          result.annotations[id] = annotationOf(phrase)
        }
        run.annotation = id
      }
      given = phrase?.id ?? null
      const last = runs.at(-1)
      if (last && sameRun(last, run)) last.text += run.text
      else runs.push(run)
    }
    return runs
  }

  const nodes = [...(doc.content ?? [])]
  while (nodes.length > 0 && nodes.at(-1)!.type === "paragraph" && !nodes.at(-1)!.content?.length) nodes.pop()
  result.blocks = nodes.map((node): ContentBlock => {
    switch (node.type) {
      case "separator":
        return { type: "separator" }
      case "image":
      case "video":
      case "audio": {
        const { assetId, caption } = node.attrs as { assetId: string; caption: string | null }
        return { type: node.type, assetId, ...(caption === null ? {} : { caption }) }
      }
      case "heading":
        return { type: "heading", level: node.attrs?.level === 3 ? 3 : 2, content: runsOf(node.content) }
      default:
        return { type: node.type as Exclude<TextBlock["type"], "heading">, content: runsOf(node.content) }
    }
  })
  return result
}
