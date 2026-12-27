import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { attachHand, type HandOptions } from "./hand"

let stage: HTMLElement
let detach: () => void
let calls: Required<{ [K in keyof Omit<HandOptions, "stage">]: ReturnType<typeof vi.fn> }>
beforeEach(() => {
  stage = document.createElement("main")
  stage.innerHTML = `<button id="star">Historias</button><div data-ship-ui><button id="ship">Nave</button></div><p id="sky"></p>`
  document.body.append(stage)
  calls = { steer: vi.fn(), letGo: vi.fn(), enter: vi.fn(() => false), entering: vi.fn(() => false), touched: vi.fn() }
  detach = attachHand({ stage, ...calls } as unknown as HandOptions)
})
afterEach(() => {
  detach()
  stage.remove()
  document.body.innerHTML = ""
})
const key = (code: string, type = "keydown", init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true, ...init })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  return event
}
const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}, on: Element = stage.querySelector("#sky")!) => {
  const event = new PointerEvent(type, { clientX: x, clientY: y, pointerType: "mouse", bubbles: true, cancelable: true, isPrimary: true, ...init })
  on.dispatchEvent(event)
  return event
}
const last = () => calls.steer.mock.calls.at(-1)?.[0]

describe("the keys of the ship", () => {
  it("flies with the arrows and with WASD, diagonals no faster than the rest", () => {
    key("ArrowRight")
    expect(last()).toMatchObject({ move: { x: 1, y: 0 }, target: null })
    key("KeyW")
    expect(last().move.x).toBeCloseTo(Math.SQRT1_2)
    expect(last().move.y).toBeCloseTo(-Math.SQRT1_2)
    key("ArrowRight", "keyup")
    expect(last()).toMatchObject({ move: { x: 0, y: -1 } })
    key("KeyW", "keyup")
    expect(last()).toMatchObject({ move: null })
  })

  it("brakes with the space bar, held", () => {
    key("Space")
    expect(last()).toMatchObject({ brake: true })
    key("Space", "keyup")
    expect(last()).toMatchObject({ brake: false })
  })

  it("keeps what it uses from the sky, and leaves the rest alone", () => {
    const sky = vi.fn()
    window.addEventListener("keydown", sky)
    expect(key("ArrowLeft").defaultPrevented).toBe(true)
    expect(key("Space").defaultPrevented).toBe(true)
    expect(sky).not.toHaveBeenCalled()
    expect(key("KeyR").defaultPrevented).toBe(false)
    expect(key("ArrowLeft", "keydown", { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(sky).toHaveBeenCalledTimes(2)
    window.removeEventListener("keydown", sky)
  })

  it("lets go with Escape, and with Tab, which goes on as ever", () => {
    expect(key("Escape").defaultPrevented).toBe(true)
    expect(calls.letGo).toHaveBeenCalledTimes(1)
    expect(key("Tab").defaultPrevented).toBe(false)
    expect(calls.letGo).toHaveBeenCalledTimes(2)
  })

  it("Enter goes into what is near, and is an ordinary Enter when nothing is", () => {
    expect(key("Enter").defaultPrevented).toBe(false)
    calls.enter.mockReturnValue(true)
    expect(key("Enter").defaultPrevented).toBe(true)
  })

  it("does nothing under a dialog or while typing", () => {
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    document.body.append(dialog)
    expect(key("ArrowLeft").defaultPrevented).toBe(false)
    expect(key("Escape").defaultPrevented).toBe(false)
    expect(calls.letGo).not.toHaveBeenCalled()
    dialog.remove()
  })

  it("forgets the keys when the window loses them", () => {
    key("ArrowRight")
    window.dispatchEvent(new Event("blur"))
    expect(last()).toMatchObject({ move: null })
  })
})

describe("the pointer of the ship", () => {
  it("is a place to fly to: the mouse just by moving", () => {
    pointer("pointermove", 300, 200)
    expect(last()).toMatchObject({ target: { x: 300, y: 200 }, brake: false })
    expect(calls.touched).toHaveBeenCalled()
  })

  it("a key takes over from the mouse until it moves again", () => {
    pointer("pointermove", 300, 200)
    key("ArrowLeft")
    expect(last()).toMatchObject({ target: null, move: { x: -1, y: 0 } })
    key("ArrowLeft", "keyup")
    expect(last()).toMatchObject({ target: null, move: null })
    pointer("pointermove", 310, 200)
    expect(last()).toMatchObject({ target: { x: 310, y: 200 } })
  })

  it("a finger leads while it is down, and lifting it brakes", () => {
    pointer("pointermove", 100, 100, { pointerType: "touch", pointerId: 4 })
    expect(calls.steer).not.toHaveBeenCalled()
    pointer("pointerdown", 100, 100, { pointerType: "touch", pointerId: 4 })
    expect(last()).toMatchObject({ target: { x: 100, y: 100 } })
    pointer("pointermove", 160, 140, { pointerType: "touch", pointerId: 4 })
    expect(last()).toMatchObject({ target: { x: 160, y: 140 } })
    pointer("pointerup", 160, 140, { pointerType: "touch", pointerId: 4 })
    expect(last()).toMatchObject({ target: null, brake: true })
  })

  it("a press never reaches the sky, but a click on a star is still a click", () => {
    const pressed = vi.fn()
    const clicked = vi.fn()
    stage.addEventListener("pointerdown", pressed)
    const star = stage.querySelector<HTMLElement>("#star")!
    star.addEventListener("click", clicked)
    pointer("pointerdown", 10, 10, {}, star)
    pointer("pointerup", 10, 10, {}, star)
    star.click()
    expect(pressed).not.toHaveBeenCalled()
    expect(clicked).toHaveBeenCalledTimes(1)
  })

  it("a finger that steered from a star did not choose it", () => {
    const clicked = vi.fn()
    const star = stage.querySelector<HTMLElement>("#star")!
    star.addEventListener("click", clicked)
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 2 }, star)
    pointer("pointermove", 90, 60, { pointerType: "touch", pointerId: 2 }, star)
    pointer("pointerup", 90, 60, { pointerType: "touch", pointerId: 2 }, star)
    star.click()
    expect(clicked).not.toHaveBeenCalled()
  })

  it("lifting a finger that led the ship there is not a press on the ship, however still it was", () => {
    const clicked = vi.fn()
    const [ship, sky] = [stage.querySelector<HTMLElement>("#ship")!, stage.querySelector("#sky")!]
    ship.addEventListener("click", clicked)
    // The ship arrives under the finger, and the browser gives the click to what is there now.
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 2 }, sky)
    pointer("pointerup", 10, 10, { pointerType: "touch", pointerId: 2 }, sky)
    ship.click()
    expect(clicked).not.toHaveBeenCalled()
  })

  it("holding a finger on a star is leading the ship to it, and a quick tap is choosing it", () => {
    const clicked = vi.fn()
    const star = stage.querySelector<HTMLElement>("#star")!
    star.addEventListener("click", clicked)
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000)
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 2 }, star)
    clock.mockReturnValue(1900)
    pointer("pointerup", 10, 10, { pointerType: "touch", pointerId: 2 }, star)
    star.click()
    expect(clicked).not.toHaveBeenCalled()
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 3 }, star)
    clock.mockReturnValue(2000)
    pointer("pointerup", 10, 10, { pointerType: "touch", pointerId: 3 }, star)
    star.click()
    expect(clicked).toHaveBeenCalledTimes(1)
    clock.mockRestore()
  })

  describe("the click the browser makes of a lifted finger, which comes in a later task", () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }))
    afterEach(() => void vi.useRealTimers())
    const touch = (type: string, id: number, on: Element) => pointer(type, 10, 10, { pointerType: "touch", pointerId: id }, on)
    const hold = (on: Element, ms = 600) => {
      touch("pointerdown", 2, on)
      vi.advanceTimersByTime(ms)
      touch("pointerup", 2, on)
    }
    const listen = (id: string) => {
      const clicked = vi.fn()
      const el = stage.querySelector<HTMLElement>(id)!
      el.addEventListener("click", clicked)
      return { el, clicked }
    }

    it.each([0, 10, 50])("chooses nothing %i ms later, neither a star nor the ship that came under it", (ms) => {
      for (const { el, clicked } of [listen("#star"), listen("#ship")]) {
        hold(el.id === "ship" ? stage.querySelector("#sky")! : el)
        vi.advanceTimersByTime(ms)
        el.click()
        expect(clicked, el.id).not.toHaveBeenCalled()
      }
    })

    it("is only that one: a tap right after it is a tap", () => {
      const { el, clicked } = listen("#star")
      hold(el)
      vi.advanceTimersByTime(10)
      el.click()
      el.click()
      expect(clicked).toHaveBeenCalledTimes(1)
      // Nor when the browser made none of the finger that led.
      hold(el)
      vi.advanceTimersByTime(80)
      touch("pointerdown", 3, el)
      vi.advanceTimersByTime(60)
      touch("pointerup", 3, el)
      vi.advanceTimersByTime(10)
      el.click()
      expect(clicked).toHaveBeenCalledTimes(2)
      // On the ship too, whose presses are not the hand's.
      const ship = listen("#ship")
      hold(stage.querySelector("#sky")!)
      vi.advanceTimersByTime(80)
      touch("pointerdown", 4, ship.el)
      touch("pointerup", 4, ship.el)
      ship.el.click()
      expect(ship.clicked).toHaveBeenCalledTimes(1)
    })

    it("is not waited for much longer", () => {
      const { el, clicked } = listen("#star")
      hold(el)
      vi.advanceTimersByTime(400)
      el.click()
      expect(clicked).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it("is not the ship going in by itself meanwhile", () => {
      const { el, clicked } = listen("#star")
      hold(el)
      vi.advanceTimersByTime(20)
      calls.entering.mockReturnValue(true)
      el.click()
      expect(clicked).toHaveBeenCalledTimes(1)
      calls.entering.mockReturnValue(false)
      el.click()
      expect(clicked).toHaveBeenCalledTimes(1)
    })
  })

  it("leaves the ship's own button to itself", () => {
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 2 }, stage.querySelector("#ship")!)
    expect(calls.steer).not.toHaveBeenCalled()
  })

  it("gives everything back when it is detached", () => {
    detach()
    key("ArrowRight")
    pointer("pointermove", 1, 1)
    expect(calls.steer).not.toHaveBeenCalled()
  })
})
