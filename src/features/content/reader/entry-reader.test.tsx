import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContentDocument } from "../document"
import type { DeliveredAsset } from "../media/delivered"
import { deliverAssets } from "../media/delivery/deliver-assets"
import { EntryReader, type EntryReaderProps } from "./entry-reader"

const file = (id: string, kind: DeliveredAsset["kind"], caption: string) =>
  ({ id, kind, width: kind === "audio" ? null : 1600, height: kind === "audio" ? null : 900, durationMs: kind === "image" ? null : 72_000, alt: kind === "audio" ? "" : `Alt ${id}`, caption })
const ASSETS = deliverAssets({
  assets: [file("voz", "audio", "Mi abuela, 2009"), file("voz2", "audio", "Otra voz"), file("patio", "image", "El patio, 1998"), file("cine", "video", "Super 8")],
})
const BODY: ContentDocument = {
  version: 1,
  blocks: [
    { type: "paragraph", content: [{ text: "Al final " }, { text: "la voz ", annotation: "a" }, { text: "de mi abuela", em: true, annotation: "a" }, { text: "." }] },
    { type: "heading", level: 2, content: [{ text: "La mesa" }] },
    { type: "paragraph", content: [{ text: "Una es " }, { text: "la foto", annotation: "b" }, { text: " y " }, { text: "la otra", annotation: "c" }, { text: "." }] },
    { type: "paragraph", content: [{ text: "la película", annotation: "d" }, { text: " y " }, { text: "otra voz", annotation: "e" }] },
    { type: "quote", content: [{ text: "Una cita", strong: true }] },
    { type: "separator" },
    { type: "paragraph", content: [{ text: "un sitio", link: "https://ejemplo.test/a" }, { text: "un correo", link: "mailto:a@b.test" }] },
    { type: "image", assetId: "patio", caption: "Otra leyenda" },
    { type: "video", assetId: "cine" },
    { type: "audio", assetId: "voz" },
  ],
  annotations: {
    a: { type: "audio", assetId: "voz" },
    b: { type: "image", assetId: "patio" },
    c: { type: "entry", entryId: "e1" },
    d: { type: "video", assetId: "cine" },
    e: { type: "audio", assetId: "voz2" },
  },
}
const LINKS = { e1: { id: "e1", facet: "stories" as const, slug: "por-que", title: "Por qué creé esto" } }

const show = (props: Partial<EntryReaderProps> = {}) =>
  render(<EntryReader title="El ruido" dateLabel="Diciembre 2026" body={BODY} assets={ASSETS} links={LINKS} {...props} />)
/** jsdom lays nothing out: the width of everything is what the test says. */
const width = (px: number) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px)

