import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSkyPan } from "@/features/sky/pan-controller"
import { forgetForTests, setSoundOn } from "../remembered"
import { FakeContext } from "../sound/fake-audio"
import { createGesture, type Gesture } from "./gesture"
import { launch } from "./launch"
import type { Pilot } from "./pilot"

let contexts: FakeContext[]
let gesture: Gesture
let forget: () => void
let pilot: Pilot
let stage: HTMLElement

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] })
  localStorage.clear()
  forgetForTests()
  contexts = []
  vi.stubGlobal(
    "AudioContext",
    class extends FakeContext {
      constructor() {
        super()
        contexts.push(this)
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => {}, set: () => true })) as never)
  stage = document.createElement("main")
  const [host, discs, mover] = [0, 1, 2].map(() => stage.appendChild(document.createElement("div")))
  document.body.append(stage)
  gesture = createGesture()
  forget = gesture.listen()
  const pan = createSkyPan()
  pan.resize({ width: 1000, height: 800 })
  pilot = launch({
    stage, host: host!, discs, mover: mover!, view: { id: "sky", kind: "sky", covered: false }, reduced: false, slow: false, gesture,
    sky: { pan, drawn: () => [], bells: () => [], part: () => [], rang: () => {}, zoomed: (at) => at, far: () => null, keepOut: () => [], targets: () => [] },
    followsMouse: () => false, onNear: () => {}, onEntered: () => {}, onLetGo: () => {},
  })
})
afterEach(() => {
  pilot.dispose()
  forget()
  stage.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, "userActivation")
  vi.restoreAllMocks()
})
const press = (key: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }))
const pointer = (type: string, pointerType: string) => window.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }))

describe("the sound of a ship that was given to the visitor", () => {
  it.each<[string, () => void]>([
    ["key", () => press("w")],
    ["touch, once it is lifted", () => pointer("pointerup", "touch")],
    ["press of the mouse", () => pointer("pointerdown", "mouse")],
  ])("starts with their first %s, and nothing asks for it before", async (_what, does) => {
    pilot.take(true)
    await vi.advanceTimersByTimeAsync(3000)
    // What a browser does not take for a gesture.
    press("Escape")
    press("Shift")
    press("Control")
    pointer("pointerdown", "touch")
    pointer("pointermove", "mouse")
    expect(contexts).toHaveLength(0)
    pilot.take(true)
    does()
    expect(contexts).toHaveLength(1)
    does()
    expect(contexts).toHaveLength(1)
  })

  it("waits for as long as the browser says that nobody has touched the page", () => {
    const activation = { hasBeenActive: false }
    Object.defineProperty(navigator, "userActivation", { value: activation, configurable: true })
    pilot.take(true)
    press("w")
    expect(contexts).toHaveLength(0)
    activation.hasBeenActive = true
    press("w")
    expect(contexts).toHaveLength(1)
  })

  it("never starts for who has it off, and does when they turn it on", () => {
    setSoundOn(false)
    pilot.take(true)
    press("w")
    expect(contexts).toHaveLength(0)
    setSoundOn(true)
    expect(contexts).toHaveLength(1)
  })
})

it("who takes the controls by pressing something hears it at once", () => {
  gesture.mark()
  pilot.take()
  expect(contexts).toHaveLength(1)
})
