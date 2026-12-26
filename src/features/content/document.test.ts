import { describe, expect, it } from "vitest"
import {
  DOCUMENT_LIMITS,
  emptyDocument,
  excerpt,
  isEmptyDocument,
  parseDocument,
  plainText,
  readingMinutes,
  referencedAssetIds,
  referencedAssets,
  referencedEntryIds,
  resolveForReader,
  type ContentDocument,
} from "./document"

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const IMAGE = id(1)
const AUDIO = id(2)
const VIDEO = id(3)
const SEEN = id(8)
const HIDDEN = id(9)

/** One of everything the format has. */
const FULL: ContentDocument = {
  version: 1,
  blocks: [
    { type: "heading", level: 2, content: [{ text: "Un comienzo" }] },
    {
      type: "paragraph",
      content: [
        { text: "Hola " },
        { text: "mundo", strong: true, em: true },
        { text: ", una " },
        { text: "frase con voz", annotation: "voz" },
        { text: " y " },
        { text: "otra historia", annotation: "otra", em: true },
        { text: " " },
        { text: "afuera", link: "https://example.com/a?b=c" },
      ],
    },
    { type: "quote", content: [{ text: "Una cita." }] },
    { type: "separator" },
    { type: "image", assetId: IMAGE, caption: "Un pie" },
    { type: "video", assetId: VIDEO },
    { type: "audio", assetId: AUDIO },
  ],
  annotations: {
    voz: { type: "audio", assetId: AUDIO, caption: "Mi voz" },
    otra: { type: "entry", entryId: SEEN },
  },
}

const paragraph = (...content: unknown[]) => ({ version: 1, blocks: [{ type: "paragraph", content }], annotations: {} })
const withBlock = (block: unknown) => ({ version: 1, blocks: [block], annotations: {} })
const fromJson = (json: string) => JSON.parse(json) as unknown

function refused(input: unknown) {
  const result = parseDocument(input)
  if (result.ok) throw new Error(`expected a refusal, got ${JSON.stringify(result.document).slice(0, 200)}`)
  return result.error
}

