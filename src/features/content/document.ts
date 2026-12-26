/**
 * The body of an entry: a small, versioned JSON document. This module owns its type, its validation and its limits, and
 * is pure and client-safe, so the editor, the server and the reader all agree. It is data, never HTML.
 *
 *  - A document is a flat list of blocks. Text blocks hold runs: a stretch of text with its marks.
 *  - A run can belong to an annotation, by id. The annotation says what the phrase carries: an audio, an image, a video
 *    or a link to another entry. A phrase is one or more runs in a row, inside one block.
 *  - `parseDocument` is the only way from unknown data to a `ContentDocument`. It knows every key of every node: anything
 *    else is refused, never dropped, and never looked into, so how deep the input nests does not matter.
 */

export const DOCUMENT_VERSION = 1

export const DOCUMENT_LIMITS = {
  /** UTF-8 bytes of the document as JSON. Under the 1 MB a Server Action takes and the database's own check. */
  bytes: 512 * 1024,
  blocks: 1000,
  runsPerBlock: 500,
  blockChars: 20_000,
  textChars: 200_000,
  annotations: 300,
  captionChars: 300,
  linkChars: 2048,
} as const

export type AssetKind = "image" | "video" | "audio"

export interface InlineRun {
  text: string
  strong?: true
  em?: true
  /** An `http`, `https` or `mailto` address. Never on an annotated phrase: a phrase does one thing. */
  link?: string
  /** The id of the annotation this phrase carries. */
  annotation?: string
}

export type TextBlock =
  | { type: "paragraph"; content: InlineRun[] }
  | { type: "heading"; level: 2 | 3; content: InlineRun[] }
  | { type: "quote"; content: InlineRun[] }
export interface MediaBlock {
  type: AssetKind
  assetId: string
  caption?: string
}
export type ContentBlock = TextBlock | { type: "separator" } | MediaBlock

export type Annotation = { type: AssetKind; assetId: string; caption?: string } | { type: "entry"; entryId: string }

export interface ContentDocument {
  version: typeof DOCUMENT_VERSION
  blocks: ContentBlock[]
  annotations: Record<string, Annotation>
}

export type DocumentErrorCode =
  | "invalid_type"
  | "invalid_value"
  | "invalid_text"
  | "invalid_id"
  | "invalid_link"
  | "unsupported_version"
  | "unknown_key"
  | "unknown_block"
  | "unknown_annotation"
  | "orphan_annotation"
  | "nested_annotation"
  | "too_large"

export interface DocumentError {
  /** Where, from the root: `blocks[2].content[0].link`. Empty for the document as a whole. */
  path: string
  code: DocumentErrorCode
  message: string
}

export type ParseDocumentResult = { ok: true; document: ContentDocument } | { ok: false; error: DocumentError }

const ASSET_KINDS: readonly string[] = ["image", "video", "audio"] satisfies AssetKind[]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ANNOTATION_ID = /^[A-Za-z0-9_-]{1,40}$/
const LINK_SCHEME = /^(?:https?:\/\/|mailto:)/i
/** Control characters but tab and line feed, and half a surrogate pair: PostgreSQL's jsonb refuses some of them. */
const BAD_TEXT = /[^\P{Cc}\t\n]|\p{Cs}/u

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value)
/** True for text the database can hold and a page can show. */
export const isCleanText = (value: string): boolean => !BAD_TEXT.test(value)

class Refusal extends Error {
  constructor(readonly error: DocumentError) {
    super(error.message)
  }
}

function refuse(path: string, code: DocumentErrorCode, message: string): never {
  throw new Refusal({ path, code, message: path === "" ? message : `${path}: ${message}` })
}

type Fields = Record<string, unknown>

function record(value: unknown, path: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) refuse(path, "invalid_type", "must be an object.")
  return value as Fields
}

/** A field of its own, never one that comes from a prototype. */
const own = (fields: Fields, key: string): unknown => (Object.hasOwn(fields, key) ? fields[key] : undefined)
const at = (path: string, key: string) => (path === "" ? key : `${path}.${key}`)

function onlyKeys(fields: Fields, allowed: readonly string[], path: string) {
  for (const key of Object.keys(fields)) {
    if (!allowed.includes(key)) refuse(at(path, key), "unknown_key", `is not part of the format here; expected ${allowed.join(", ")}.`)
  }
}