let playing: Set<HTMLMediaElement>
beforeEach(() => {
  playing = new Set()
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) {
    playing.add(this)
    fireEvent.play(this)
    fireEvent.playing(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if (playing.delete(this)) fireEvent.pause(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const phrase = (name: RegExp) => screen.getByRole("button", { name })
const card = (id: string) => document.querySelector<HTMLElement>(`[data-card="${id}"]`)
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-card]")].map((el) => el.dataset.card)

describe("EntryReader text", () => {
  it("is one page: the date, the title, then every block in order as text", () => {
    show({ footer: <p>Final</p> })
    const article = screen.getByRole("article", { name: "El ruido" })
    expect(within(article).getByText("Diciembre 2026")).toBeTruthy()
    expect(within(article).getByRole("heading", { level: 1, name: "El ruido" })).toBeTruthy()
    expect(within(article).getByRole("heading", { level: 2, name: "La mesa" })).toBeTruthy()
    expect(screen.getByText("Una cita").closest("blockquote")).not.toBeNull()
    expect(screen.getByText("Una cita").tagName).toBe("STRONG")
    expect(screen.getByText("de mi abuela").tagName).toBe("EM")
    expect(screen.getByRole("separator")).toBeTruthy()
    expect(article.textContent!.endsWith("Final")).toBe(true)
    expect(screen.queryByRole("button", { name: /Página/ })).toBeNull()
  })

  it("never reads text as HTML", () => {
    const body: ContentDocument = { version: 1, blocks: [{ type: "paragraph", content: [{ text: "<img src=x onerror=alert(1)>" }] }], annotations: {} }
    const { container } = show({ body, title: "<b>x</b>" })
    expect(container.querySelector("img, b")).toBeNull()
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy()
  })

  it("opens a web link apart, telling it nothing, and leaves a mail address to the mail program", () => {
    show()
    const web = screen.getByRole("link", { name: /un sitio/ })
    expect([web.getAttribute("href"), web.getAttribute("target"), web.getAttribute("rel")]).toEqual(["https://ejemplo.test/a", "_blank", "noopener noreferrer"])
    expect(screen.getByRole("link", { name: "un correo" }).getAttribute("target")).toBeNull()
  })

  it("reads a phrase whose file or entry is not there as plain text", () => {
    show({ assets: [], links: {} })
    expect(screen.queryByRole("button")).toBeNull()
    expect(document.querySelector("[data-phrase]")).toBeNull()
    expect(screen.getByText(/Una es/).textContent).toBe("Una es la foto y la otra.")
  })
})

describe("EntryReader phrases on a narrow screen", () => {
  beforeEach(() => void width(390))

  it("are buttons that say what they carry and that nothing is open yet", () => {
    show()
    const names = [/^la voz de mi abuela.*audio: Mi abuela, 2009/, /^la foto.*imagen: El patio, 1998/, /^la otra.*lleva a Historias: Por qué creé esto/, /^la película.*video: Super 8/]
    for (const name of names) {
      expect(phrase(name).getAttribute("aria-expanded")).toBe("false")
      expect(phrase(name).tabIndex).toBe(0)
      // More than color: an underline, and a mark that is not read out.
      expect(phrase(name).querySelector("[aria-hidden='true']")?.textContent).toMatch(/\S/)
      expect(phrase(name).className).toContain("underline")
    }
    expect(cards()).toEqual([])
  })

  it("open under their own paragraph, one at a time, and close when pressed again", () => {
    show()
    fireEvent.click(phrase(/^la voz/))
    expect(phrase(/^la voz/).getAttribute("aria-expanded")).toBe("true")
    expect(phrase(/^la voz/).getAttribute("aria-controls")).toBe(card("a")!.id)
    expect(card("a")!.previousElementSibling?.textContent).toContain("Al final")
    fireEvent.click(phrase(/^la foto/))
    expect(cards()).toEqual(["b"])
    expect(phrase(/^la voz/).getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(phrase(/^la foto/))
    expect(cards()).toEqual([])
  })

  it("work with Space, as buttons do, without scrolling the page", () => {
    show()
    const event = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })
    act(() => void phrase(/^la foto/).dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(cards()).toEqual(["b"])
  })

  it("never play by themselves: opening an audio shows its player, still and with nothing fetched", () => {
    show()
    fireEvent.click(phrase(/^la voz/))
    expect(playing.size).toBe(0)
    expect(card("a")!.querySelector("audio")!.getAttribute("preload")).toBe("none")
    expect(within(card("a")!).getByRole("button", { name: /^Reproducir/ })).toBeTruthy()
  })

  it("show where an entry leads before going", () => {
    const onOpenEntry = vi.fn()
    show({ onOpenEntry })
    fireEvent.click(phrase(/^la otra/))
    expect(onOpenEntry).not.toHaveBeenCalled()
    const go = within(card("c")!).getByRole("link", { name: /Por qué creé esto/ })
    expect(go.getAttribute("href")).toBe("/leer/historias/por-que")
    fireEvent.click(go)
    expect(onOpenEntry.mock.calls).toEqual([["e1"]])
  })
})

describe("EntryReader phrases on a wide screen", () => {
  /** Where each phrase's first line is, and how tall each card is. */
  const layOut = (tops: Record<string, number>, height: number) => {
    width(1200)
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
      const top = tops[this.dataset.phrase ?? ""] ?? 0
      return [new DOMRect(0, top, 100, 20)] as unknown as DOMRectList
    })
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height)
  }

  it("keep all they carry in the margin, level with each phrase, pushed down where two would overlap", () => {
    // A line's box ends 20 px under its top, and the underline is 5 px above that.
    layOut({ a: 0, b: 100, c: 110, d: 600, e: 610 }, 80)
    show()
    expect(cards()).toEqual(["a", "b", "c", "d", "e"])
    expect(cards().map((id) => Number.parseFloat(card(id!)!.style.top))).toEqual([15, 123, 231, 615, 723])
    expect(phrase(/^la voz/).hasAttribute("aria-expanded")).toBe(false)
    // One hairline each, from the phrase's line to its card.
    expect(document.querySelectorAll("[data-hairline]")).toHaveLength(5)
  })

  it("light up together, whichever of the two is under the pointer or has the focus", () => {
    layOut({}, 10)
    show()
    const lit = (id: string) => [
      document.querySelector(`[data-phrase="${id}"]`)!.hasAttribute("data-active"),
      card(id)!.hasAttribute("data-active"),
      document.querySelector(`[data-hairline="${id}"]`)!.hasAttribute("data-active"),
    ]
    expect(lit("a")).toEqual([false, false, false])
    fireEvent.mouseEnter(phrase(/^la voz/))
    expect(lit("a")).toEqual([true, true, true])
    fireEvent.mouseLeave(phrase(/^la voz/))
    expect(lit("a")).toEqual([false, false, false])
    fireEvent.mouseEnter(card("b")!)
    expect([lit("a"), lit("b")]).toEqual([[false, false, false], [true, true, true]])
    fireEvent.focus(phrase(/^la película/))
    expect([lit("b"), lit("d")]).toEqual([[false, false, false], [true, true, true]])
    fireEvent.focus(within(card("a")!).getByRole("button", { name: /^Reproducir/ }))
    expect(lit("a")).toEqual([true, true, true])
  })

  it("play an audio in the margin, without moving the focus, and pause it when pressed again", async () => {
    layOut({}, 10)
    show()
    phrase(/^la voz/).focus()
    await act(async () => void fireEvent.click(phrase(/^la voz/)))
    expect([...playing]).toEqual([card("a")!.querySelector("audio")])
    expect(document.activeElement).toBe(phrase(/^la voz/))
    await act(async () => void fireEvent.click(phrase(/^la voz/)))
    expect(playing.size).toBe(0)
  })

  it("follow a link to another entry at once, and leave a new tab to the browser", () => {
    layOut({}, 10)
    const onOpenEntry = vi.fn()
    show({ onOpenEntry })
    const link = document.querySelector<HTMLAnchorElement>('[data-phrase="c"]')!
    expect([link.getAttribute("role"), link.getAttribute("href")]).toEqual([null, "/leer/historias/por-que"])
    link.addEventListener("click", (e) => e.ctrlKey && e.preventDefault())
    fireEvent.click(link, { ctrlKey: true })
    expect(onOpenEntry).not.toHaveBeenCalled()
    fireEvent.click(link)
    expect(onOpenEntry.mock.calls).toEqual([["e1"]])
  })
})