describe("parseDocument", () => {
  it("accepts one of everything and gives it back as it was, also after a trip through JSON", () => {
    expect(parseDocument(FULL)).toEqual({ ok: true, document: FULL })
    expect(parseDocument(fromJson(JSON.stringify(FULL)))).toEqual({ ok: true, document: FULL })
  })

  it("accepts an empty document and an empty paragraph: a draft starts like that", () => {
    expect(parseDocument(emptyDocument())).toEqual({ ok: true, document: { version: 1, blocks: [], annotations: {} } })
    expect(parseDocument(paragraph()).ok).toBe(true)
  })

  it("returns new objects, never the input", () => {
    const result = parseDocument(FULL)
    expect(result.ok && result.document).not.toBe(FULL)
    expect(result.ok && result.document.blocks[0]).not.toBe(FULL.blocks[0])
  })

  it.each([
    ["null", null, "", "invalid_type"],
    ["an array", [], "", "invalid_type"],
    ["a string", "<p>hola</p>", "", "invalid_type"],
    ["no version", { blocks: [], annotations: {} }, "version", "unsupported_version"],
    ["a later version", { version: 2, blocks: [], annotations: {} }, "version", "unsupported_version"],
    ["no blocks", { version: 1, annotations: {} }, "blocks", "invalid_type"],
    ["no annotations", { version: 1, blocks: [] }, "annotations", "invalid_type"],
    ["an unknown key", { version: 1, blocks: [], annotations: {}, html: "x" }, "html", "unknown_key"],
    ["an unknown block", withBlock({ type: "iframe", src: "x" }), "blocks[0].type", "unknown_block"],
    ["a block that is not an object", withBlock("hola"), "blocks[0]", "invalid_type"],
    ["an unknown key in a block", withBlock({ type: "separator", onclick: "x" }), "blocks[0].onclick", "unknown_key"],
    ["a heading of another level", withBlock({ type: "heading", level: 1, content: [] }), "blocks[0].level", "invalid_value"],
    ["blocks inside a block", withBlock({ type: "quote", content: [{ type: "paragraph", content: [] }] }), "blocks[0].content[0].type", "unknown_key"],
    ["an unknown mark", paragraph({ text: "a", color: "red" }), "blocks[0].content[0].color", "unknown_key"],
    ["a mark that is not true", paragraph({ text: "a", strong: false }), "blocks[0].content[0].strong", "invalid_value"],
    ["an empty run", paragraph({ text: "" }), "blocks[0].content[0].text", "invalid_value"],
    ["a run without text", paragraph({ strong: true }), "blocks[0].content[0].text", "invalid_type"],
    ["an asset that is not a uuid", withBlock({ type: "image", assetId: "../x" }), "blocks[0].assetId", "invalid_id"],
    ["a control character", paragraph({ text: "a\u0000b" }), "blocks[0].content[0].text", "invalid_text"],
    ["half a surrogate pair", paragraph({ text: "a\ud800b" }), "blocks[0].content[0].text", "invalid_text"],
  ])("refuses %s, saying where and what", (_label, input, path, code) => {
    const error = refused(input)
    expect({ path: error.path, code: error.code }).toEqual({ path, code })
    expect(error.message.length).toBeGreaterThan(10)
  })

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "java\nscript:alert(1)",
    "\u0001javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "blob:https://example.com/1",
    "file:///etc/hosts",
    "//example.com",
    "/relativa",
    "example.com",
    "https://",
    "https://exa mple.com",
    "mailto:",
    "",
    42,
  ])("refuses the link %j", (link) => {
    expect(refused(paragraph({ text: "a", link })).path).toBe("blocks[0].content[0].link")
  })

  it.each(["http://example.com", "https://example.com/ñandú?q=1#x", "HTTPS://EXAMPLE.COM", "mailto:ana@example.com"])("accepts the link %j", (link) => {
    expect(parseDocument(paragraph({ text: "a", link })).ok).toBe(true)
  })

  it("refuses prototype keys anywhere, and pollutes nothing", () => {
    for (const [json, path] of [
      [`{"version":1,"blocks":[],"annotations":{},"__proto__":{"x":1}}`, "__proto__"],
      [`{"version":1,"blocks":[{"type":"separator","__proto__":{"x":1}}],"annotations":{}}`, "blocks[0].__proto__"],
      [`{"version":1,"blocks":[],"annotations":{"__proto__":{"type":"entry","entryId":"${SEEN}"}}}`, "annotations.__proto__"],
      [`{"version":1,"blocks":[],"annotations":{"constructor":{"type":"entry","entryId":"${SEEN}"}}}`, "annotations.constructor"],
      [`{"version":1,"blocks":[],"annotations":{"toString":{"type":"entry","entryId":"${SEEN}"}}}`, "annotations.toString"],
    ]) {
      expect(refused(fromJson(json)).path, json).toBe(path)
    }
    expect(refused(paragraph({ text: "a", annotation: "constructor" })).path).toBe("blocks[0].content[0].annotation")
    // An inherited type is not a type.
    expect(refused(withBlock(Object.create({ type: "separator" }))).path).toBe("blocks[0].type")
    expect(({} as { x?: unknown }).x).toBeUndefined()
  })

  describe("annotations", () => {
    const note = { type: "audio", assetId: AUDIO }
    const doc = (content: unknown[], annotations: unknown, more: unknown[] = []) => ({
      version: 1,
      blocks: [{ type: "paragraph", content }, ...more],
      annotations,
    })

    it("refuses an annotation nothing uses, and a phrase whose annotation is missing", () => {
      expect(refused(doc([{ text: "a" }], { a: note }))).toMatchObject({ path: "annotations.a", code: "orphan_annotation" })
      expect(refused(doc([{ text: "a", annotation: "a" }], {}))).toMatchObject({ path: "blocks[0].content[0].annotation", code: "unknown_annotation" })
    })

    it("lets one phrase span runs with different marks", () => {
      expect(parseDocument(doc([{ text: "a", annotation: "a" }, { text: "b", annotation: "a", strong: true }], { a: note })).ok).toBe(true)
    })

    it("refuses one annotation inside another, or on two phrases", () => {
      const run = (text: string, annotation?: string) => ({ text, ...(annotation && { annotation }) })
      const nested = doc([run("x", "a"), run("y", "b"), run("z", "a")], { a: note, b: note })
      expect(refused(nested)).toMatchObject({ path: "blocks[0].content[2].annotation", code: "nested_annotation" })
      expect(refused(doc([run("x", "a"), run("y"), run("z", "a")], { a: note })).code).toBe("nested_annotation")
      const twoBlocks = doc([run("x", "a")], { a: note }, [{ type: "quote", content: [run("y", "a")] }])
      expect(refused(twoBlocks)).toMatchObject({ path: "blocks[1].content[0].annotation", code: "nested_annotation" })
      expect(refused(doc([{ text: "x", annotation: ["a", "b"] }], { a: note, b: note })).path).toBe("blocks[0].content[0].annotation")
      expect(refused(doc([run("x", "a")], { a: { ...note, annotation: "b" } })).path).toBe("annotations.a.annotation")
    })

    it("refuses a link inside an annotated phrase: one phrase does one thing", () => {
      const both = doc([{ text: "a", link: "https://example.com", annotation: "a" }], { a: note })
      expect(refused(both)).toMatchObject({ path: "blocks[0].content[0].annotation", code: "nested_annotation" })
    })

    it.each([
      ["an unknown kind", { type: "html", assetId: AUDIO }, "annotations.a.type"],
      ["a link to an entry with an asset", { type: "entry", entryId: SEEN, assetId: AUDIO }, "annotations.a.assetId"],
      ["an entry that is not a uuid", { type: "entry", entryId: "x" }, "annotations.a.entryId"],
      ["no asset", { type: "image" }, "annotations.a.assetId"],
    ])("refuses %s", (_label, annotation, path) => {
      expect(refused(doc([{ text: "x", annotation: "a" }], { a: annotation })).path).toBe(path)
    })
  })

  describe("limits", () => {
    const L = DOCUMENT_LIMITS
    const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
    const separators = (n: number) => ({ version: 1, blocks: many(n, () => ({ type: "separator" })), annotations: {} })
    const text = (total: number) => ({
      version: 1,
      blocks: many(Math.ceil(total / L.blockChars), (i) => ({
        type: "paragraph",
        content: [{ text: "a".repeat(Math.min(L.blockChars, total - i * L.blockChars)) }],
      })),
      annotations: {},
    })
    const captioned = (length: number) => withBlock({ type: "image", assetId: IMAGE, caption: "a".repeat(length) })
    const linked = (length: number) => paragraph({ text: "a", link: "https://example.com/".padEnd(length, "a") })
    const annotated = (n: number) => ({
      version: 1,
      blocks: [{ type: "paragraph", content: many(n, (i) => ({ text: "a", annotation: `n${i}` })) }],
      annotations: Object.fromEntries(many(n, (i) => [`n${i}`, { type: "entry", entryId: SEEN }])),
    })

    it.each([
      ["blocks", separators, L.blocks, "blocks"],
      ["runs in a block", (n: number) => paragraph(...many(n, () => ({ text: "a" }))), L.runsPerBlock, "blocks[0].content"],
      ["characters in a block", (n: number) => paragraph({ text: "a".repeat(n) }), L.blockChars, "blocks[0].content"],
      ["characters in all", text, L.textChars, ""],
      ["a caption", captioned, L.captionChars, "blocks[0].caption"],
      ["a link", linked, L.linkChars, "blocks[0].content[0].link"],
      ["annotations", annotated, L.annotations, "annotations"],
    ])("caps %s: the limit passes and one more does not", (_label, make, limit, path) => {
      expect(parseDocument(make(limit)).ok).toBe(true)
      expect(refused(make(limit + 1))).toMatchObject({ path, code: "too_large" })
    })

    it("caps the bytes of the whole document, which is what the request and the database hold", () => {
      // Within every other limit: multibyte text weighs three times its length.
      const heavy = text(L.textChars)
      for (const block of heavy.blocks) block.content[0].text = "€".repeat(block.content[0].text.length)
      expect(refused(heavy)).toMatchObject({ path: "", code: "too_large" })
    })

    it("refuses something nested thousands of levels deep without following it", () => {
      let deep: unknown = "x"
      for (let i = 0; i < 100_000; i++) deep = { type: "quote", content: [deep] }
      expect(refused(withBlock(deep)).code).toBe("unknown_key")
      expect(refused(deep).code).toBe("unknown_key")
    })
  })
})

