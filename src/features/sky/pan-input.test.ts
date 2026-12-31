import { fireEvent } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSkyPan, type SkyPan } from "./pan-controller"
import { attachPan } from "./pan-input"

let stage: HTMLElement
let sky: HTMLElement
let pan: SkyPan
let detach: () => void
const explored = vi.fn()
let caught = false
const starClick = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] })
  document.body.innerHTML = `<main><div id="sky"><button id="star">Ahora</button><p id="gas">gas</p></div><button id="hud">Ver intro</button></main>`
  stage = document.querySelector("main")!
  sky = document.getElementById("sky")!
  document.getElementById("star")!.addEventListener("click", starClick)
  pan = createSkyPan()
  pan.resize({ width: 1440, height: 900 })
  pan.setEnabled(true)
  caught = false
  detach = attachPan({ stage, sky, pan, onExplore: explored, caught: () => caught })
})
afterEach(() => {
  detach()
  document.body.innerHTML = ""
  explored.mockReset()
  starClick.mockReset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const el = (id: string) => document.getElementById(id)!
type Over = { isPrimary?: boolean; pointerType?: string; pointerId?: number; button?: number; buttons?: number }
const at = (x: number, y: number, over: Over = {}) => ({ clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, ...over })
const down = (t: Element, x: number, y: number, over?: Over) => fireEvent.pointerDown(t, at(x, y, over))
const move = (t: Element, x: number, y: number, over?: Over) => {
  vi.advanceTimersByTime(16)
  fireEvent.pointerMove(t, at(x, y, over))
}
const up = (t: Element, x: number, y: number, over?: Over) => fireEvent.pointerUp(t, at(x, y, { buttons: 0, ...over }))
/** A drag that rests before letting go, so nothing coasts. */
function drag(t: Element, dx: number, dy: number, over?: Over) {
  down(t, 500, 400, over)
  move(t, 500 + Math.sign(dx) * 12, 400 + Math.sign(dy) * 12, over)
  move(t, 500 + Math.sign(dx) * 12 + dx, 400 + Math.sign(dy) * 12 + dy, over)
  vi.advanceTimersByTime(200)
  up(t, 500 + dx, 400 + dy, over)
}
const settle = () => vi.advanceTimersByTime(1500)

describe("dragging", () => {
  it.each(["mouse", "touch", "pen"])("moves the sky with a %s, on both axes", (pointerType) => {
    drag(el("gas"), 80, -40, { pointerType })
    settle()
    expect(pan.offset()).toEqual({ x: 80, y: -40 })
    expect(explored).toHaveBeenCalledTimes(1)
  })

  it("does nothing until the press has clearly become a drag, and then does not jump", () => {
    down(el("gas"), 500, 400)
    move(el("gas"), 504, 402)
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    move(el("gas"), 508, 402)
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    move(el("gas"), 511, 402)
    expect(pan.offset()).toEqual({ x: 3, y: 0 })
  })

  it("lets a click on a star through, and swallows the one that ends a drag that began on it", () => {
    down(el("star"), 500, 400)
    up(el("star"), 502, 400)
    fireEvent.click(el("star"))
    expect(starClick).toHaveBeenCalledTimes(1)
    drag(el("star"), 90, 0)
    expect(pan.offset().x).toBe(90)
    fireEvent.click(el("star"))
    expect(starClick).toHaveBeenCalledTimes(1)
    settle()
    fireEvent.click(el("star"))
    expect(starClick).toHaveBeenCalledTimes(2)
  })

  it("does not leave the star it began on focused, as if it were chosen", () => {
    el("star").focus()
    down(el("star"), 500, 400)
    move(el("star"), 530, 400)
    expect(document.activeElement).not.toBe(el("star"))
  })

  it("coasts after a flick, and not after a drag that rested before letting go", () => {
    down(el("gas"), 500, 400)
    for (let i = 1; i <= 6; i++) move(el("gas"), 500 + i * 14, 400)
    const left = pan.offset().x
    up(el("gas"), 584, 400)
    settle()
    expect(pan.offset().x).toBeGreaterThan(left + 15)
  })

  it("starts only on the sky and with the main button", () => {
    drag(el("hud"), 80, 0)
    drag(el("gas"), 80, 0, { button: 2 })
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it("starts on the ship that rests over it too, whose click is then not one", () => {
    const click = vi.fn()
    el("hud").addEventListener("click", click)
    el("hud").dataset.dragsSky = ""
    drag(el("hud"), 80, 0, { pointerType: "touch" })
    fireEvent.click(el("hud"))
    expect(pan.offset().x).toBe(80)
    expect(click).not.toHaveBeenCalled()
    settle()
    down(el("hud"), 500, 400)
    up(el("hud"), 500, 400)
    fireEvent.click(el("hud"))
    expect(click).toHaveBeenCalledTimes(1)
  })

  it("starts over the name of a star as on the sky, with a finger too, and the tap there still opens it", () => {
    el("star").innerHTML = `<span id="name">Ahora</span>`
    drag(el("name"), -70, 30, { pointerType: "touch" })
    fireEvent.click(el("name"))
    settle()
    expect(pan.offset()).toEqual({ x: -70, y: 30 })
    expect(starClick).not.toHaveBeenCalled()
    down(el("name"), 500, 400, { pointerType: "touch" })
    up(el("name"), 504, 403, { pointerType: "touch" })
    fireEvent.click(el("name"))
    expect(starClick).toHaveBeenCalledTimes(1)
  })

  const flick = (pointerType: string, end: (x: number) => void = (x) => up(el("gas"), x, 400, { pointerType })) => {
    down(el("gas"), 200, 400, { pointerType })
    for (let i = 1; i <= 6; i++) move(el("gas"), 200 + i * 14, 400, { pointerType })
    const left = pan.offset().x
    end(284)
    settle()
    vi.advanceTimersByTime(3000)
    return pan.offset().x - left
  }

  it("glides farther from a finger's flick: a phone has no other way to go far", () => {
    const [mouse, finger] = [flick("mouse"), flick("touch")]
    expect(finger).toBeGreaterThan(mouse * 1.4)
    expect(finger).toBeLessThan(mouse * 2.2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("a finger the browser takes for a gesture of its own leaves the sky where it was, and free", () => {
    expect(flick("touch", (x) => fireEvent.pointerCancel(el("gas"), at(x, 400, { pointerType: "touch" })))).toBe(0)
    expect(stage.dataset.panning).toBeUndefined()
    drag(el("gas"), 40, 0, { pointerType: "touch", pointerId: 9 })
    settle()
    expect(pan.offset().x).toBe(70 + 40)
  })

  it.each<[string, () => void]>([
    ["the window goes", () => window.dispatchEvent(new Event("blur"))],
    ["the tab is hidden", () => {
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
      document.dispatchEvent(new Event("visibilitychange"))
      hidden.mockRestore()
    }],
    ["nothing is told", () => {}],
  ])("a finger that never came up, because %s, does not hold the next one", (_what, lose) => {
    down(el("gas"), 500, 400, { pointerType: "touch" })
    move(el("gas"), 530, 400, { pointerType: "touch" })
    move(el("gas"), 560, 400, { pointerType: "touch" })
    lose()
    const { x } = pan.offset()
    const next = { pointerType: "touch", pointerId: 2, isPrimary: true }
    down(el("gas"), 300, 300, next)
    move(el("gas"), 320, 300, next)
    move(el("gas"), 370, 300, next)
    expect(pan.offset().x).toBe(x + 50)
  })

  it("leaves two fingers to the browser's own zoom", () => {
    down(el("gas"), 500, 400, { pointerType: "touch" })
    move(el("gas"), 530, 400, { pointerType: "touch" })
    down(el("gas"), 700, 400, { pointerType: "touch", pointerId: 2 })
    const at2 = pan.offset()
    move(el("gas"), 600, 400, { pointerType: "touch" })
    move(el("gas"), 800, 400, { pointerType: "touch", pointerId: 2 })
    expect(pan.offset()).toEqual(at2)
  })

  it("ends when the button was let go outside the window", () => {
    down(el("gas"), 500, 400)
    move(el("gas"), 530, 400)
    move(el("gas"), 560, 400)
    const at2 = pan.offset()
    move(el("gas"), 700, 400, { buttons: 0 })
    settle()
    move(el("gas"), 900, 400, { buttons: 0 })
    expect(pan.offset()).toEqual(at2)
    expect(stage.dataset.panning).toBeUndefined()
  })

  it("marks the stage while a hand drags it and while it glides, for the reticle", () => {
    down(el("gas"), 500, 400)
    expect(stage.dataset.panning).toBeUndefined()
    move(el("gas"), 530, 400)
    expect(stage.dataset.panning).toBe("drag")
    for (let i = 1; i <= 6; i++) move(el("gas"), 530 + i * 14, 400)
    up(el("gas"), 614, 400)
    // Through the click that ends it.
    expect(stage.dataset.panning).toBe("drag")
    vi.advanceTimersByTime(40)
    expect(stage.dataset.panning).toBe("glide")
    settle()
    expect(stage.dataset.panning).toBeUndefined()
  })

  it("writes that mark when it changes, not on every frame", async () => {
    let writes = 0
    const watcher = new MutationObserver((records) => (writes += records.length))
    watcher.observe(stage, { attributes: true })
    drag(el("gas"), 80, 0)
    settle()
    el("gas").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 50 }))
    settle()
    await Promise.resolve()
    watcher.disconnect()
    // On and off for the drag, on and off for the glide.
    expect(writes).toBe(4)
  })
})

describe("the wheel and the trackpad", () => {
  const wheel = (over: WheelEventInit, target: Element = el("gas")) => {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...over })
    target.dispatchEvent(event)
    return event
  }

  it("moves the view the way they scroll, on both axes at once", () => {
    const event = wheel({ deltaX: 40, deltaY: 30 })
    expect(event.defaultPrevented).toBe(true)
    settle()
    expect(pan.offset()).toEqual({ x: -40, y: -30 })
    expect(explored).toHaveBeenCalledTimes(1)
  })

  it("reads lines and pages, and Shift turns a plain wheel sideways", () => {
    wheel({ deltaY: 3, deltaMode: 1 })
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: -48 })
    wheel({ deltaY: 60, shiftKey: true })
    settle()
    expect(pan.offset()).toEqual({ x: -60, y: -48 })
  })

  it("never zooms, and leaves the browser's own zoom alone", () => {
    expect(wheel({ deltaY: 30, ctrlKey: true }).defaultPrevented).toBe(false)
    vi.stubGlobal("visualViewport", { scale: 2 })
    expect(wheel({ deltaY: 30 }).defaultPrevented).toBe(false)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it.each(["dialog", "alertdialog"])("is the %s's own while one is open, even when it bubbles through the stage", (role) => {
    const dialog = document.createElement("div")
    dialog.setAttribute("role", role)
    stage.append(dialog)
    for (const target of [dialog, el("gas")]) expect(wheel({ deltaY: 60 }, target).defaultPrevented).toBe(false)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    expect(explored).not.toHaveBeenCalled()
    dialog.remove()
    expect(wheel({ deltaY: 60 }).defaultPrevented).toBe(true)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: -60 })
  })

  it("leaves the page alone while the pan is off", () => {
    pan.setEnabled(false)
    expect(wheel({ deltaY: 30 }).defaultPrevented).toBe(false)
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })
})