function list(value: unknown, max: number, path: string): unknown[] {
  if (!Array.isArray(value)) refuse(path, "invalid_type", "must be a list.")
  if (value.length > max) refuse(path, "too_large", `has ${value.length} items; the most is ${max}.`)
  return value
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string") refuse(path, "invalid_type", "must be a string.")
  if (!isCleanText(value)) refuse(path, "invalid_text", "has a control character or half a surrogate pair.")
  return value
}

function uuid(value: unknown, path: string): string {
  if (!isUuid(value)) refuse(path, "invalid_id", "must be a lowercase UUID.")
  return value
}

function parseCaption(fields: Fields, path: string): { caption?: string } {
  if (!Object.hasOwn(fields, "caption")) return {}
  const caption = text(fields.caption, at(path, "caption"))
  if (caption.length > DOCUMENT_LIMITS.captionChars) {
    refuse(at(path, "caption"), "too_large", `has ${caption.length} characters; the most is ${DOCUMENT_LIMITS.captionChars}.`)
  }
  return { caption }
}

function parseLink(value: unknown, path: string): string {
  if (typeof value !== "string") refuse(path, "invalid_type", "must be a string.")
  if (value.length > DOCUMENT_LIMITS.linkChars) {
    refuse(path, "too_large", `has ${value.length} characters; the most is ${DOCUMENT_LIMITS.linkChars}.`)
  }
  // The raw text decides, not what a URL parser makes of it: parsers skip spaces and line breaks inside a scheme.
  const valid = LINK_SCHEME.test(value) && !/\s/.test(value) && isCleanText(value) && URL.canParse(value)
  if (!valid || (/^mailto:/i.test(value) && !value.includes("@"))) {
    refuse(path, "invalid_link", "must be a complete http, https or mailto address.")
  }
  return value
}

function parseAnnotationId(value: unknown, path: string): string {
  if (typeof value !== "string") refuse(path, "invalid_type", "must be the id of one annotation.")
  // Every id is also a key: names an object already has (constructor, toString) are not ids.
  if (!ANNOTATION_ID.test(value) || value in Object.prototype) {
    refuse(path, "invalid_id", "must be 1 to 40 letters, digits, - or _, and not a reserved name.")
  }
  return value
}

/** Which annotations the phrases read so far have used, and how much text there was. */
interface Progress {
  used: Set<string>
  chars: number
}

function parseRuns(value: unknown, annotations: Readonly<Record<string, Annotation>>, progress: Progress, path: string): InlineRun[] {
  const runs: InlineRun[] = []
  let chars = 0
  let current: string | undefined
  for (const [i, item] of list(value, DOCUMENT_LIMITS.runsPerBlock, path).entries()) {
    const here = `${path}[${i}]`
    const fields = record(item, here)
    onlyKeys(fields, ["text", "strong", "em", "link", "annotation"], here)
    const run: InlineRun = { text: text(own(fields, "text"), at(here, "text")) }
    if (run.text === "") refuse(at(here, "text"), "invalid_value", "must not be empty: leave the run out.")
    for (const mark of ["strong", "em"] as const) {
      if (!Object.hasOwn(fields, mark)) continue
      if (fields[mark] !== true) refuse(at(here, mark), "invalid_value", "must be true, or left out.")
      run[mark] = true
    }
    if (Object.hasOwn(fields, "link")) run.link = parseLink(fields.link, at(here, "link"))

    let annotation: string | undefined
    if (Object.hasOwn(fields, "annotation")) {
      const where = at(here, "annotation")
      annotation = parseAnnotationId(fields.annotation, where)
      if (!Object.hasOwn(annotations, annotation)) refuse(where, "unknown_annotation", `there is no annotation "${annotation}".`)
      if (run.link !== undefined) refuse(where, "nested_annotation", "a phrase cannot carry an annotation and a link.")
      if (annotation !== current && progress.used.has(annotation)) {
        refuse(where, "nested_annotation", `"${annotation}" is already on another phrase, or has another annotation inside.`)
      }
      progress.used.add(annotation)
      run.annotation = annotation
    }
    current = annotation

    chars += run.text.length
    if (chars > DOCUMENT_LIMITS.blockChars) refuse(path, "too_large", `has more than ${DOCUMENT_LIMITS.blockChars} characters.`)
    runs.push(run)
  }
  progress.chars += chars
  if (progress.chars > DOCUMENT_LIMITS.textChars) refuse("", "too_large", `The text has more than ${DOCUMENT_LIMITS.textChars} characters.`)
  return runs
}