describe("what a document refers to", () => {
  it("lists the assets of its blocks and its phrases, once each, with the kind each place expects", () => {
    expect(referencedAssetIds(FULL)).toEqual([IMAGE, VIDEO, AUDIO])
    expect(referencedAssets(FULL)).toEqual([
      { id: IMAGE, kind: "image" },
      { id: VIDEO, kind: "video" },
      { id: AUDIO, kind: "audio" },
    ])
  })

  it("lists the entries its phrases link to", () => {
    expect(referencedEntryIds(FULL)).toEqual([SEEN])
    expect(referencedEntryIds(emptyDocument())).toEqual([])
  })
})

describe("its text", () => {
  it("is the text of every block that has some, one per line", () => {
    expect(plainText(FULL)).toBe("Un comienzo\nHola mundo, una frase con voz y otra historia afuera\nUna cita.")
  })

  it("gives an excerpt without headings, cut at a word", () => {
    expect(excerpt(FULL)).toBe("Hola mundo, una frase con voz y otra historia afuera Una cita.")
    expect(excerpt(FULL, 20)).toBe("Hola mundo, una…")
    expect(excerpt(emptyDocument())).toBe("")
    const oneWord = parseDocument(paragraph({ text: "a".repeat(50) }))
    expect(oneWord.ok && excerpt(oneWord.document, 10)).toBe(`${"a".repeat(9)}…`)
  })

  it("counts reading minutes at 200 words, one at least", () => {
    const words = (n: number) => {
      const parsed = parseDocument(paragraph({ text: "palabra ".repeat(n) }))
      if (!parsed.ok) throw new Error(parsed.error.message)
      return readingMinutes(parsed.document)
    }
    expect(readingMinutes(emptyDocument())).toBe(1)
    expect([words(200), words(201), words(1000)]).toEqual([1, 2, 5])
  })

  it("is empty with nothing but blank text and separators", () => {
    expect(isEmptyDocument(emptyDocument())).toBe(true)
    for (const [input, empty] of [
      [paragraph({ text: "  " }), true],
      [withBlock({ type: "separator" }), true],
      [paragraph({ text: "a" }), false],
      [withBlock({ type: "image", assetId: IMAGE }), false],
    ] as const) {
      const parsed = parseDocument(input)
      expect(parsed.ok && isEmptyDocument(parsed.document)).toBe(empty)
    }
  })
})