describe("the keyboard", () => {
  const key = (k: string, over: KeyboardEventInit = {}, target: Element | Window = window) => {
    const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...over })
    target.dispatchEvent(event)
    return event
  }

  it("moves the view with the arrows, also with a star focused", () => {
    expect(key("ArrowRight").defaultPrevented).toBe(true)
    settle()
    expect(pan.offset().x).toBeLessThan(-40)
    key("ArrowLeft")
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    el("star").focus()
    key("ArrowUp", {}, el("star"))
    settle()
    expect(pan.offset().y).toBeGreaterThan(40)
    key("ArrowDown")
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it("goes home with Home, which is the page's key when there is nowhere to go back from", () => {
    expect(key("Home").defaultPrevented).toBe(false)
    key("ArrowRight")
    settle()
    expect(key("Home").defaultPrevented).toBe(true)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it("goes home the shortest way, and home again is wherever the world has come round to", () => {
    pan.follow({ x: 3700, y: 0 })
    key("Home")
    settle()
    expect(pan.offset()).toEqual({ x: 3744, y: 0 })
    expect(key("Home").defaultPrevented).toBe(false)
  })

  it("leaves them alone while typing, in a dialog, on a control that needs them, or with a modifier", () => {
    const quiet = (html: string) => {
      const box = document.createElement("div")
      box.innerHTML = html
      document.body.append(box)
      ;(box.querySelector("[data-f]") as HTMLElement | null)?.focus()
      const event = key("ArrowRight")
      box.remove()
      expect(event.defaultPrevented, html).toBe(false)
    }
    quiet(`<input data-f />`)
    quiet(`<div data-f role="slider" tabindex="0"></div>`)
    quiet(`<div role="dialog"></div>`)
    expect(key("ArrowRight", { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key("ArrowRight", { altKey: true }).defaultPrevented).toBe(false)
    expect(key("r").defaultPrevented).toBe(false)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })
})

describe("the double tap", () => {
  const tap = (t: Element, x: number, y: number) => {
    down(t, x, y, { pointerType: "touch" })
    vi.advanceTimersByTime(40)
    up(t, x, y, { pointerType: "touch" })
  }

  it("goes back to the resting view", () => {
    drag(el("gas"), 90, 30)
    settle()
    tap(el("gas"), 300, 300)
    vi.advanceTimersByTime(80)
    tap(el("gas"), 304, 298)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })

  it("is not two taps far apart, nor two on a star", () => {
    drag(el("gas"), 90, 30)
    settle()
    tap(el("gas"), 300, 300)
    tap(el("gas"), 600, 300)
    settle()
    tap(el("star"), 300, 300)
    tap(el("star"), 300, 300)
    settle()
    expect(pan.offset()).toEqual({ x: 90, y: 30 })
  })
})

describe("the mouse at an edge of the screen", () => {
  const hover = (x: number, y: number, { t = el("gas"), ...over }: Over & { t?: Element } = {}) => move(t, x, y, { buttons: 0, ...over })
  /** Comes from the middle to a point, as a hand does. */
  const go = (x: number, y: number, over: Over & { t?: Element } = {}) => {
    hover(720, 450)
    hover(x, y, over)
  }

  it.each([
    ["right", 1430, 450, -1, 0], ["left", 10, 450, 1, 0], ["top", 720, 8, 0, 1], ["bottom", 720, 892, 0, -1],
    ["top right", 1432, 8, -1, 1], ["top left", 8, 8, 1, 1], ["bottom right", 1432, 892, -1, -1], ["bottom left", 8, 892, 1, -1],
  ] as const)("moves the sky to show what is past the %s, for as long as it stays", (_name, x, y, sx, sy) => {
    go(x, y)
    vi.advanceTimersByTime(150)
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    vi.advanceTimersByTime(1500)
    const first = pan.offset()
    expect([Math.sign(first.x), Math.sign(first.y)]).toEqual([sx, sy])
    expect(stage.dataset.panning).toBe("edge")
    expect(explored).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(9000)
    expect(Math.hypot(pan.offset().x, pan.offset().y)).toBeGreaterThan(3800)
    hover(720, 450)
    settle()
    const left = pan.offset()
    expect(stage.dataset.panning).toBeUndefined()
    vi.advanceTimersByTime(2000)
    expect(pan.offset()).toEqual(left)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("does nothing when it only crosses the strip on its way out, and stops at once when it goes out", () => {
    go(1420, 450)
    vi.advanceTimersByTime(120)
    document.documentElement.dispatchEvent(new MouseEvent("mouseleave"))
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    go(1420, 450)
    vi.advanceTimersByTime(1200)
    const { x } = pan.offset()
    expect(x).toBeLessThan(-50)
    document.documentElement.dispatchEvent(new MouseEvent("mouseleave"))
    settle()
    expect(pan.offset().x).toBe(x)
  })

  it("asks for nothing by being there: not coming into the window, nor after the way back from a place", () => {
    hover(1430, 450)
    hover(1434, 460)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    hover(720, 450)
    pan.setEnabled(false)
    hover(60, 40, { t: el("hud") })
    pan.setEnabled(true)
    hover(62, 41)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    go(62, 41)
    settle()
    expect(pan.offset().y).toBeGreaterThan(0)
  })

  it("never moves it over a control, or while the reticle is on one", () => {
    for (const id of ["star", "hud"]) {
      go(1430, 450, { t: el(id) })
      settle()
    }
    caught = true
    go(1430, 450)
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
    caught = false
    go(1430, 450)
    vi.advanceTimersByTime(1200)
    hover(1428, 460, { t: el("hud") })
    settle()
    const at = pan.offset()
    vi.advanceTimersByTime(2000)
    expect(pan.offset()).toEqual(at)
  })

  it("never moves it during a press, nor right after it", () => {
    go(1430, 450)
    vi.advanceTimersByTime(900)
    down(el("gas"), 1430, 450)
    const at = pan.offset()
    move(el("gas"), 1431, 451)
    settle()
    expect(pan.offset()).toEqual(at)
    up(el("gas"), 1431, 451)
    settle()
    expect(pan.offset()).toEqual(at)
  })

  it("holds still under a dialog, whoever opened it", () => {
    go(1430, 450)
    vi.advanceTimersByTime(900)
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    stage.append(dialog)
    settle()
    const at = pan.offset()
    go(1430, 450)
    settle()
    expect(pan.offset()).toEqual(at)
  })

  it.each(["touch", "pen"])("is not for a %s", (pointerType) => {
    hover(720, 450, { pointerType })
    hover(1430, 450, { pointerType })
    settle()
    expect(pan.offset()).toEqual({ x: 0, y: 0 })
  })
})

describe("at rest", () => {
  it("runs nothing: no frame and no timer, before, after a glide and after it is taken off", () => {
    expect(vi.getTimerCount()).toBe(0)
    el("gas").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 50 }))
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    settle()
    expect(vi.getTimerCount()).toBe(0)
    pan.scroll(40, 0)
    detach()
    expect(vi.getTimerCount()).toBe(0)
    drag(el("gas"), 80, 0)
    expect(stage.dataset.panning).toBeUndefined()
  })
})
