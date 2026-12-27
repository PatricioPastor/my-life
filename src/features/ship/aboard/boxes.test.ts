import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createBoxReader } from "./boxes"

const VIEW = { width: 1000, height: 800 }
let stage: HTMLElement
/** jsdom lays nothing out: every element says where it is in `data-at="left,top,width,height"`. */
beforeEach(() => {
  stage = document.createElement("main")
  document.body.append(stage)
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const [left, top, width, height] = (this.dataset.at ?? "0,0,0,0").split(",").map(Number)
    return { left, top, width, height, right: left! + width!, bottom: top! + height!, x: left, y: top } as DOMRect
  })
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Number(this.dataset.tall ?? 0)
  })
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800)
})
afterEach(() => {
  stage.remove()
  vi.restoreAllMocks()
})
const read = (html: string) => {
  stage.innerHTML = html
  return createBoxReader(stage)(VIEW)
}

describe("what the ship keeps clear of", () => {
  it("is everything to press or read: controls, titles, texts, pictures and the names of the stars", () => {
    expect(
      read(`<div data-stars><button data-at="100,100,48,48"><span data-at="144,112,90,16">Historias</span></button></div>
        <h1 data-at="20,20,200,40">Título</h1><p data-at="20,80,300,60">Texto</p><img data-at="500,500,80,80">
        <div aria-hidden="true"><span data-orb-tag data-at="600,300,120,18">Agregar recuerdo</span></div>`),
    ).toHaveLength(6)
  })

  it("is not what cannot be seen: hidden, inert, off the screen, for screen readers only, or the ship's own", () => {
    expect(
      read(`<h1 class="sr-only" data-at="0,0,1,1">patriciopastor</h1><p data-at="1200,0,90,20">fuera</p>
        <div inert><p data-at="10,10,90,20">tapado</p></div><div aria-hidden="true"><p data-at="10,10,90,20">adorno</p></div>
        <div data-ship-ui><button data-at="300,300,56,56">Nave</button></div>`),
    ).toEqual([])
  })

  it("takes the whole height of a text that scrolls, under the bar, so scrolling never brings a line under the ship", () => {
    const boxes = read(`<div data-ship-back data-at="8,5,120,48"></div>
      <div style="overflow-y:auto" data-tall="4000" data-at="0,0,1000,800">
        <p data-at="180,120,640,300">Uno</p><p data-at="180,440,640,300">Dos</p><p data-at="180,2400,640,300">Tres</p>
        <aside style="position:sticky"><button data-at="20,200,120,48">Índice</button></aside>
      </div>`)
    expect(boxes).toContainEqual({ left: 180, right: 820, top: 53, bottom: 800 })
    // What holds still while the text scrolls is only where it is.
    expect(boxes).toContainEqual({ left: 20, right: 140, top: 200, bottom: 248 })
    // The whole column is one box, however long the text is.
    expect(boxes).toHaveLength(2)
  })

  it("leaves a list that fits the screen as it is", () => {
    expect(
      read(`<div style="overflow-y:auto" data-tall="700" data-at="0,100,1000,700"><button data-at="40,120,300,72">Fila</button></div>`),
    ).toEqual([{ left: 40, right: 340, top: 120, bottom: 192 }])
  })
})