describe("EntryReader media", () => {
  beforeEach(() => void width(390))

  it("plays one thing at a time, videos included", async () => {
    show()
    fireEvent.click(phrase(/^otra voz/))
    const [first] = within(card("e")!).getAllByRole("button", { name: /^Reproducir/ })
    await act(async () => void fireEvent.click(first!))
    const block = [...document.querySelectorAll("audio")].find((el) => !card("e")!.contains(el))!
    expect([...playing]).toEqual([card("e")!.querySelector("audio")])
    const player = block.closest("figure")!
    await act(async () => void fireEvent.click(within(player).getByRole("button", { name: /^Reproducir/ })))
    expect([...playing]).toEqual([block])
    const video = document.querySelector("video")!
    await act(async () => void video.play())
    expect([...playing]).toEqual([video])
    expect(within(player).getByRole("button", { name: /^Reproducir/ })).toBeTruthy()
  })

  it("stops an audio when the reader goes away", async () => {
    const { unmount } = show()
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Reproducir/ })))
    expect(playing.size).toBe(1)
    unmount()
    expect(playing.size).toBe(0)
  })

  it("shows how far an audio is, and goes where it is told", async () => {
    show()
    const audio = document.querySelector("audio")!
    const slider = screen.getByRole("slider") as HTMLInputElement
    expect([slider.max, slider.getAttribute("aria-valuetext")]).toEqual(["72", "0:00 de 1:12"])
    audio.currentTime = 14
    fireEvent.timeUpdate(audio)
    expect(slider.getAttribute("aria-valuetext")).toBe("0:14 de 1:12")
    fireEvent.change(slider, { target: { value: "30" } })
    expect(audio.currentTime).toBe(30)
  })

  it("says so when an audio cannot be played, and tries again", async () => {
    show()
    const audio = document.querySelector("audio")!
    fireEvent.error(audio)
    expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar el audio")
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Reintentar" })))
    expect(audio.load).toHaveBeenCalled()
    expect([...playing]).toEqual([audio])
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("keeps the room of every picture and video before it arrives, and offers the sizes there are", () => {
    show()
    const img = screen.getByRole("img", { name: "Alt patio" }) as HTMLImageElement
    expect([img.getAttribute("width"), img.getAttribute("height"), img.getAttribute("loading")]).toEqual(["1600", "900", "lazy"])
    expect(img.getAttribute("srcset")).toContain("/api/content/assets/patio?w=640 640w")
    expect(img.getAttribute("sizes")).toBeTruthy()
    expect(screen.getByText("Otra leyenda")).toBeTruthy()
    const video = document.querySelector("video")!
    expect([video.controls, video.getAttribute("preload"), video.getAttribute("poster"), video.autoplay]).toEqual([true, "none", "/api/content/assets/cine?poster=1", false])
    expect(video.style.aspectRatio).toBe("1600 / 900")
  })

  it("opens a picture larger on request, closes with Escape and gives the focus back", async () => {
    show()
    const open = screen.getByRole("button", { name: /^Ampliar/ })
    open.focus()
    fireEvent.click(open)
    const dialog = screen.getByRole("dialog", { name: "Otra leyenda" })
    expect(within(dialog).getByRole("img", { name: "Alt patio" }).getAttribute("sizes")).toBe("100vw")
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    await vi.waitFor(() => expect(document.activeElement).toBe(open))
  })
})