describe("resolveForReader", () => {
  const assets = [
    { id: IMAGE, kind: "image" as const },
    { id: AUDIO, kind: "audio" as const },
    { id: VIDEO, kind: "video" as const },
  ]
  const linking = (entryId: string): ContentDocument => ({
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          { text: "Antes " },
          { text: "la frase", annotation: "x7" },
          { text: " y después " },
          { text: "otra", annotation: "k2" },
          { text: "." },
        ],
      },
    ],
    annotations: { x7: { type: "entry", entryId }, k2: { type: "entry", entryId: SEEN } },
  })

  it("keeps everything the reader can see", () => {
    const resolved = resolveForReader(FULL, [SEEN], assets)
    expect(plainText(resolved)).toBe(plainText(FULL))
    expect(resolved.blocks).toHaveLength(FULL.blocks.length)
    expect(Object.values(resolved.annotations)).toEqual([FULL.annotations.voz, FULL.annotations.otra])
    expect(parseDocument(resolved)).toEqual({ ok: true, document: resolved })
  })

  it("turns a link to an entry the reader cannot see into plain text, with no trace that it was there", () => {
    const resolved = resolveForReader(linking(HIDDEN), [SEEN], [])
    expect(JSON.stringify(resolved)).not.toContain(HIDDEN)
    // The very same document as if the phrase had never been marked: no split runs, no gap in the ids.
    const never = linking(HIDDEN)
    never.blocks = [{ type: "paragraph", content: [{ text: "Antes la frase y después " }, { text: "otra", annotation: "k2" }, { text: "." }] }]
    never.annotations = { k2: never.annotations.k2 }
    expect(resolved).toEqual(resolveForReader(never, [SEEN], []))
    expect(Object.keys(resolved.annotations)).toEqual(["n1"])
  })

  it("keeps the marks of a phrase that loses its link, and joins only runs that look the same", () => {
    const doc = linking(HIDDEN)
    doc.blocks = [{ type: "paragraph", content: [{ text: "a" }, { text: "b", em: true, annotation: "x7" }, { text: "c", em: true }] }]
    doc.annotations = { x7: doc.annotations.x7 }
    expect(resolveForReader(doc, [], [])).toEqual({
      version: 1,
      blocks: [{ type: "paragraph", content: [{ text: "a" }, { text: "bc", em: true }] }],
      annotations: {},
    })
  })

  it("drops a media block and unmarks a phrase whose asset is missing or of another kind", () => {
    const resolved = resolveForReader(FULL, [SEEN], [{ id: IMAGE, kind: "image" }, { id: AUDIO, kind: "video" }])
    expect(resolved.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "quote", "separator", "image"])
    expect(Object.values(resolved.annotations)).toEqual([FULL.annotations.otra])
    expect(JSON.stringify(resolved)).not.toContain(AUDIO)
  })

  it("does not change the document it was given", () => {
    const before = JSON.stringify(FULL)
    resolveForReader(FULL, [], [])
    expect(JSON.stringify(FULL)).toBe(before)
  })
})
