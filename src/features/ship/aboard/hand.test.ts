import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { attachHand, type Hand, type HandOptions } from "./hand"

let stage: HTMLElement
let hand: Hand
let follows: boolean
/** The reticle is on something that Ctrl explains. */
let explained: boolean
let calls: Required<{ [K in keyof Omit<HandOptions, "stage">]: ReturnType<typeof vi.fn> }>
const IDLE = { thrust: 0, turn: 0 }
beforeEach(() => {
  follows = explained = false
  stage = document.createElement("main")
  stage.innerHTML = `<button id="star">Historias</button><div data-ship-ui><button id="ship">Nave</button></div><p id="sky"></p>`
  document.body.append(stage)
  calls = {
    steer: vi.fn(), letGo: vi.fn(), enter: vi.fn(() => false), entering: vi.fn(() => false), touched: vi.fn(), fire: vi.fn(), shootAt: vi.fn(), stick: vi.fn(),
    followsMouse: vi.fn(() => follows), explains: vi.fn(() => explained),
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
    expect(key("KeyR", "keydown", { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key("ArrowLeft", "keydown", { altKey: true }).defaultPrevented).toBe(false)
    expect(key("KeyA", "keydown", { metaKey: true }).defaultPrevented).toBe(false)
    expect(sky).toHaveBeenCalledTimes(4)
    window.removeEventListener("keydown", sky)
  })

  it("lets go with Escape; Tab goes on as ever, and lets go of nothing", () => {
    expect(key("Escape").defaultPrevented).toBe(true)
    expect(calls.letGo).toHaveBeenCalledTimes(1)
    expect(key("Tab").defaultPrevented).toBe(false)
    expect(key("Tab", "keydown", { shiftKey: true }).defaultPrevented).toBe(false)
    expect(calls.letGo).toHaveBeenCalledTimes(1)
  })

  describe("a control the keyboard is on", () => {
    const star = () => stage.querySelector<HTMLElement>("#star")!

    it("has Enter and the space bar: the ship neither goes in nor shoots", () => {
      calls.enter.mockReturnValue(true)
      star().focus()
      for (const code of ["Enter", "Space"]) {
        expect(key(code).defaultPrevented, code).toBe(false)
        expect(key(code, "keyup").defaultPrevented, code).toBe(false)
      }
      expect(calls.enter).not.toHaveBeenCalled()
      expect(calls.fire).not.toHaveBeenCalled()
    })

    it("a link has only Enter: the space bar means nothing to it", () => {
      stage.insertAdjacentHTML("beforeend", `<a id="link" href="/x">Escribir</a>`)
      stage.querySelector<HTMLElement>("#link")!.focus()
      expect(key("Enter").defaultPrevented).toBe(false)
      expect(key("Space").defaultPrevented).toBe(true)
      expect(calls.fire).toHaveBeenCalledWith(true)
    })

    it("is left once the ship is flown again, and both keys are the ship's", () => {
      star().focus()
      key("ShiftLeft", "keydown", { shiftKey: true })
      expect(document.activeElement).toBe(star())
      key("ArrowUp")
      expect(document.activeElement).toBe(document.body)
      expect(key("Space").defaultPrevented).toBe(true)
      expect(calls.fire).toHaveBeenCalledWith(true)
    })

    it("may be one of the ship's own words, and is never the ship", () => {
      stage.querySelector("[data-ship-ui]")!.insertAdjacentHTML("beforeend", `<div data-lesson><button id="skip">Saltar</button></div>`)
      stage.querySelector<HTMLElement>("#skip")!.focus()
      expect(key("Enter").defaultPrevented).toBe(false)
      expect(key("Space").defaultPrevented).toBe(false)
      stage.querySelector<HTMLElement>("#ship")!.focus()
      expect(key("Space").defaultPrevented).toBe(true)
      key("ArrowUp")
      expect(document.activeElement).toBe(stage.querySelector("#ship"))
    })
  })

  it("Ctrl on a star the reticle has caught explains it, and with a flight key it is the boost again", () => {
    const page = vi.fn()
    window.addEventListener("keydown", page)
    explained = true
    expect(key("ControlLeft", "keydown", { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(page).toHaveBeenCalledTimes(1)
    expect(calls.steer).not.toHaveBeenCalled()
    key("KeyW", "keydown", { ctrlKey: true })
    expect(last().helm).toEqual({ thrust: 1, turn: 0, boost: true })
    key("ControlLeft", "keyup")
    expect(last().helm).toEqual({ thrust: 1, turn: 0 })
    // Already flying, Ctrl is the boost wherever the mouse was left.
    key("ControlLeft", "keydown", { ctrlKey: true })
    expect(last().helm).toEqual({ thrust: 1, turn: 0, boost: true })
    window.removeEventListener("keydown", page)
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
    key("ShiftLeft", "keydown", { shiftKey: true })
    key("ControlLeft", "keydown", { ctrlKey: true, shiftKey: true })
    key("ArrowRight", "keydown", { ctrlKey: true, shiftKey: true })
    key("ArrowUp", "keydown", { ctrlKey: true, shiftKey: true })
    key("Space", "keydown", { ctrlKey: true, shiftKey: true })
    expect(hand.helm()).toEqual({ thrust: 1, turn: 1, drift: true, boost: true })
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
      // The ship goes on as it was.
      expect(calls.steer).not.toHaveBeenCalled()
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

  it("a finger that stays on a star is a stick that says nothing yet, and a quick tap is choosing it", () => {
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

  it("a tap on the ship is its own, however long, and a drag from it is the stick", () => {
    const clicked = vi.fn()
    const ship = stage.querySelector<HTMLElement>("#ship")!
    ship.addEventListener("click", clicked)
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000)
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 2 }, ship)
    clock.mockReturnValue(1700)
    pointer("pointerup", 12, 10, { pointerType: "touch", pointerId: 2 }, ship)
    ship.click()
    clock.mockRestore()
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(calls.steer).not.toHaveBeenCalled()
    expect(calls.shootAt).not.toHaveBeenCalled()
    pointer("pointerdown", 10, 10, { pointerType: "touch", pointerId: 3 }, ship)
    pointer("pointermove", 74, 10, { pointerType: "touch", pointerId: 3 }, ship)
    expect(last()).toMatchObject({ helm: { thrust: 1, way: 0 } })
    pointer("pointerup", 74, 10, { pointerType: "touch", pointerId: 3 }, ship)
    ship.click()
    expect(clicked).toHaveBeenCalledTimes(1)
  })

  it("gives everything back when it is detached", () => {
    hand.detach()
    key("ArrowRight")
    pointer("pointermove", 1, 1)
    expect(calls.steer).not.toHaveBeenCalled()
  })
})

describe("the drift and the boost", () => {
  const both = { ctrlKey: true, shiftKey: true }
  const SHIFT = { shiftKey: true }
  const CTRL = { ctrlKey: true }

  it.each([["ShiftLeft", SHIFT, { drift: true }], ["ShiftRight", SHIFT, { drift: true }], ["ControlLeft", CTRL, { boost: true }], ["ControlRight", CTRL, { boost: true }]])(
    "%s is held with the others, whichever came first",
    (code, mods, says) => {
      key("KeyW")
      key(code, "keydown", mods)
      expect(last()).toMatchObject({ helm: { thrust: 1, turn: 0, ...says }, target: null, brake: false })
      key("KeyA", "keydown", mods)
      expect(last().helm).toEqual({ thrust: 1, turn: -1, ...says })
      key(code, "keyup")
      expect(last().helm).toEqual({ thrust: 1, turn: -1 })
      expect(hand.helm()).toEqual({ thrust: 1, turn: -1 })
    },
  )

  it("the boost alone pushes ahead, and never in reverse; the drift alone pushes nothing", () => {
    key("ControlLeft", "keydown", CTRL)
    expect(last().helm).toEqual({ thrust: 1, turn: 0, boost: true })
    key("ArrowDown", "keydown", CTRL)
    expect(last().helm).toEqual({ thrust: -1, turn: 0 })
    key("ArrowDown", "keyup", CTRL)
    key("ControlLeft", "keyup")
    key("ShiftLeft", "keydown", SHIFT)
    expect(last().helm).toEqual({ thrust: 0, turn: 0, drift: true })
  })

  it.each(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"])("%s works with both down, and does nothing else", (code) => {
    const page = vi.fn()
    window.addEventListener("keydown", page)
    key("ShiftLeft", "keydown", SHIFT)
    key("ControlLeft", "keydown", both)
    // What it writes may be anything with a modifier down: the key is what counts.
    expect(key(code, "keydown", { ...both, key: "?" }).defaultPrevented).toBe(true)
    if (code === "Space") expect(calls.fire).toHaveBeenLastCalledWith(true)
    else expect(hand.helm()).not.toEqual({ thrust: 1, turn: 0, drift: true })
    expect(page).not.toHaveBeenCalled()
    window.removeEventListener("keydown", page)
  })

  it("Enter and Escape work with them too, and Ctrl with Tab is the browser's", () => {
    calls.enter.mockReturnValue(true)
    expect(key("Enter", "keydown", both).defaultPrevented).toBe(true)
    expect(calls.enter).toHaveBeenCalledTimes(1)
    key("Tab", "keydown", CTRL)
    expect(calls.letGo).not.toHaveBeenCalled()
    expect(key("Escape", "keydown", both).defaultPrevented).toBe(true)
    expect(calls.letGo).toHaveBeenCalledTimes(1)
  })

  it("a modifier whose end was never told ends with the next thing that is", () => {
    key("ShiftLeft", "keydown", SHIFT)
    key("ControlLeft", "keydown", both)
    key("KeyD")
    expect(last().helm).toEqual({ thrust: 0, turn: 1 })
    key("ControlLeft", "keydown", CTRL)
    expect(hand.helm()).toMatchObject({ boost: true })
    pointer("pointermove", 300, 200)
    expect(last().helm).toEqual({ thrust: 0, turn: 1 })
  })

  it("the browser's menu, after which no key is told, lets go of everything", () => {
    key("KeyW")
    key("ShiftLeft", "keydown", SHIFT)
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    expect(hand.helm()).toEqual(IDLE)
    expect(last().helm).toEqual(IDLE)
  })

  describe("a double tap ahead", () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }))
    afterEach(() => void vi.useRealTimers())
    const tap = (code: string, down = 80, after = 80) => {
      key(code)
      vi.advanceTimersByTime(down)
      key(code, "keyup")
      vi.advanceTimersByTime(after)
    }

    it.each(["ArrowUp", "KeyW"])("with the second %s held boosts for as long as it is", (code) => {
      tap(code)
      key(code)
      vi.advanceTimersByTime(200)
      expect(last().helm).toEqual({ thrust: 1, turn: 0, boost: true })
      key("KeyD")
      expect(last().helm).toEqual({ thrust: 1, turn: 1, boost: true })
      key(code, "keyup")
      expect(last().helm).toEqual({ thrust: 0, turn: 1 })
      key(code)
      vi.advanceTimersByTime(500)
      expect(last().helm).toEqual({ thrust: 1, turn: 1 })
    })

    it("is not two short nudges, two different keys, two slow ones, nor going back", () => {
      tap("KeyW")
      tap("KeyW")
      vi.advanceTimersByTime(500)
      for (const [first, second, after] of [["KeyW", "ArrowUp", 80], ["KeyW", "KeyW", 400], ["KeyS", "KeyS", 80]] as const) {
        tap(first, 80, after)
        key(second)
        vi.advanceTimersByTime(300)
        key(second, "keyup")
        vi.advanceTimersByTime(500)
      }
      // After a long push, going on is only going on.
      tap("KeyW", 900)
      key("KeyW")
      vi.advanceTimersByTime(300)
      expect(calls.steer.mock.calls.filter(([{ helm }]) => helm?.boost)).toEqual([])
    })

    it("is forgotten when the window loses the keys, and leaves no clock behind", () => {
      tap("KeyW")
      key("KeyW")
      window.dispatchEvent(new Event("blur"))
      expect(vi.getTimerCount()).toBe(0)
      tap("KeyW")
      key("KeyW")
      hand.detach()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe("Ctrl+W, which no page can stop", () => {
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }

    it("closes the page of someone who is not flying, with no question", () => {
      key("ControlLeft", "keydown", CTRL)
      key("KeyW", "keydown", CTRL)
      expect(leave()).toBe(false)
    })

    it.each([["the push", ["KeyW", "ControlLeft"]], ["the boost", ["ControlLeft", "KeyW"]]])("asks before leaving only while both are down in flight, %s first", (_which, [first, second]) => {
      key("KeyD")
      key("KeyD", "keyup")
      expect(leave()).toBe(false)
      key(first, "keydown", first === "KeyW" ? {} : CTRL)
      expect(leave()).toBe(false)
      key(second, "keydown", CTRL)
      expect(leave()).toBe(true)
      // Asked once, everything is let go: the browser's question took the keys.
      expect(hand.helm()).toEqual(IDLE)
      expect(leave()).toBe(false)
    })

    it.each<[string, () => void]>([
      ["the push ends", () => key("KeyW", "keyup", CTRL)],
      ["the boost ends", () => key("ControlLeft", "keyup")],
      ["the end of the boost was not told", () => key("KeyD")],
      ["the window loses them", () => window.dispatchEvent(new Event("blur"))],
      ["the ship is let go", () => hand.detach()],
    ])("does not ask once %s", (_what, end) => {
      key("KeyW")
      key("ControlLeft", "keydown", CTRL)
      end()
      expect(leave()).toBe(false)
    })

    it("never asks for the arrows, nor for the boost of a double tap", () => {
      key("ArrowUp")
      key("ControlLeft", "keydown", CTRL)
      key("KeyA", "keydown", CTRL)
      expect(leave()).toBe(false)
    })
  })
})

describe("a finger steers from wherever it lands", () => {
  const touch = (type: string, x: number, y: number, id = 4, on?: Element) => pointer(type, x, y, { pointerType: "touch", pointerId: id }, on)
  const stick = () => calls.stick.mock.lastCall?.[0]

  it("the ship is sent the way the finger moves from there, the faster the farther; lifted, it glides", () => {
    touch("pointermove", 100, 100)
    touch("pointerdown", 300, 600)
    expect(calls.steer).not.toHaveBeenCalled()
    touch("pointermove", 336, 600)
    expect(last()).toEqual({ helm: { thrust: 0.5, turn: 0, way: 0 }, target: null, brake: false })
    expect(calls.touched).toHaveBeenCalledWith("pointer")
    touch("pointermove", 300, 536)
    expect(last().helm.thrust).toBe(1)
    expect(last().helm.way).toBeCloseTo(-Math.PI / 2, 6)
    expect(hand.helm()).toEqual(last().helm)
    touch("pointerup", 300, 536)
    expect(last()).toEqual({ helm: IDLE, target: null, brake: false })
    expect(hand.helm()).toEqual(IDLE)
  })

  it("back in the middle it asks for nothing", () => {
    touch("pointerdown", 300, 600)
    touch("pointermove", 360, 600)
    touch("pointermove", 303, 600)
    expect(last().helm).toEqual(IDLE)
  })

  it("pushed past its rim it boosts, for as long as it is", () => {
    touch("pointerdown", 100, 600)
    touch("pointermove", 164, 600)
    expect(last().helm.boost).toBeUndefined()
    touch("pointermove", 260, 600)
    expect(last().helm).toEqual({ thrust: 1, turn: 0, way: 0, boost: true })
    touch("pointermove", 210, 600)
    expect(last().helm.boost).toBeUndefined()
  })

  it("the stick is told where it is, and gone with the finger, also when the browser takes it", () => {
    for (const end of ["pointerup", "pointercancel"]) {
      touch("pointerdown", 100, 600)
      expect(stick()).toMatchObject({ origin: { x: 100, y: 600 }, amount: 0 })
      touch("pointermove", 164, 600)
      expect(stick()).toMatchObject({ origin: { x: 100, y: 600 }, finger: { x: 164, y: 600 }, amount: 1 })
      touch(end, 164, 600)
      expect(stick()).toBeNull()
      expect(last().helm).toEqual(IDLE)
      expect(calls.shootAt).not.toHaveBeenCalled()
    }
    touch("pointerdown", 100, 600)
    hand.detach()
    expect(stick()).toBeNull()
  })

  it("a second finger's tap shoots while the first steers, and steers no more than that", () => {
    touch("pointerdown", 100, 600)
    touch("pointermove", 164, 600)
    const { length } = calls.steer.mock.calls
    touch("pointerdown", 300, 200, 5)
    touch("pointerup", 302, 200, 5)
    expect(calls.shootAt.mock.calls).toEqual([[{ x: 302, y: 200 }]])
    expect(calls.steer.mock.calls).toHaveLength(length)
    touch("pointermove", 100, 536)
    expect(last().helm.way).toBeCloseTo(-Math.PI / 2, 6)
  })

  it("the finger that is left takes the stick when it moves, from where it landed", () => {
    touch("pointerdown", 100, 600)
    touch("pointermove", 164, 600)
    touch("pointerdown", 300, 500, 5)
    touch("pointermove", 300, 440, 5)
    expect(last().helm.way).toBe(0)
    touch("pointerup", 164, 600)
    expect(last().helm).toEqual(IDLE)
    touch("pointermove", 300, 436, 5)
    expect(last().helm.way).toBeCloseTo(-Math.PI / 2, 6)
    expect(stick()).toMatchObject({ origin: { x: 300, y: 500 } })
    touch("pointerup", 300, 436, 5)
    expect(calls.shootAt).not.toHaveBeenCalled()
  })

  it("a finger that only rests there leaves the stick to the one that moves", () => {
    touch("pointerdown", 100, 600)
    touch("pointerdown", 300, 500, 5)
    touch("pointermove", 364, 500, 5)
    expect(last().helm).toEqual({ thrust: 1, turn: 0, way: 0 })
    expect(stick()).toMatchObject({ origin: { x: 300, y: 500 } })
    touch("pointerup", 100, 600)
    expect(last().helm).toEqual({ thrust: 1, turn: 0, way: 0 })
    touch("pointerup", 364, 500, 5)
    expect([last().helm, stick()]).toEqual([IDLE, null])
  })

  it("the keys go before it, and give it back", () => {
    touch("pointerdown", 100, 600)
    touch("pointermove", 164, 600)
    key("KeyA")
    expect(last().helm).toEqual({ thrust: 0, turn: -1 })
    touch("pointermove", 165, 600)
    expect(last().helm).toEqual({ thrust: 0, turn: -1 })
    key("KeyA", "keyup")
    expect(last().helm).toEqual({ thrust: 1, turn: 0, way: 0 })
  })

  it("is let go when the window goes, or something opens over it", () => {
    touch("pointerdown", 100, 600)
    touch("pointermove", 164, 600)
    window.dispatchEvent(new Event("blur"))
    expect([last().helm, stick()]).toEqual([IDLE, null])
    touch("pointerdown", 100, 600, 7)
    touch("pointermove", 164, 600, 7)
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    document.body.append(dialog)
    touch("pointermove", 170, 600, 7)
    expect([last().helm, stick()]).toEqual([IDLE, null])
    dialog.remove()
  })

  it("goes on when what was under it goes away with the screen", () => {
    const star = stage.querySelector("#star")!
    touch("pointerdown", 100, 600, 4, star)
    touch("pointermove", 164, 600, 4, star)
    star.remove()
    touch("pointermove", 100, 536, 4, document.body)
    expect(last().helm.way).toBeCloseTo(-Math.PI / 2, 6)
  })

  it("a long press opens no menu of the browser's", () => {
    touch("pointerdown", 100, 600)
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    stage.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
  })
})
