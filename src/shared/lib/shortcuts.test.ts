import { afterEach, describe, expect, it } from "vitest"
import { arrowsTaken, shortcutsBlocked } from "./shortcuts"

afterEach(() => {
  document.body.innerHTML = ""
})
const focus = (html: string) => {
  document.body.innerHTML = html
  document.getElementById("f")?.focus()
}

describe("shortcutsBlocked", () => {
  it("is open on a plain page and on a focused button", () => {
    focus(`<button id="f">ok</button>`)
    expect(shortcutsBlocked(document)).toBe(false)
  })

  it.each([`<input id="f" />`, `<div id="f" contenteditable="true" tabindex="0"></div>`, `<div role="dialog">x</div>`, `<div data-blocks-shortcuts>x</div>`])(
    "blocks with %s",
    (html) => {
      focus(html)
      expect(shortcutsBlocked(document)).toBe(true)
    },
  )
})

describe("arrowsTaken", () => {
  it("leaves the arrows to a focused control that moves with them, and to nothing else", () => {
    for (const html of [`<div id="f" role="slider" tabindex="0"></div>`, `<div role="listbox"><div id="f" role="option" tabindex="0"></div></div>`, `<div id="f" role="tab" tabindex="0"></div>`]) {
      focus(html)
      expect(arrowsTaken(document), html).toBe(true)
    }
    for (const html of [`<button id="f">ok</button>`, `<a id="f" href="#x">ok</a>`, `<p>nada</p>`]) {
      focus(html)
      expect(arrowsTaken(document), html).toBe(false)
    }
  })
})