function parseBlock(value: unknown, annotations: Readonly<Record<string, Annotation>>, progress: Progress, path: string): ContentBlock {
  const fields = record(value, path)
  const type = own(fields, "type")
  switch (type) {
    case "paragraph":
    case "quote":
      onlyKeys(fields, ["type", "content"], path)
      return { type, content: parseRuns(own(fields, "content"), annotations, progress, at(path, "content")) }
    case "heading": {
      onlyKeys(fields, ["type", "level", "content"], path)
      const level = own(fields, "level")
      if (level !== 2 && level !== 3) refuse(at(path, "level"), "invalid_value", "must be 2 or 3.")
      return { type, level, content: parseRuns(own(fields, "content"), annotations, progress, at(path, "content")) }
    }
    case "separator":
      onlyKeys(fields, ["type"], path)
      return { type }
    case "image":
    case "video":
    case "audio":
      onlyKeys(fields, ["type", "assetId", "caption"], path)
      return { type, assetId: uuid(own(fields, "assetId"), at(path, "assetId")), ...parseCaption(fields, path) }
    default:
      return refuse(at(path, "type"), "unknown_block", "is not a kind of block this format has.")
  }
}

function parseAnnotation(value: unknown, path: string): Annotation {
  const fields = record(value, path)
  const type = own(fields, "type")
  if (type === "entry") {
    onlyKeys(fields, ["type", "entryId"], path)
    return { type, entryId: uuid(own(fields, "entryId"), at(path, "entryId")) }
  }
  if (type !== "image" && type !== "video" && type !== "audio") {
    refuse(at(path, "type"), "invalid_value", `must be entry, ${ASSET_KINDS.join(", ")}.`)
  }
  onlyKeys(fields, ["type", "assetId", "caption"], path)
  return { type, assetId: uuid(own(fields, "assetId"), at(path, "assetId")), ...parseCaption(fields, path) }
}

/** Reads unknown data as a document. The result is new, holds only what the format has, and says what was wrong first. */
export function parseDocument(input: unknown): ParseDocumentResult {
  try {
    const fields = record(input, "")
    onlyKeys(fields, ["version", "blocks", "annotations"], "")
    if (own(fields, "version") !== DOCUMENT_VERSION) {
      refuse("version", "unsupported_version", `must be ${DOCUMENT_VERSION}, the only version there is.`)
    }
    const blocks = list(own(fields, "blocks"), DOCUMENT_LIMITS.blocks, "blocks")

    const written = record(own(fields, "annotations"), "annotations")
    const ids = Object.keys(written)
    if (ids.length > DOCUMENT_LIMITS.annotations) {
      refuse("annotations", "too_large", `has ${ids.length} annotations; the most is ${DOCUMENT_LIMITS.annotations}.`)
    }
    const annotations: Record<string, Annotation> = {}
    for (const id of ids) {
      const path = at("annotations", id.slice(0, 60))
      annotations[parseAnnotationId(id, path)] = parseAnnotation(written[id], path)
    }

    const progress: Progress = { used: new Set(), chars: 0 }
    const document: ContentDocument = {
      version: DOCUMENT_VERSION,
      blocks: blocks.map((block, i) => parseBlock(block, annotations, progress, `blocks[${i}]`)),
      annotations,
    }
    const orphan = ids.find((id) => !progress.used.has(id))
    if (orphan !== undefined) refuse(at("annotations", orphan), "orphan_annotation", "no phrase carries this annotation.")

    const bytes = new TextEncoder().encode(JSON.stringify(document)).length
    if (bytes > DOCUMENT_LIMITS.bytes) refuse("", "too_large", `The document weighs ${bytes} bytes; the most is ${DOCUMENT_LIMITS.bytes}.`)
    return { ok: true, document }
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.error }
    throw error
  }
}

export function emptyDocument(): ContentDocument {
  return { version: DOCUMENT_VERSION, blocks: [], annotations: {} }
}

