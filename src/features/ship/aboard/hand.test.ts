import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { attachHand, type Hand, type HandOptions } from "./hand"

let stage: HTMLElement
let hand: Hand
let follows: boolean
let calls: Required<{ [K in keyof Omit<HandOptions, "stage">]: ReturnType<typeof vi.fn> }>
const IDLE = { thrust: 0, turn: 0 }
beforeEach(() => {
  follows = false
  stage = document.createElement("main")
  stage.innerHTML = `<button id="star">Historias</button><div data-ship-ui><button id="ship">Nave</button></div><p id="sky"></p>`
  document.body.append(stage)
  calls = {
    steer: vi.fn(), letGo: vi.fn(), enter: vi.fn(() => false), entering: vi.fn(() => false), touched: vi.fn(), fire: vi.fn(), shootAt: vi.fn(),
    followsMouse: vi.fn(() => follows),
  }
  hand = attachHand({ stage, ...calls } as unknown as HandOptions)
})
afterEach(() => {
  hand.detach()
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
  it.each([
    ["ArrowUp", "KeyW", { thrust: 1, turn: 0 }], ["ArrowDown", "KeyS", { thrust: -1, turn: 0 }],
    ["ArrowLeft", "KeyA", { thrust: 0, turn: -1 }], ["ArrowRight", "KeyD", { thrust: 0, turn: 1 }],
  ])("%s and %s are the ship's own controls", (arrow, letter, helm) => {
    for (const code of [arrow, letter]) {
      key(code)
      expect(last()).toMatchObject({ helm, target: null, brake: false })
      expect(hand.helm()).toEqual(helm)
      key(code, "keyup")
      expect(last()).toMatchObject({ helm: IDLE })
    }
  })

  it("pushes and turns at once, two ways to say the same are one, and opposite ones cancel out", () => {
    key("ArrowUp")
    key("KeyA")
    expect(last().helm).toEqual({ thrust: 1, turn: -1 })
    key("KeyW")
    expect(last().helm).toEqual({ thrust: 1, turn: -1 })
    key("ArrowUp", "keyup")
    expect(last().helm).toEqual({ thrust: 1, turn: -1 })
    key("KeyD")
    expect(last().helm).toEqual({ thrust: 1, turn: 0 })
    // A key held down repeats itself: it says nothing new.
    const { length } = calls.steer.mock.calls
    key("KeyD", "keydown", { repeat: true })
    expect(calls.steer.mock.calls).toHaveLength(length)
  })

  it("space is the trigger, held or tapped, and brakes nothing", () => {
    key("Space")
    key("Space", "keydown", { repeat: true })
    expect(calls.fire.mock.calls).toEqual([[true]])
    expect(calls.steer).not.toHaveBeenCalled()
    expect(calls.touched).not.toHaveBeenCalled()
    expect(key("Space", "keyup").defaultPrevented).toBe(true)
    expect(calls.fire).toHaveBeenLastCalledWith(false)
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

  it("Enter too soon does not press the ship, which would let go of it", () => {
    stage.querySelector<HTMLElement>("#ship")!.focus()
    expect(key("Enter").defaultPrevented).toBe(true)
    expect(calls.letGo).not.toHaveBeenCalled()
  })

  it("does nothing under a dialog or while typing", () => {
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    document.body.append(dialog)
    expect(key("ArrowLeft").defaultPrevented).toBe(false)
    expect(key("Space").defaultPrevented).toBe(false)
    expect(calls.fire).not.toHaveBeenCalled()
    expect(key("Escape").defaultPrevented).toBe(false)
    expect(calls.letGo).not.toHaveBeenCalled()
    dialog.remove()
  })

  it.each<[string, () => void]>([
    ["the window loses them", () => window.dispatchEvent(new Event("blur"))],
    ["the tab is hidden", () => {
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
      document.dispatchEvent(new Event("visibilitychange"))
      hidden.mockRestore()
    }],
    // A Mac never tells that a key was let go while Command was down.
    ["Command goes down", () => key("MetaLeft", "keydown", { key: "Meta", metaKey: true })],
  ])("no key is stuck when %s", (_what, lose) => {
    key("ArrowRight")
    key("ArrowUp")
    key("Space")
    lose()
    expect(last()).toMatchObject({ helm: IDLE, target: null })
    expect(hand.helm()).toEqual(IDLE)
    expect(calls.fire).toHaveBeenLastCalledWith(false)
  })

  it("a key let go under a dialog is let go", () => {
    key("ArrowUp")
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    document.body.append(dialog)
    key("ArrowUp", "keyup")
    expect(hand.helm()).toEqual(IDLE)
    dialog.remove()
  })
})

describe("the pointer of the ship", () => {
  it("the mouse never leads the ship: over the sky it is what it always was", () => {
    const pressed = vi.fn()
    stage.addEventListener("pointerdown", pressed)
    pointer("pointermove", 300, 200)
    pointer("pointerdown", 300, 200)
    pointer("pointerup", 300, 200)
    document.documentElement.dispatchEvent(new MouseEvent("mouseleave"))
    expect(calls.steer).not.toHaveBeenCalled()
    expect(calls.touched).not.toHaveBeenCalled()
    expect(calls.shootAt).not.toHaveBeenCalled()
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it("leads just by moving if the visitor turned that on", () => {
    follows = true
    pointer("pointermove", 300, 200)
    expect(last()).toMatchObject({ target: { x: 300, y: 200 }, brake: false })
    expect(calls.touched).toHaveBeenCalled()
  })

  it("a key takes over from a mouse that leads, until it moves again", () => {
    follows = true
    pointer("pointermove", 300, 200)
    key("ArrowLeft")
    expect(last()).toMatchObject({ target: null, helm: { thrust: 0, turn: -1 } })
    key("ArrowLeft", "keyup")
    expect(last()).toMatchObject({ target: null, helm: IDLE })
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

  it("a press of a mouse that leads never reaches the sky, but a click on a star is still a click", () => {
    follows = true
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

  describe("a finger's quick tap", () => {
    const tap = (on: Element, ms = 60, to = 10) => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(1000)
      pointer("pointerdown", 10, 20, { pointerType: "touch", pointerId: 2 }, on)
      if (to !== 10) pointer("pointermove", to, 20, { pointerType: "touch", pointerId: 2 }, on)
      clock.mockReturnValue(1000 + ms)
      pointer("pointerup", to, 20, { pointerType: "touch", pointerId: 2 }, on)
      clock.mockRestore()
    }

    it("shoots there, over the empty sky", () => {
      tap(stage.querySelector("#sky")!)
      expect(calls.shootAt.mock.calls).toEqual([[{ x: 10, y: 20 }]])
      expect(last()).toMatchObject({ target: null, brake: true })
    })

    it("does not on a star, nor when it led the ship, nor under a dialog", () => {
      tap(stage.querySelector("#star")!)
      tap(stage.querySelector("#sky")!, 600)
      tap(stage.querySelector("#sky")!, 60, 90)
      tap(stage.querySelector("#ship")!)
      const dialog = document.createElement("div")
      dialog.setAttribute("role", "dialog")
      document.body.append(dialog)
      tap(stage.querySelector("#sky")!)
      dialog.remove()
      expect(calls.shootAt).not.toHaveBeenCalled()
    })

    it("does not when the browser took the finger for itself", () => {
      pointer("pointerdown", 10, 20, { pointerType: "touch", pointerId: 2 })
      pointer("pointercancel", 10, 20, { pointerType: "touch", pointerId: 2 })
      expect(calls.shootAt).not.toHaveBeenCalled()
    })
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
    hand.detach()
    key("ArrowRight")
    pointer("pointermove", 1, 1)
    expect(calls.steer).not.toHaveBeenCalled()
  })
})
