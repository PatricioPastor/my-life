import { describe, expect, it } from "vitest"
import { emptyDocument, parseDocument, type ContentDocument } from "@/features/content"
import { cleanPastedHtml } from "./paste"
import { createStudioEditor, documentOf } from "./test-editor"

/** What an empty text holds after pasting. */
function pasted(html: string) {
  const editor = createStudioEditor(emptyDocument())
  editor.view.pasteHTML(html)
  const document = documentOf(editor)
  editor.destroy()
  expect(parseDocument(document)).toEqual({ ok: true, document })
  return document.blocks
}

describe("pasting", () => {
  it("reads Google Docs: a bold wrapper that is not bold, styled spans, headings and empty lines", () => {
    const html = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1">
      <h1 dir="ltr" style="line-height:1.38"><span style="font-size:20pt;font-weight:400;color:#f00">La mesa</span></h1>
      <p dir="ltr"><span style="font-weight:400">Una </span><span style="font-weight:700">voz</span><span style="font-weight:400;font-style:italic"> lejana</span></p><br />
      <p dir="ltr"><a href="https://example.com/a" style="text-decoration:none"><span style="color:#1155cc">un enlace</span></a></p>
      <h3 dir="ltr"><span>Chico</span></h3></b><br class="Apple-interchange-newline">`
    expect(pasted(html)).toEqual([
      { type: "heading", level: 2, content: [{ text: "La mesa" }] },
      { type: "paragraph", content: [{ text: "Una " }, { text: "voz", strong: true }, { text: " lejana", em: true }] },
      { type: "paragraph", content: [{ text: "un enlace", link: "https://example.com/a" }] },
      { type: "heading", level: 3, content: [{ text: "Chico" }] },
    ])
  })

  it("reads Word: conditional comments, o:p, blank paragraphs and lists written as text", () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0cm}</style></head><body lang=ES>
      <!--StartFragment--><h2>Capítulo<o:p></o:p></h2>
      <p class=MsoNormal style='text-align:justify'><b>Hola</b>
        <i>mundo</i><o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p>
      <p class=MsoListParagraph><![if !supportLists]><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Pan</p>
      <p class=MsoListParagraph><span style='mso-list:Ignore'>2.<span>&nbsp;</span></span>Vino</p><!--EndFragment--></body></html>`
    expect(pasted(html)).toEqual([
      { type: "heading", level: 2, content: [{ text: "Capítulo" }] },
      { type: "paragraph", content: [{ text: "Hola", strong: true }, { text: " " }, { text: "mundo", em: true }] },
      { type: "paragraph", content: [{ text: "– Pan" }] },
      { type: "paragraph", content: [{ text: "2. Vino" }] },
    ])
  })

  it("reads a web page: quotes, separators, lists and line breaks, and leaves out the rest", () => {
    const html = `<div><script>alert(1)</script><style>a{}</style><img src="x" onerror="alert(1)">
      <h4>Notas</h4><blockquote><p>Una <em>cita</em></p><p>y otra</p></blockquote><hr>
      <ul><li>uno</li><li><strong>dos</strong></li></ul><ol start="3"><li>tres</li></ol>
      <p>arriba<br>abajo</p><p><a href="javascript:alert(1)" onclick="x()">malo</a> <u>y <s>más</s></u></p>
      <span style="display:none">oculto</span><table><tr><td>a</td><td>b</td></tr></table></div>`
    expect(pasted(html)).toEqual([
      { type: "heading", level: 3, content: [{ text: "Notas" }] },
      { type: "quote", content: [{ text: "Una " }, { text: "cita", em: true }] },
      { type: "quote", content: [{ text: "y otra" }] },
      { type: "separator" },
      { type: "paragraph", content: [{ text: "– uno" }] },
      { type: "paragraph", content: [{ text: "– " }, { text: "dos", strong: true }] },
      { type: "paragraph", content: [{ text: "3. tres" }] },
      { type: "paragraph", content: [{ text: "arriba" }] },
      { type: "paragraph", content: [{ text: "abajo" }] },
      { type: "paragraph", content: [{ text: "malo y más" }] },
      { type: "paragraph", content: [{ text: "a" }] },
      { type: "paragraph", content: [{ text: "b" }] },
    ])
  })

  it("puts a few copied words inside the paragraph they are pasted in", () => {
    const editor = createStudioEditor({ version: 1, blocks: [{ type: "paragraph", content: [{ text: "ab" }] }], annotations: {} })
    editor.commands.setTextSelection(2)
    editor.view.pasteHTML(`<span style="font-weight:bold">x</span>`)
    expect(documentOf(editor).blocks).toEqual([{ type: "paragraph", content: [{ text: "a" }, { text: "x", strong: true }, { text: "b" }] }])
    editor.destroy()
  })

  it("keeps plain text as paragraphs, without control characters", () => {
    const editor = createStudioEditor(emptyDocument())
    editor.view.pasteText("uno\u0000\n\ndos\u0007")
    expect(documentOf(editor).blocks).toEqual([
      { type: "paragraph", content: [{ text: "uno" }] },
      { type: "paragraph", content: [{ text: "dos" }] },
    ])
    editor.destroy()
  })

  it("gives back what the editor itself copied: phrases, captions and media", () => {
    const document: ContentDocument = {
      version: 1,
      blocks: [
        { type: "paragraph", content: [{ text: "Mira " }, { text: "esto", annotation: "a" }, { text: "." }] },
        { type: "image", assetId: "00000000-0000-4000-8000-000000000001", caption: "El patio" },
        { type: "quote", content: [{ text: "fin" }] },
      ],
      annotations: { a: { type: "audio", assetId: "00000000-0000-4000-8000-000000000001", caption: "1998" } },
    }
    const editor = createStudioEditor(document)
    editor.commands.selectAll()
    const { dom } = editor.view.serializeForClipboard(editor.state.selection.content())
    editor.destroy()
    expect(pasted(dom.innerHTML)).toEqual(document.blocks)
  })

  it("does not take another editor's markup for its own", () => {
    expect(cleanPastedHtml(`<blockquote data-pm-slice="1 1 []"><p>a</p></blockquote>`)).toBe("<blockquote>a</blockquote>")
    expect(cleanPastedHtml(`<p data-pm-slice="1 1 []">a<img src=x></p>`)).toBe("<p>a</p>")
  })
})
