import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createHands, type Hands } from "./hands"

let hands: Hands
let forget: () => void
beforeEach(() => {
  hands = createHands("keys")
  forget = hands.listen()
})
afterEach(() => forget())
const key = (type: string, code: string, init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, ...init }))
const pointer = (type: string, pointerType: string, pointerId = 1) => window.dispatchEvent(new PointerEvent(type, { pointerType, pointerId }))

describe("the hands of the visitor", () => {
  it("says which of the ship's keys are down, one object until that changes", () => {
    const heard = vi.fn()
    const stop = hands.subscribe(heard)
    const rest = hands.now()
    expect(rest).toEqual({ by: "keys", held: [], busy: false })
    key("keydown", "KeyW")
    key("keydown", "KeyW", { repeat: true })
    key("keydown", "ShiftLeft")
    key("keydown", "KeyQ")
    expect(hands.now()).toEqual({ by: "keys", held: ["KeyW", "ShiftLeft"], busy: true })
    expect(heard).toHaveBeenCalledTimes(2)
    key("keyup", "KeyW")
    expect(hands.now().held).toEqual(["ShiftLeft"])
    window.dispatchEvent(new Event("blur"))
    expect(hands.now()).toEqual(rest)
    stop()
    key("keydown", "KeyW")
    expect(heard).toHaveBeenCalledTimes(4)
  })

  it("hears a key that whoever flies the ship keeps for itself", () => {
    const keeps = (event: Event) => event.stopImmediatePropagation()
    window.addEventListener("keydown", keeps, { capture: true })
    key("keydown", "Space")
    expect(hands.now().held).toEqual(["Space"])
    window.removeEventListener("keydown", keeps, { capture: true })
  })

  it("what came up without a word is not down for ever", () => {
    key("keydown", "KeyW")
    // A Mac tells no key that is let go while Command is down.
    key("keyup", "MetaLeft", { key: "Meta" })
    expect(hands.now().busy).toBe(false)
    pointer("pointerdown", "mouse", 5)
    expect(hands.now().busy).toBe(true)
    window.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", pointerId: 5, buttons: 0 }))
    expect(hands.now().busy).toBe(false)
  })

  it("goes from the keys to the fingers and back with what is used, never by a mouse that only moves", () => {
    pointer("pointerdown", "touch")
    expect(hands.now()).toMatchObject({ by: "touch", busy: true })
    pointer("pointermove", "mouse")
    pointer("pointerup", "touch")
    expect(hands.now()).toMatchObject({ by: "touch", busy: false })
    key("keydown", "KeyD")
    expect(hands.now().by).toBe("keys")
    key("keyup", "KeyD")
    pointer("pointerdown", "touch", 4)
    pointer("pointercancel", "touch", 4)
    pointer("pointerdown", "mouse", 5)
    expect(hands.now()).toMatchObject({ by: "keys", busy: true })
  })
})
