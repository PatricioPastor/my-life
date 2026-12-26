import { parseDocument } from "@/features/content"

/** Whether the document takes this address: asked of the document itself, so the two can never disagree. */
export function isDocumentLink(href: string): boolean {
  return parseDocument({ version: 1, blocks: [{ type: "paragraph", content: [{ text: "x", link: href }] }], annotations: {} }).ok
}

/** What was typed in the link field, as an address: `ejemplo.com` and `ana@ejemplo.com` count. Null when it is none. */
export function toLink(typed: string): string | null {
  const value = typed.trim()
  const candidates = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(value)
    ? [`mailto:${value}`]
    : /^[a-z][a-z\d+.-]*:(?!\d)/i.test(value)
      ? [value]
      : /^[^\s/:]+\.[^\s/:]{2,}/.test(value)
        ? [`https://${value}`]
        : []
  return candidates.find(isDocumentLink) ?? null
}
