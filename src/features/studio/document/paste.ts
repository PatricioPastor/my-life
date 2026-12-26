import { Fragment, Slice, type Mark, type Node } from "@tiptap/pm/model"
import { DOCUMENT_LIMITS } from "@/features/content"
import { cleanText } from "./bridge"
import { isDocumentLink } from "./links"

/**
 * What is pasted, brought down to what the format has. Word, Google Docs and web pages write bold, headings, lists and
 * empty lines each in their own way: this reads what they mean and writes it again as paragraphs, two levels of heading,
 * quotes, separators, bold, italic and links. Everything else (styles, images, tables, scripts, comments) stays out.
 */

type BlockTag = "p" | "h2" | "h3" | "blockquote"
interface Inline {
  strong: boolean
  em: boolean
  href: string | null
}
interface Context extends Inline {
  block: BlockTag
  /** Inside a list item: what goes before its text. */
  marker: { text: string } | null
}

const SKIPPED = new Set(["style", "script", "title", "meta", "link", "template", "noscript", "iframe", "object", "svg", "math", "canvas", "select", "textarea", "video", "audio", "img", "picture"])
const BLOCKS = new Set(["p", "div", "section", "article", "aside", "main", "header", "footer", "nav", "ul", "ol", "li", "dl", "dt", "dd", "table", "tbody", "thead", "tfoot", "tr", "td", "th", "caption", "pre", "address", "figure", "figcaption", "form", "fieldset", "details", "summary", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"])
/** What the editor itself puts on the clipboard. */
const OURS = "p,h2,h3,blockquote,hr,strong,em,a,span[data-phrase],figure[data-media]"

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Copied from an editor with this very schema: every element is ours and a quote holds no blocks. */
function isOurs(body: HTMLElement): boolean {
  if (!body.querySelector("[data-pm-slice]") || body.querySelector("blockquote p, blockquote blockquote")) return false
  return [...body.querySelectorAll("*")].every((element) => element.matches(OURS))
}

const styleOf = (element: Element) => (element.getAttribute("style") ?? "").toLowerCase()

/** Bold and italic, from the tag or from the style, which wins: Google Docs wraps everything in a `<b>` that is not bold. */
function inlineOf(element: Element, tag: string, context: Context): Inline {
  const style = styleOf(element)
  const weight = /(?:^|;)\s*font-weight\s*:\s*(\w+)/.exec(style)?.[1]
  const slant = /(?:^|;)\s*font-style\s*:\s*(\w+)/.exec(style)?.[1]
  const strong = weight ? weight === "bold" || weight === "bolder" || Number(weight) >= 600 : context.strong || tag === "b" || tag === "strong"
  const em = slant ? slant === "italic" || slant === "oblique" : context.em || tag === "i" || tag === "em"
  const href = tag === "a" ? element.getAttribute("href") : null
  return { strong, em, href: href !== null && isDocumentLink(href) ? href : context.href }
}

export function cleanPastedHtml(html: string): string {
  // Inert: nothing in it runs or loads.
  const { body } = new DOMParser().parseFromString(html, "text/html")
  if (isOurs(body)) return html

  const out: string[] = []
  let runs: ({ text: string } & Inline)[] = []
  let block: BlockTag = "p"

  const flush = () => {
    const first = runs.find((run) => run.text.trim() !== "")
    if (!first) {
      runs = []
      return
    }
    while (runs[0] !== first) runs.shift()
    while (runs.at(-1)!.text.trim() === "") runs.pop()
    first.text = first.text.trimStart()
    runs.at(-1)!.text = runs.at(-1)!.text.trimEnd()
    const inner = runs.map(({ text, strong, em, href }) => {
      let piece = escape(text)
      if (em) piece = `<em>${piece}</em>`
      if (strong) piece = `<strong>${piece}</strong>`
      return href === null ? piece : `<a href="${escape(href)}">${piece}</a>`
    })
    out.push(`<${block}>${inner.join("")}</${block}>`)
    runs = []
  }

  const write = (text: string, context: Context) => {
    let value = cleanText(text).replace(/[ \t\r\n\f]+/g, " ")
    // One space between words, whatever tags are in between.
    if (/[ ]$/.test(runs.at(-1)?.text ?? " ")) value = value.replace(/^ /, "")
    if (value === "") return
    if (context.marker && value.trim() !== "") {
      runs.push({ text: context.marker.text, strong: false, em: false, href: null })
      context.marker.text = ""
    }
    runs.push({ text: value, strong: context.strong, em: context.em, href: context.href })
  }

  const walk = (node: globalThis.Node, context: Context) => {
    if (node.nodeType === 3) return write(node.nodeValue ?? "", context)
    if (node.nodeType !== 1) return
    const element = node as Element
    const tag = element.localName
    const style = styleOf(element)
    if (SKIPPED.has(tag) || /display\s*:\s*none|mso-hide\s*:\s*all/.test(style)) return
    if (/mso-list\s*:\s*ignore/.test(style)) {
      // Word writes the bullet or the number of a list as text of its own.
      const written = (element.textContent ?? "").trim()
      runs.push({ text: /^[\da-z]{1,4}[.)]$/i.test(written) ? `${written} ` : "– ", strong: false, em: false, href: null })
      return
    }
    if (tag === "hr") {
      flush()
      out.push("<hr>")
      return
    }
    if (tag === "br") {
      flush()
      return
    }

    const isBlock = BLOCKS.has(tag)
    const inside: Context = { ...context, ...inlineOf(element, tag, context) }
    if (tag === "blockquote") inside.block = "blockquote"
    else if (/^h[1-6]$/.test(tag) && context.block !== "blockquote") inside.block = tag <= "h2" ? "h2" : "h3"
    if (tag === "li") {
      const list = element.parentElement
      const position = [...(list?.children ?? [])].filter((item) => item.localName === "li").indexOf(element)
      inside.marker = { text: list?.localName === "ol" ? `${(Number(list.getAttribute("start")) || 1) + position}. ` : "– " }
    }
    if (isBlock) {
      flush()
      block = inside.block
    }
    for (const child of element.childNodes) walk(child, inside)
    if (isBlock) {
      flush()
      block = context.block
    }
  }

  const start: Context = { block: "p", strong: false, em: false, href: null, marker: null }
  for (const child of body.childNodes) walk(child, start)
  flush()
  return out.join("")
}

/** The text and the captions of a slice, without what the database refuses. For whatever did not come through the HTML. */
export function cleanPastedSlice(slice: Slice): Slice {
  const caption = (attrs: Mark["attrs"]) =>
    typeof attrs.caption === "string" ? { ...attrs, caption: cleanText(attrs.caption).slice(0, DOCUMENT_LIMITS.captionChars) } : attrs
  const cleanMarks = (marks: readonly Mark[]) => marks.map((mark) => mark.type.create(caption(mark.attrs)))
  const clean = (fragment: Fragment): Fragment => {
    const nodes: Node[] = []
    fragment.forEach((node) => {
      if (!node.isText) nodes.push(node.type.create(caption(node.attrs), clean(node.content), node.marks))
      else {
        const text = cleanText(node.text ?? "")
        if (text !== "") nodes.push(node.type.schema.text(text, cleanMarks(node.marks)))
      }
    })
    return Fragment.fromArray(nodes)
  }
  return new Slice(clean(slice.content), slice.openStart, slice.openEnd)
}