const isMedia = (block: ContentBlock): block is MediaBlock => ASSET_KINDS.includes(block.type)
const runsOf = (block: ContentBlock): readonly InlineRun[] => ("content" in block ? block.content : [])
const textOf = (block: ContentBlock): string => runsOf(block).map((run) => run.text).join("")

export interface AssetReference {
  id: string
  /** What the document uses it as. */
  kind: AssetKind
}

/** Every asset the document uses, blocks first, each (asset, kind) once. */
export function referencedAssets(document: ContentDocument): AssetReference[] {
  const found = new Map<string, AssetReference>()
  for (const item of [...document.blocks.filter(isMedia), ...Object.values(document.annotations)]) {
    if (item.type !== "entry") found.set(`${item.type} ${item.assetId}`, { id: item.assetId, kind: item.type })
  }
  return [...found.values()]
}

export function referencedAssetIds(document: ContentDocument): string[] {
  return [...new Set(referencedAssets(document).map((asset) => asset.id))]
}

/** Every entry a phrase links to, once. */
export function referencedEntryIds(document: ContentDocument): string[] {
  return [...new Set(Object.values(document.annotations).flatMap((a) => (a.type === "entry" ? [a.entryId] : [])))]
}

/** The text of every block that has some, one per line. */
export function plainText(document: ContentDocument): string {
  return document.blocks.map(textOf).filter((line) => line.trim() !== "").join("\n")
}

/** The start of the text, without headings, at most `max` characters and cut at a word. */
export function excerpt(document: ContentDocument, max = 200): string {
  const body = { ...document, blocks: document.blocks.filter((block) => block.type !== "heading") }
  const line = plainText(body).replace(/\s+/g, " ").trim()
  if (line.length <= max) return line
  // Without half a surrogate pair at the end, should the cut fall inside one.
  const cut = line.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "")
  const space = cut.lastIndexOf(" ")
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`
}

const WORDS_PER_MINUTE = 200

/** Whole minutes, one at least. */
export function readingMinutes(document: ContentDocument): number {
  const words = plainText(document).split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))
}

/** True when there is nothing to read, see or hear: no text but blanks, and no media. */
export function isEmptyDocument(document: ContentDocument): boolean {
  return plainText(document) === "" && !document.blocks.some(isMedia)
}

const sameMarks = (a: InlineRun, b: InlineRun) =>
  a.strong === b.strong && a.em === b.em && a.link === b.link && a.annotation === b.annotation

/**
 * The document as one reader may have it. A link to an entry that is not in `visibleEntryIds` becomes plain text, and
 * the result does not even tell that there was one: runs that now look the same are joined and the annotations are
 * numbered again (`n1`, `n2`...) in reading order. Media whose asset is not in `assets`, or is of another kind, is left
 * out the same way. Always run on the server, before the document leaves it.
 */
export function resolveForReader(
  document: ContentDocument,
  visibleEntryIds: Iterable<string>,
  assets: Iterable<{ id: string; kind: AssetKind }>,
): ContentDocument {
  const entries = new Set(visibleEntryIds)
  const kinds = new Map([...assets].map((asset) => [asset.id, asset.kind]))
  const readable = (item: Annotation | MediaBlock) =>
    item.type === "entry" ? entries.has(item.entryId) : kinds.get(item.assetId) === item.type

  const annotations: Record<string, Annotation> = {}
  const renamed = new Map<string, string>()
  const resolveRun = ({ annotation, ...run }: InlineRun): InlineRun => {
    const carried = annotation === undefined ? undefined : document.annotations[annotation]
    if (annotation === undefined || carried === undefined || !readable(carried)) return run
    const id = renamed.get(annotation) ?? `n${renamed.size + 1}`
    renamed.set(annotation, id)
    annotations[id] = { ...carried }
    return { ...run, annotation: id }
  }
  const resolveRuns = (runs: readonly InlineRun[]) => {
    const joined: InlineRun[] = []
    for (const run of runs.map(resolveRun)) {
      const last = joined.at(-1)
      if (last && sameMarks(last, run)) last.text += run.text
      else joined.push(run)
    }
    return joined
  }

  const blocks = document.blocks
    .filter((block) => !isMedia(block) || readable(block))
    .map((block): ContentBlock => ("content" in block ? { ...block, content: resolveRuns(block.content) } : { ...block }))
  return { version: document.version, blocks, annotations }
}
