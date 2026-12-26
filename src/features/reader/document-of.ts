import type { ContentBlock, ContentDocument, InlineRun } from "@/features/content/document"
import type { Block, InlineRun as MarkdownRun } from "@/shared/content"

const runOf = ({ kind, text }: MarkdownRun): InlineRun => (kind === "text" ? { text } : { text, [kind]: true })

function blockOf(block: Block): ContentBlock {
  switch (block.type) {
    case "break":
      return { type: "separator" }
    case "subheading":
      return { type: "heading", level: 2, content: [{ text: block.text }] }
    default:
      return { type: block.type, content: block.runs.map(runOf) }
  }
}

/** A Markdown case study (content/projects) as a document, so it is drawn like the ones written on the site. */
export function documentOf(blocks: readonly Block[]): ContentDocument {
  return { version: 1, blocks: blocks.map(blockOf), annotations: {} }
}
