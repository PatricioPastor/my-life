import { Extension, InputRule, Mark, Node, textblockTypeInputRule, type Extensions, type NodeViewRenderer } from "@tiptap/core"
import { Bold } from "@tiptap/extension-bold"
import { Document } from "@tiptap/extension-document"
import { Heading } from "@tiptap/extension-heading"
import { Italic } from "@tiptap/extension-italic"
import { Link } from "@tiptap/extension-link"
import { Paragraph } from "@tiptap/extension-paragraph"
import { Text } from "@tiptap/extension-text"
import { Dropcursor, Gapcursor, UndoRedo } from "@tiptap/extensions"
import { isUuid, type AssetKind } from "@/features/content"
import { isDocumentLink } from "./links"
import { limits } from "./limits"
import { cleanPastedHtml, cleanPastedSlice } from "./paste"
import { uniquePhrases } from "./phrases"
import { targets } from "./targets"

/**
 * The editor's schema: the document format and nothing else, one node or mark for each thing it has. A quote and a
 * heading hold text, never other blocks, so the document stays the flat list it is stored as.
 */

const Section = Heading.extend({
  addAttributes() {
    return { level: { default: 2, rendered: false } }
  },
}).configure({ levels: [2, 3] })

const Quote = Node.create({
  name: "quote",
  group: "block",
  content: "inline*",
  defining: true,
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: () => ["blockquote", 0],
  addInputRules() {
    return [textblockTypeInputRule({ find: /^>\s$/, type: this.type })]
  },
})

const Separator = Node.create({
  name: "separator",
  group: "block",
  atom: true,
  parseHTML: () => [{ tag: "hr" }],
  renderHTML: () => ["hr"],
  addInputRules() {
    return [
      new InputRule({
        find: /^(?:---|—-|\*\*\*)$/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          // The line it was typed on gives way to it, and the writing goes on in the next one.
          state.tr.replaceWith($from.before(), $from.after(), [this.type.create(), state.schema.nodes.paragraph.create()])
        },
      }),
    ]
  },
})

/** The tag a media block travels as inside the clipboard. The attributes are checked on the way in. */
const media = (kind: AssetKind, view?: NodeViewRenderer) =>
  Node.create({
    name: kind,
    group: "block",
    atom: true,
    draggable: true,
    addAttributes: () => ({
      assetId: {
        default: null,
        parseHTML: (element: HTMLElement) => element.dataset.asset,
        renderHTML: ({ assetId }: Record<string, unknown>) => ({ "data-asset": assetId }),
      },
      caption: {
        default: null,
        parseHTML: (element: HTMLElement) => element.dataset.caption ?? null,
        renderHTML: ({ caption }: Record<string, unknown>) => (caption === null ? {} : { "data-caption": caption }),
      },
    }),
    parseHTML: () => [{ tag: `figure[data-media="${kind}"]`, getAttrs: (element) => (isUuid(element.dataset.asset) ? null : false) }],
    renderHTML: ({ HTMLAttributes }) => ["figure", { ...HTMLAttributes, "data-media": kind }],
    ...(view ? { addNodeView: () => view } : {}),
  })

const PHRASE_KINDS: readonly unknown[] = ["audio", "image", "video", "entry"]

/** A phrase that carries something. It does one thing, so it takes the place of a link and a link takes its. */
const Phrase = Mark.create({
  name: "phrase",
  excludes: "phrase link",
  // Text typed right after a phrase is not part of it.
  inclusive: false,
  addAttributes: () => ({
    id: { default: null, parseHTML: (e: HTMLElement) => e.dataset.phrase, renderHTML: (a: Record<string, unknown>) => ({ "data-phrase": a.id }) },
    kind: { default: null, parseHTML: (e: HTMLElement) => e.dataset.kind, renderHTML: (a: Record<string, unknown>) => ({ "data-kind": a.kind }) },
    target: { default: null, parseHTML: (e: HTMLElement) => e.dataset.target, renderHTML: (a: Record<string, unknown>) => ({ "data-target": a.target }) },
    caption: {
      default: null,
      parseHTML: (e: HTMLElement) => e.dataset.caption ?? null,
      renderHTML: (a: Record<string, unknown>) => (a.caption === null ? {} : { "data-caption": a.caption }),
    },
  }),
  parseHTML: () => [
    {
      tag: "span[data-phrase]",
      getAttrs: ({ dataset }) =>
        /^[A-Za-z0-9_-]{1,40}$/.test(dataset.phrase ?? "") && PHRASE_KINDS.includes(dataset.kind) && isUuid(dataset.target) ? null : false,
    },
  ],
  renderHTML: ({ HTMLAttributes }) => ["span", { ...HTMLAttributes, class: "phrase" }, 0],
})

const PlainLink = Link.extend({
  excludes: "link phrase",
  addAttributes: () => ({ href: { default: null, parseHTML: (element: HTMLElement) => element.getAttribute("href") } }),
}).configure({ autolink: false, openOnClick: false, defaultProtocol: "https", isAllowedUri: isDocumentLink, HTMLAttributes: {} })

export interface StudioOptions {
  /** Hears, in Spanish, why an edit did not go in. */
  onRefused?: (reason: string) => void
  /** How an image, a video and an audio are shown. Without it, as an empty `<figure>`. */
  mediaView?: NodeViewRenderer
  /** The element the interface draws in for a slot (see ./targets). */
  slot?: (name: string) => HTMLElement
}

/** What the format needs of every edit and every paste, whatever made it. */
const rules = ({ onRefused = () => {}, slot = () => document.createElement("div") }: StudioOptions) =>
  Extension.create({
    name: "documentRules",
    // The format has no line break inside a paragraph.
    addKeyboardShortcuts() {
      return { "Shift-Enter": () => this.editor.commands.splitBlock() }
    },
    addProseMirrorPlugins: () => [uniquePhrases(), limits(onRefused), targets(slot)],
  })

export function studioExtensions(options: StudioOptions = {}): Extensions {
  return [
    Document,
    Paragraph,
    Text,
    Section,
    Quote,
    Separator,
    media("image", options.mediaView),
    media("video", options.mediaView),
    media("audio", options.mediaView),
    Bold,
    Italic,
    PlainLink,
    Phrase,
    UndoRedo,
    Dropcursor.configure({ color: "var(--signal)", width: 1 }),
    Gapcursor,
    rules(options),
  ]
}

/** For the editor's `editorProps`: what is pasted or dropped comes in as the format has it. */
export const PASTE_PROPS = {
  transformPastedHTML: cleanPastedHtml,
  transformPasted: cleanPastedSlice,
}
