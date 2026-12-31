import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { createSkyPan } from "@/features/sky/pan-controller"
import { createShip, type ShipEngine } from "../create-ship"
import { shortest } from "../flight/flight"
import { createChance } from "../particles/emitters"
import { chooseAura, chooseShip, forgetForTests } from "../remembered"
import { SHIP_IDS } from "../ships/catalog"
import type { Bell } from "../shots/shots"
import type { ShipSound } from "../sound/ship-sound"
import { clearance, type Box } from "./calm-spot"
import type { ShipTarget } from "./dwell"
import { createAround } from "./around"
import { createPilot, type Pilot, type PilotOptions, type ShipView } from "./pilot"

const SKY: ShipView = { id: "sky", kind: "sky", covered: false }
const PLACE: ShipView = { id: "place now", kind: "place", star: "now", covered: false }
const ENTRY: ShipView = { id: "entry now/foco", kind: "entry", star: "now", covered: false }

let stage: HTMLElement
let host: HTMLElement
let mover: HTMLElement
let page: HTMLElement
/** Where the rocks and the discs are drawn. */
let far: HTMLElement
let discs: HTMLElement
let pilot: Pilot | null
let pan: ReturnType<typeof createSkyPan>
let engine: ShipEngine
/** The visitor turned on that the mouse leads. */
let follows: boolean
let sky: { part: Mock<() => { x: number; y: number }[]>; rang: Mock<(bell: Bell) => void> }
let calls: { onNear: Mock<PilotOptions["onNear"]>; onEntered: Mock<PilotOptions["onEntered"]>; onLetGo: Mock<() => void> }
let sound: ReturnType<typeof fakeSound>
let size = { width: 1440, height: 900 }
/** Where the sky's zoom takes a point of it. */
let zoomed: (at: { x: number; y: number }) => { x: number; y: number }
const BAY = { x: 720, y: 330, size: 320 }

const fakeSound = () =>
  ({ start: vi.fn(), update: vi.fn(), play: vi.fn(), ring: vi.fn(), choose: vi.fn(), hush: vi.fn(), stop: vi.fn(), dispose: vi.fn() }) satisfies ShipSound

/** jsdom lays nothing out: every element says where it is in `data-at="left,top,width,height"`. */
const rectOf = (el: HTMLElement) => {
  const [left, top, width, height] = (el.dataset.at ?? "0,0,0,0").split(",").map(Number) as [number, number, number, number]
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] })
  size = { width: 1440, height: 900 }
  follows = false
  zoomed = (at) => at
  localStorage.clear()
  forgetForTests()
  sky = { part: vi.fn(() => []), rang: vi.fn() }
  stage = document.createElement("main")
  page = document.createElement("div")
  const ui = document.createElement("div")
  ui.dataset.shipUi = ""
  host = document.createElement("div")
  mover = document.createElement("div")
  mover.append(document.createElement("button"))
  far = document.createElement("div")
  discs = document.createElement("div")
  ui.append(discs, host, mover)
  stage.append(far, page, ui)
  document.body.append(stage)
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return rectOf(this)
  })
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => size.width)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => size.height)
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true })
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ctx) as never)
  pan = createSkyPan()
  sound = fakeSound()
  calls = { onNear: vi.fn(), onEntered: vi.fn(), onLetGo: vi.fn(() => pilot?.release()) }
  pilot = null
})
afterEach(() => {
  pilot?.dispose()
  stage.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const STARS = { stories: [302, 288], writing: [821, 189], projects: [1080, 495], now: [562, 639] } as Record<string, [number, number]>
const NAMES: Record<string, string> = { stories: "Historias", writing: "Escritos", projects: "Proyectos", now: "Ahora" }
function start(over: Partial<PilotOptions> = {}) {
  pan.resize(size)
  page.innerHTML = Object.entries(STARS)
    .map(([id, [x, y]]) => `<button data-cursor-id="${id}" data-cursor-label="${NAMES[id]}" data-at="${x - 24},${y - 24},48,48">${id}</button>`)
    .join("")
  pilot = createPilot({
    stage, host, mover, create: (...a) => (engine = createShip(...a)), view: SKY, reduced: false, slow: false, sound, followsMouse: () => follows,
    sky: {
      pan,
      drawn: () => [],
      bells: () => Object.entries(STARS).map(([id, [x, y]]) => ({ id, x: x + pan.offset().x, y: y + pan.offset().y, radius: 22 })),
      ...sky,
      zoomed: (at) => zoomed(at),
      far: () => far,
      keepOut: () => [],
      targets: () =>
        Object.entries(STARS).map(([id, [x, y]]) => {
          const at = { x: x + pan.offset().x, y: y + pan.offset().y }
          return { id, kind: "star" as const, box: { left: at.x, right: at.x, top: at.y, bottom: at.y }, wake: 120, core: 34 }
        }),
    },
    ...calls,
    ...over,
  })
  return pilot
}
const run = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000)
const at = () => {
  const [, x, y] = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(mover.style.transform)!
  return { x: Number(x), y: Number(y) }
}
const boxes = (): Box[] => [...page.querySelectorAll<HTMLElement>("[data-at]")].map((el) => rectOf(el))
const shown = () => host.querySelector<HTMLElement>("[data-part=ship]")!.style.visibility === "visible"
/** Where the ship is drawn: its canvas is centred on it. */
const picture = () => {
  const { style } = host.querySelector<HTMLElement>("[data-part=ship]")!
  const [, x, y] = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(style.transform)!
  return { x: Number(x) + parseFloat(style.width) / 2, y: Number(y) + parseFloat(style.height) / 2 }
}
/** Lets time go by until something is true. */
async function until(what: () => boolean, seconds = 10) {
  for (let i = 0; i < seconds * 20 && !what(); i++) await run(0.05)
  expect(what()).toBe(true)
}
/** The mouse, for who turned on that it leads the ship. */
const point = (x: number, y: number) => {
  follows = true
  stage.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse", bubbles: true }))
}
const key = (code: string, type = "keydown", mods: KeyboardEventInit = {}) =>
  document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true, ...mods }))
const CTRL = { ctrlKey: true }
/** A finger, on whatever is told or on the sky. */
const finger = (type: string, x: number, y: number, { id = 7, on = stage as Element } = {}) =>
  on.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerType: "touch", pointerId: id, bubbles: true, cancelable: true }))
/** Puts a finger down and moves it that way: the ship is sent there until it is lifted. */
const push = (dx: number, dy: number, at = { x: 200, y: 600 }) => {
  finger("pointerdown", at.x, at.y)
  finger("pointermove", at.x + dx, at.y + dy)
}
const lift = () => finger("pointerup", 200, 600)
const RADIUS = 54

describe("the ship at rest", () => {
  it("comes in from an edge to a free place, and then asks for no frames at all", async () => {
    start()
    expect(shown()).toBe(false)
    await run(8)
    expect(shown()).toBe(true)
    expect(clearance(at(), boxes())).toBeGreaterThan(RADIUS)
    const frames = vi.spyOn(window, "requestAnimationFrame")
    await run(5)
    expect(frames).not.toHaveBeenCalled()
    expect("afloat" in host.dataset).toBe(true)
  })

  it.each([[1440, 900], [390, 844]])("never swings off the screen on its way, at %i x %i", async (width, height) => {
    size = { width, height }
    start()
    await run(12)
    let far = 0
    for (let k = 0; k < 6; k++) {
      // Something comes up right where it is, and all around is free.
      const { x, y } = at()
      page.innerHTML = `<p data-at="${x - 60},${y - 40},120,80">x</p>`
      for (let i = 0; i < 90; i++) {
        await run(0.1)
        if (shown()) far = Math.max(far, 20 - at().x, at().x - width + 20, 20 - at().y, at().y - height + 20)
      }
    }
    expect(far).toBeLessThanOrEqual(2)
  })

  it("stays put while its place is free, and moves away when something arrives there, round the rest", async () => {
    start()
    await run(8)
    const before = at()
    await run(10)
    expect(at()).toEqual(before)
    page.insertAdjacentHTML("beforeend", `<p data-at="${before.x - 90},${before.y - 40},180,80">Un aviso</p>`)
    await run(10)
    expect(clearance(at(), boxes())).toBeGreaterThan(RADIUS)
  })

  it.each([[1440, 900], [1024, 768], [390, 844], [360, 640]])("on %i x %i never touches anything, whatever screen comes next", async (width, height) => {
    size = { width, height }
    start()
    const chance = createChance(width)
    let looked = 0
    for (let screen = 0; screen < 12; screen++) {
      const things = Array.from({ length: 4 + Math.floor(chance() * 9) }, () => {
        const [w, h] = [44 + chance() * width * 0.3, 16 + chance() * 60]
        return `<p data-at="${chance() * (width - w)},${chance() * (height - h)},${w},${h}">x</p>`
      })
      page.innerHTML = things.join("")
      pilot!.setView({ id: `place ${screen}`, kind: "place", covered: false })
      await run(12)
      if (!shown() || "away" in mover.dataset) continue
      looked++
      expect(clearance(at(), boxes()), `screen ${screen}`).toBeGreaterThanOrEqual(22)
      expect(at().x).toBeGreaterThan(20)
      expect(at().x).toBeLessThan(width - 20)
    }
    expect(looked).toBeGreaterThan(8)
  })

  it("goes away when there is no room, and its button still answers the keyboard", async () => {
    start()
    await run(6)
    page.innerHTML = `<p data-at="0,0,1440,900">Todo ocupado</p>`
    await run(2)
    expect(shown()).toBe(false)
    expect("away" in mover.dataset).toBe(true)
    mover.querySelector("button")!.focus()
    expect(shown()).toBe(true)
    page.innerHTML = ""
    await run(6)
    expect(shown()).toBe(true)
    expect("away" in mover.dataset).toBe(false)
  })

  it("never flies over a text to get to the other side of it: it goes out and comes in from the edge", async () => {
    start({ view: ENTRY })
    page.innerHTML = `<p data-at="400,0,640,900">Un texto</p><p data-at="0,0,300,900">Otro</p>`
    await run(8)
    expect(at().x).toBeGreaterThan(1040 + RADIUS)
    page.innerHTML = `<p data-at="400,0,640,900">Un texto</p><p data-at="1100,0,340,900">Otro</p>`
    for (let i = 0; i < 80; i++) {
      await run(0.1)
      if (shown() && i > 8) expect(at().x < 400 - 22 || at().x > 1040 + 22, `at ${at().x}`).toBe(true)
    }
    expect(at().x).toBeLessThan(400 - RADIUS)
  })

  it("fits in the bar over a text that fills a phone, clear of it, and can be pressed there", async () => {
    size = { width: 390, height: 844 }
    start({ view: ENTRY })
    page.innerHTML = `<div data-ship-back data-at="12,5,120,48"><button data-at="12,5,120,48">Historias</button></div><p data-at="24,53,342,791">Un texto</p>`
    await run(10)
    expect(shown()).toBe(true)
    expect(clearance(at(), boxes())).toBeGreaterThanOrEqual(22)
    expect("covered" in mover.dataset).toBe(false)
  })

  it("does not float while someone reads", async () => {
    start({ view: ENTRY })
    page.innerHTML = `<p data-at="400,100,640,700">Un texto</p>`
    await run(10)
    expect(shown()).toBe(true)
    expect("afloat" in host.dataset).toBe(false)
    expect(at().x < 400 - RADIUS || at().x > 1040 + RADIUS).toBe(true)
  })

  it("with less motion is simply there, with no way in and no floating", async () => {
    start({ reduced: true })
    await run(0.2)
    const there = at()
    expect(shown()).toBe(true)
    expect(clearance(there, boxes())).toBeGreaterThan(RADIUS)
    await run(3)
    expect(at()).toEqual(there)
    expect("afloat" in host.dataset).toBe(false)
  })

  describe("where the menu was written before it came", () => {
    const START = { x: 1100, y: 700 }
    const waits = () => "arriving" in mover.dataset

    it("goes there, and the button waits in that place until it is", async () => {
      start({ start: START })
      expect(at()).toEqual(START)
      for (let i = 0; i < 200 && waits(); i++) {
        expect(at()).toEqual(START)
        expect("covered" in mover.dataset).toBe(false)
        await run(0.05)
      }
      expect(shown()).toBe(true)
      expect(waits()).toBe(false)
      // The word leaves before the ship is on it; the button is still there.
      expect(at()).toEqual(START)
      for (let i = 0; i < 120; i++) {
        await run(0.05)
        expect(Math.hypot(at().x - START.x, at().y - START.y)).toBeLessThanOrEqual(11)
      }
      expect(Math.hypot(at().x - START.x, at().y - START.y)).toBeLessThan(11)
    })

    it("the cabin opens before it had come in or on its way: the ship comes from there", async () => {
      start({ start: START })
      pilot!.cabin(BAY)
      expect(at()).toEqual(START)
      expect(shown()).toBe(true)
      expect(waits()).toBe(false)
      pilot!.dispose()
      start({ start: START })
      await run(0.2)
      expect(waits()).toBe(true)
      pilot!.cabin(BAY)
      await run(1)
      expect(Math.hypot(picture().x - BAY.x, picture().y - BAY.y)).toBeLessThan(2)
      expect(waits()).toBe(false)
    })

    it("can be taken there at once, and looks for another place if that one is taken", async () => {
      start({ start: START })
      await run(0.2)
      expect(pilot!.take()).toBe(true)
      expect(at()).toEqual(START)
      expect(waits()).toBe(false)
      pilot!.dispose()
      start({ start: { x: 562, y: 639 } })
      await run(8)
      expect(clearance(at(), boxes())).toBeGreaterThan(RADIUS)
      expect(waits()).toBe(false)
    })
  })

  describe("in its cabin", () => {
    it("comes close and stays, whatever is under it, and goes back to its place when it closes", async () => {
      start()
      await run(8)
      const before = at()
      pilot!.cabin(BAY)
      await run(1)
      expect(Math.hypot(picture().x - BAY.x, picture().y - BAY.y)).toBeLessThan(2)
      expect("afloat" in host.dataset).toBe(false)
      page.insertAdjacentHTML("beforeend", `<div role="dialog" data-ship-cabin data-at="0,0,1440,900"></div>`)
      await run(5)
      expect(shown()).toBe(true)
      expect(Math.hypot(picture().x - BAY.x, picture().y - BAY.y)).toBeLessThan(2)
      page.querySelector("[data-ship-cabin]")!.remove()
      pilot!.cabin(null)
      await run(1)
      expect(Math.hypot(picture().x - before.x, picture().y - before.y)).toBeLessThan(4)
      expect(at()).toEqual(before)
    })

    it("taken from there, it flies from there", async () => {
      start()
      await run(8)
      pilot!.cabin(BAY)
      await run(1)
      expect(pilot!.take()).toBe(true)
      expect(Math.hypot(at().x - BAY.x, at().y - BAY.y)).toBeLessThan(2)
    })

    it.each([[1440, 900], [390, 844]])("taken from over a star or its name, it lands beside it without a jump, at %i x %i", async (width, height) => {
      size = { width, height }
      start()
      page.innerHTML = `<button data-cursor-id="writing" data-at="${width / 2 - 24},${height * 0.21 - 24},120,48">Escritos</button>`
      await run(8)
      const [x, y] = [width / 2, height * 0.21]
      pilot!.cabin({ ...BAY, x, y })
      await run(1)
      expect(pilot!.take()).toBe(true)
      expect(Math.hypot(picture().x - x, picture().y - y)).toBeLessThan(4)
      expect(clearance(at(), boxes())).toBeGreaterThan(width < 700 ? 38 : RADIUS)
      expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(260)
      await run(1)
      expect(Math.hypot(picture().x - at().x, picture().y - at().y)).toBeLessThan(2)
    })

    it("does not go into what was behind", async () => {
      start()
      await run(8)
      const [x, y] = STARS.writing!
      pilot!.cabin({ ...BAY, x, y })
      await run(1)
      expect(pilot!.take()).toBe(true)
      await run(3)
      expect(calls.onEntered).not.toHaveBeenCalled()
      key("KeyW")
      await run(0.8)
      key("KeyW", "keyup")
      expect(Math.hypot(at().x - x, at().y - y)).toBeGreaterThan(60)
    })

    it("hidden for lack of room, it comes out for it, and hides again after", async () => {
      start()
      await run(6)
      page.innerHTML = `<p data-at="0,0,1440,900">Todo ocupado</p>`
      await run(2)
      expect(shown()).toBe(false)
      pilot!.cabin(BAY)
      await run(1)
      expect(shown()).toBe(true)
      pilot!.cabin(null)
      await run(3)
      expect(shown()).toBe(false)
    })

    it("another screen takes it back to what it does there", async () => {
      start()
      await run(8)
      pilot!.cabin(BAY)
      await run(1)
      pilot!.setView(PLACE)
      page.innerHTML = `<p data-at="600,200,240,260">Un texto</p>`
      await run(6)
      expect(clearance(picture(), boxes())).toBeGreaterThan(RADIUS)
    })
  })

  it("another trail reaches the ship, and moves nothing", async () => {
    start()
    await run(4)
    const before = at()
    const trail = vi.spyOn(engine!, "setTrail")
    pilot!.setTrail("fuego")
    expect(trail.mock.calls).toEqual([["fuego"]])
    expect(at()).toEqual(before)
  })

  it("with an aura it asks for more room, and where there is none it goes without", async () => {
    chooseAura("orbita")
    start()
    await run(10)
    const aura = () => host.querySelector("[data-part=aura]")
    expect(clearance(at(), boxes())).toBeGreaterThan(96 * 0.75)
    expect(aura()).not.toBeNull()
    const { x, y } = at()
    page.innerHTML = [
      [0, 0, 1440, y - 60], [0, y + 60, 1440, 900 - y - 60], [0, 0, x - 60, 900], [x + 60, 0, 1440 - x - 60, 900],
    ].map((b) => `<p data-at="${b}">x</p>`).join("")
    await run(4)
    expect(shown()).toBe(true)
    expect(aura()).toBeNull()
  })
})

describe("a visitor who comes to the ship", () => {
  const hover = (x: number, y: number) => stage.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse", bubbles: true }))
  /** Sets it off across the screen, by putting something where it is. */
  async function drifting() {
    start()
    await run(8)
    const { x, y } = at()
    page.innerHTML = `<p data-at="${x - 200},${y - 200},260,260">Un aviso</p>`
    await run(0.4)
    page.innerHTML = ""
    await until(() => engine.frame.speed > 60)
    await run(0.3)
  }

  it("finds it waiting: drifting, it stops as the pointer comes near, turns a little to it, and goes on when it leaves", async () => {
    await drifting()
    const nose = engine.frame.angle
    const before = at()
    hover(before.x + 130, before.y + 20)
    await run(0.7)
    const stopped = at()
    expect(engine.frame.speed).toBeLessThan(2)
    expect(Math.hypot(stopped.x - before.x, stopped.y - before.y)).toBeLessThan(70)
    await run(1.5)
    expect(Math.hypot(at().x - stopped.x, at().y - stopped.y)).toBeLessThan(3)
    const turned = Math.abs(shortest(nose, engine.frame.angle))
    expect(turned).toBeLessThan(0.65)
    hover(10, 10)
    await until(() => engine.frame.speed > 30 || clearance(at(), boxes()) > RADIUS, 4)
  })

  it("at rest it turns to it too, asks for no frames once it has, and is alone again after", async () => {
    start()
    await run(8)
    const { x, y } = at()
    const nose = engine.frame.angle
    const side = nose + Math.PI / 2
    hover(x + Math.cos(side) * 120, y + Math.sin(side) * 120)
    await run(1.5)
    expect(shortest(nose, engine.frame.angle)).toBeGreaterThan(0.3)
    expect(shortest(nose, engine.frame.angle)).toBeLessThan(0.6)
    expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(2)
    const frames = vi.spyOn(window, "requestAnimationFrame")
    await run(2)
    expect(frames).not.toHaveBeenCalled()
  })

  it("a pointer that stays there and does nothing does not keep it from going", async () => {
    await drifting()
    const { x, y } = at()
    hover(x + 140, y)
    await run(1)
    expect(engine.frame.speed).toBeLessThan(2)
    page.innerHTML = `<p data-at="${at().x - 40},${at().y - 40},80,80">x</p>`
    await run(8)
    expect(clearance(at(), boxes())).toBeGreaterThan(RADIUS)
  })

  it("is pressed on all of its shape and a margin, at every size, and the target goes with it on every frame", async () => {
    for (const [width, height, length] of [[1440, 900, 96], [390, 844, 68]] as const) {
      size = { width, height }
      start()
      await run(8)
      expect(parseFloat(mover.style.getPropertyValue("--ship-hit"))).toBeGreaterThanOrEqual(length * 1.12 + 12)
      pilot!.dispose()
    }
    size = { width: 1440, height: 900 }
    await drifting()
    for (let i = 0; i < 20; i++) {
      await run(0.017)
      expect(Math.hypot(picture().x - at().x, picture().y - at().y)).toBeLessThan(1.6)
    }
  })

  it("gives way to what it is over: a press there is for the star", async () => {
    start()
    await run(8)
    const { x, y } = at()
    const star = page.querySelector<HTMLElement>("[data-cursor-id=now]")!
    let under: Element[] = [mover.firstElementChild!, star]
    document.elementsFromPoint = () => under
    hover(x + 20, y)
    expect("yields" in mover.dataset).toBe(true)
    under = [mover.firstElementChild!, page]
    hover(x + 10, y)
    expect("yields" in mover.dataset).toBe(false)
    Reflect.deleteProperty(document, "elementsFromPoint")
  })

  it("a finger down on it while it drifts stops it under the finger", async () => {
    await drifting()
    const before = at()
    mover.querySelector("button")!.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }))
    await run(0.12)
    expect(Math.hypot(at().x - before.x, at().y - before.y)).toBeLessThan(24)
  })
})

const board = async (view = SKY) => {
  start({ view })
  await run(8)
  pilot!.take()
}
/** Someone who looks and presses keys every 120 ms, as a person does. Returns the seconds it took, or Infinity. */
async function play(to: () => { x: number; y: number }, there: () => boolean, { enter = false, seconds = 8 } = {}) {
  const down = new Set<string>()
  const hold = (wanted: readonly string[]) => {
    for (const code of [...down].filter((code) => !wanted.includes(code))) {
      key(code, "keyup")
      down.delete(code)
    }
    for (const code of wanted.filter((code) => !down.has(code))) {
      key(code)
      down.add(code)
    }
  }
  let turning = false
  for (let t = 0; t < seconds; t += 0.12) {
    const { x, y } = to()
    const { frame } = engine
    const distance = Math.hypot(x - frame.x, y - frame.y)
    const off = shortest(frame.angle, Math.atan2(y - frame.y, x - frame.x))
    const wanted: string[] = []
    // Beside it, they let go of everything, or press Enter.
    if (distance > 58) {
      turning = Math.abs(off) > (turning ? 0.3 : 0.16)
      if (turning) wanted.push(off > 0 ? "KeyD" : "KeyA")
      if (Math.abs(off) < 0.7 && distance > frame.speed * 0.3 + 50) wanted.push("KeyW")
      else if (frame.speed > 160 && distance < frame.speed * 0.3) wanted.push("KeyS")
    } else if (enter) key("Enter")
    hold(wanted)
    await run(0.12)
    if (there()) {
      hold([])
      return t + 0.12
    }
  }
  hold([])
  return Infinity
}

describe.each(SHIP_IDS)("someone flying %s with the keys", (id) => {
  it.each([["by staying", false], ["with Enter", true]])("gets to every star and into it within 8 s, %s", async (_how, enter) => {
    chooseShip(id)
    for (const [star, place] of Object.entries(STARS)) {
      await board()
      const opened = vi.fn()
      page.querySelector(`[data-cursor-id=${star}]`)!.addEventListener("click", opened)
      const took = await play(() => ({ x: place[0] + pan.offset().x, y: place[1] + pan.offset().y }), () => opened.mock.calls.length > 0, { enter })
      expect(took, star).toBeLessThan(8)
      expect(opened).toHaveBeenCalledTimes(1)
      pilot!.dispose()
    }
  })
})

describe("the ship in flight", () => {
  it("says whether a hand or the keys lead it: only the keys need a mark for the focus", async () => {
    await board()
    point(700, 450)
    expect(stage.dataset.piloting).toBe("pointer")
    key("ArrowUp")
    expect(stage.dataset.piloting).toBe("keys")
    key("ArrowUp", "keyup")
    point(710, 450)
    expect(stage.dataset.piloting).toBe("pointer")
  })

  it("flies only once the visitor has it: until then the pointer and the keys are not its own", async () => {
    start()
    await run(8)
    const before = at()
    point(700, 450)
    expect(key("ArrowUp")).toBe(true)
    await run(2)
    expect(at()).toEqual(before)
    expect(stage.dataset.piloting).toBeUndefined()
    pilot!.take()
    expect(stage.dataset.piloting).toBe("")
    expect(sound.start).toHaveBeenCalledTimes(1)
    point(700, 450)
    await run(4)
    expect(Math.hypot(at().x - 700, at().y - 450)).toBeLessThan(45)
    key("Escape")
    expect(calls.onLetGo).toHaveBeenCalledTimes(1)
    expect(stage.dataset.piloting).toBeUndefined()
  })

  it("wakes a star, goes into it by staying, and comes out of it when the visitor is back", async () => {
    await board()
    const opened = vi.fn()
    page.querySelector("[data-cursor-id=now]")!.addEventListener("click", opened)
    point(...STARS.now!)
    await until(() => calls.onNear.mock.lastCall?.[0] === "now")
    await until(() => opened.mock.calls.length > 0)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(calls.onEntered.mock.calls).toEqual([["star"]])
    page.innerHTML = `<div data-ship-back><button>Universo</button><i data-ship-portal data-at="150,28,48,48"></i></div>
      <button data-ship-entry="0" data-at="48,130,500,72">Foco</button>`
    pilot!.setView(PLACE)
    await run(1.2)
    expect(shown()).toBe(true)
    expect(calls.onNear).toHaveBeenLastCalledWith(null, null)
    // Nothing is entered by coming out on it: the visitor has not steered yet.
    await run(3)
    expect(calls.onEntered).toHaveBeenCalledTimes(1)

    const back = vi.fn()
    page.querySelector("[data-ship-back] button")!.addEventListener("click", back)
    point(174, 52)
    await until(() => back.mock.calls.length > 0)
    expect(back).toHaveBeenCalledTimes(1)
    expect(calls.onEntered).toHaveBeenLastCalledWith("portal")
    pilot!.setView(SKY)
    await run(1)
    const [x, y] = STARS.now!
    expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(260)
    expect(calls.onEntered).toHaveBeenCalledTimes(2)
  })

  it("never goes in by crossing over", async () => {
    await board()
    point(300, 189)
    await run(5)
    point(1380, 189)
    await run(5)
    expect(calls.onNear).toHaveBeenCalledWith("writing", "Escritos")
    // Nor slowly, on the way to a place just past it.
    point(562, 720)
    await run(6)
    point(562, 560)
    await run(6)
    expect(calls.onNear).toHaveBeenCalledWith("now", "Ahora")
    expect(calls.onEntered).not.toHaveBeenCalled()
  })

  it("crossing over with the keys never goes in, and letting go beside one does", async () => {
    await board()
    // Over the star of Escritos and out the other side, all the way with the push held.
    engine.place(560, 189, 0)
    key("KeyW")
    await run(2)
    key("KeyW", "keyup")
    expect(calls.onNear).toHaveBeenCalledWith("writing", "Escritos")
    expect(calls.onEntered).not.toHaveBeenCalled()
    pan.follow({ x: 0, y: 0 })
    engine.place(880, 189, Math.PI)
    key("KeyW")
    await run(0.15)
    key("KeyW", "keyup")
    await run(2)
    expect(calls.onEntered.mock.calls).toEqual([["star"]])
  })

  it("comes apart beside a star, more the longer it stays, and is whole again if it leaves", async () => {
    await board()
    // As near as it ever parks by itself, nothing takes it.
    engine.place(821 + 74, 189, Math.PI)
    await run(3)
    expect(calls.onEntered).not.toHaveBeenCalled()
    const beside = engine.frame.loose
    expect(beside).toBeGreaterThan(0)
    engine.place(821 + 50, 189, Math.PI)
    let most = 0
    for (let i = 0; i < 40 && calls.onEntered.mock.calls.length === 0; i++) {
      await run(0.02)
      most = Math.max(most, engine.frame.loose)
    }
    expect(most).toBeGreaterThan(beside * 2)
    pilot!.dispose()
    calls.onEntered.mockClear()
    await board()
    engine.place(821 + 50, 189, 0)
    await run(0.1)
    expect(engine.frame.loose).toBeGreaterThan(0)
    key("KeyW")
    await run(1.2)
    key("KeyW", "keyup")
    expect(engine.frame.loose).toBe(0)
    expect(calls.onEntered).not.toHaveBeenCalled()
  })

  it("goes on flying with the key that was held through the crossing, and is not taken again by what it came out of", async () => {
    await board()
    page.innerHTML = ""
    key("KeyW")
    pilot!.setView({ ...PLACE })
    await run(1.05)
    const { x, y } = engine.frame
    await run(0.4)
    expect(Math.hypot(engine.frame.x - x, engine.frame.y - y)).toBeGreaterThan(50)
    key("KeyW", "keyup")
    await run(3)
    expect(engine.frame.speed).toBe(0)
    pilot!.setView(SKY)
    await run(6)
    expect(calls.onEntered).not.toHaveBeenCalled()
  })

  it("the mouse does nothing to it, nor are the sky's own presses taken, unless it leads", async () => {
    await board()
    expect("led" in stage.dataset).toBe(false)
    const before = at()
    stage.dispatchEvent(new PointerEvent("pointermove", { clientX: 700, clientY: 450, pointerType: "mouse", bubbles: true }))
    await run(2)
    expect(at()).toEqual(before)
    pilot!.release()
    follows = true
    pilot!.take()
    expect("led" in stage.dataset).toBe(true)
    pilot!.release()
    expect("led" in stage.dataset).toBe(false)
  })

  describe("given to a visitor who did not ask for it", () => {
    it("takes no focus, and goes into nothing it happens to be on until they steer", async () => {
      start()
      await run(8)
      const focused = page.querySelector<HTMLElement>("[data-cursor-id=stories]")!
      focused.focus()
      expect(pilot!.take(true)).toBe(true)
      expect(document.activeElement).toBe(focused)
      expect(stage.dataset.piloting).toBe("")
      focused.blur()
      engine.place(821 + 20, 189, 0)
      await run(4)
      expect(calls.onEntered).not.toHaveBeenCalled()
      key("KeyD")
      await run(0.1)
      key("KeyD", "keyup")
      await until(() => calls.onEntered.mock.calls.length > 0)
    })

    it("taken on its way somewhere it moves no sky: that goes only with a flight they steer", async () => {
      start()
      await run(8)
      const { x, y } = at()
      page.innerHTML = `<p data-at="${x - 200},${y - 200},260,260">Un aviso</p>`
      await until(() => engine.frame.speed > 60)
      page.innerHTML = ""
      await until(() => pilot!.take(true), 4)
      expect(engine.frame.speed).toBeGreaterThan(20)
      await run(3)
      expect(pan.offset()).toEqual({ x: 0, y: 0 })
      key("KeyW")
      await run(3)
      expect(Math.hypot(pan.offset().x, pan.offset().y)).toBeGreaterThan(100)
    })

    it("waits while it is over something, which it is leaving", async () => {
      start()
      await run(8)
      const { x, y } = at()
      page.innerHTML = `<p data-at="${x - 40},${y - 20},80,40">Un nombre</p>`
      expect(pilot!.take(true)).toBe(false)
      expect(stage.dataset.piloting).toBeUndefined()
      await until(() => pilot!.take(true), 8)
      expect(clearance(at(), boxes())).toBeGreaterThan(40)
      // Whoever asks for it has it wherever it is.
      pilot!.release()
      page.innerHTML = `<p data-at="${at().x - 40},${at().y - 20},80,40">Un nombre</p>`
      expect(pilot!.take()).toBe(true)
    })

    it("left alone it rests where it is, and asks for no frames", async () => {
      start()
      await run(8)
      const { x, y } = at()
      pilot!.take(true)
      await run(2)
      const frames = vi.spyOn(window, "requestAnimationFrame")
      await run(60)
      expect(frames).not.toHaveBeenCalled()
      expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(2)
    })
  })

  it("over a star in the sky, a press there is for the star; inside a place it is the ship's", async () => {
    await board()
    const { x, y } = at()
    const star = page.querySelector<HTMLElement>("[data-cursor-id=now]")!
    let under: Element[] = [mover.firstElementChild!, star]
    document.elementsFromPoint = () => under
    const hover = () => stage.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse", bubbles: true }))
    hover()
    expect("yields" in mover.dataset).toBe(true)
    // The ship went on, and the mouse has not moved.
    under = [mover.firstElementChild!, page]
    await run(0.4)
    expect("yields" in mover.dataset).toBe(false)
    under = [mover.firstElementChild!, star]
    await run(0.4)
    expect("yields" in mover.dataset).toBe(true)
    pilot!.setView(PLACE)
    await run(2)
    expect("yields" in mover.dataset).toBe(false)
    Reflect.deleteProperty(document, "elementsFromPoint")
  })

  it("says how it flies and what the hand asks, on every frame of it and at no other time", async () => {
    const onFlight = vi.fn<NonNullable<PilotOptions["onFlight"]>>()
    start({ onFlight })
    await run(8)
    expect(onFlight).not.toHaveBeenCalled()
    pilot!.take()
    key("KeyW")
    await run(0.5)
    const [frame, helm] = onFlight.mock.lastCall!
    expect(frame.speed).toBeGreaterThan(50)
    expect(helm).toEqual({ thrust: 1, turn: 0 })
    pilot!.release()
    onFlight.mockClear()
    await run(1)
    expect(onFlight).not.toHaveBeenCalled()
  })

  it("goes into the star the visitor pressed, wherever it was", async () => {
    await board()
    const enter = vi.spyOn(engine, "enter")
    pilot!.setView({ ...PLACE, id: "place projects", star: "projects" })
    const pole = enter.mock.calls[0][0] as () => { x: number; y: number }
    expect(pole()).toEqual({ x: 1080, y: 495 })
    // The sky zooms into the star meanwhile: it goes where that is on the screen now.
    zoomed = ({ x, y }) => ({ x: x + 18, y: y - 4 })
    expect(pole()).toEqual({ x: 1098, y: 491 })
    await run(2)
  })

  it("comes out of the star where the sky, still zooming back, has it", async () => {
    await board({ ...PLACE })
    const leave = vi.spyOn(engine, "leave")
    zoomed = ({ x, y }) => ({ x: x * 1.5, y })
    pilot!.setView(SKY)
    await run(0.6)
    const pole = leave.mock.calls[0][0] as () => { x: number; y: number }
    expect(pole()).toEqual({ x: 843, y: 639 })
    zoomed = (at) => at
    expect(pole()).toEqual({ x: 562, y: 639 })
    await run(1)
  })

  describe("shooting", () => {
    const shots = () => sound.play.mock.calls.filter(([name]) => name === "shot").length

    it("rings a star and stirs the sky, and opens nothing", async () => {
      await board()
      const pressed = vi.fn()
      stage.addEventListener("click", pressed)
      engine.place(560, 189, 0)
      key("Space")
      key("Space", "keyup")
      await run(1)
      expect(shots()).toBe(1)
      expect(sky.part).toHaveBeenCalledTimes(1)
      expect(sky.rang.mock.calls.map(([bell]) => bell.id)).toEqual(["writing"])
      expect(sound.ring).toHaveBeenCalledTimes(1)
      expect(pressed).not.toHaveBeenCalled()
      expect(calls.onEntered).not.toHaveBeenCalled()
      expect(page.querySelectorAll("button")).toHaveLength(4)
    })

    it.each(["a finger's taps", "space"])("pushed onto a star by its own shots, with %s, it does not go in until it is steered", async (by) => {
      await board()
      // Right under the star, nose down: every shot sends it up, to the star.
      engine.place(821, 320, Math.PI / 2)
      const away = () => Math.hypot(engine.frame.x - 821 - pan.offset().x, engine.frame.y - 189 - pan.offset().y)
      let nearest = Infinity
      for (let i = 0; i < 40; i++) {
        if (by === "space") {
          key("Space")
          key("Space", "keyup")
        } else {
          finger("pointerdown", 821, 860)
          finger("pointerup", 821, 860)
        }
        await run(0.3)
        nearest = Math.min(nearest, away())
      }
      expect(shots()).toBeGreaterThan(20)
      expect(nearest).toBeLessThan(34)
      await run(2)
      expect(calls.onEntered).not.toHaveBeenCalled()
      // Steered, it is a choice again.
      engine.place(821 + pan.offset().x, 240 + pan.offset().y, -Math.PI / 2)
      key("ArrowUp")
      await run(0.12)
      key("ArrowUp", "keyup")
      await run(4)
      expect(calls.onEntered).toHaveBeenCalledWith("star")
    })

    it("inside a place it is the portal that rings, and the sky behind is left alone", async () => {
      await board(PLACE)
      page.innerHTML = `<div data-ship-back><button>Universo</button><i data-ship-portal data-at="150,28,48,48"></i></div>`
      const back = vi.fn()
      page.querySelector("button")!.addEventListener("click", back)
      await run(0.5)
      engine.place(420, 52, Math.PI)
      key("Space")
      key("Space", "keyup")
      await run(1)
      expect(sound.ring).toHaveBeenCalledTimes(1)
      expect(sky.part).not.toHaveBeenCalled()
      expect(sky.rang).not.toHaveBeenCalled()
      expect(back).not.toHaveBeenCalled()
    })

    it("stops under a dialog, although the key is still down", async () => {
      await board()
      key("Space")
      await run(1)
      expect(shots()).toBeGreaterThan(2)
      const dialog = document.createElement("div")
      dialog.setAttribute("role", "dialog")
      dialog.dataset.at = "600,300,240,240"
      stage.append(dialog)
      await run(0.4)
      const before = shots()
      await run(2)
      expect(shots()).toBe(before)
      key("Space", "keyup")
      dialog.remove()
      await run(1)
      expect(shots()).toBe(before)
    })

    it("a finger's tap on the empty sky shoots there, and it asks for no frames after", async () => {
      await board()
      engine.place(700, 700, 0)
      const touch = (type: string) => stage.dispatchEvent(new PointerEvent(type, { clientX: 700, clientY: 300, pointerType: "touch", pointerId: 3, bubbles: true }))
      touch("pointerdown")
      await run(0.06)
      touch("pointerup")
      await run(0.4)
      expect(shots()).toBe(1)
      expect(Math.hypot(engine.frame.x - 700, engine.frame.y - 700)).toBeLessThan(40)
      await run(5)
      const frames = vi.spyOn(window, "requestAnimationFrame")
      await run(2)
      expect(frames).not.toHaveBeenCalled()
    })
  })

  it("lights the entry under it, and Enter opens it at once", async () => {
    await board(PLACE)
    page.innerHTML = `<button data-ship-entry="0" data-at="48,130,500,72">Uno</button><button data-ship-entry="1" data-at="48,206,500,72">Dos</button>`
    const opened = vi.fn()
    page.querySelector("[data-ship-entry='1']")!.addEventListener("click", opened)
    point(400, 240)
    const lit = () => [...page.querySelectorAll("[data-near]")].map((el) => el.textContent)
    await until(() => lit().join() === "Dos")
    key("Enter")
    expect(opened).toHaveBeenCalledTimes(1)
    expect(calls.onEntered.mock.calls).toEqual([["entry"]])
  })

  it("led to an edge it holds there and takes the sky along, for as long as it is", async () => {
    await board()
    point(1430, 450)
    await run(6)
    expect(pan.offset().x).toBeLessThan(-900)
    pilot!.release()
    await run(1)
    const { x } = pan.offset()
    await run(6)
    expect(pan.offset().x).toBe(x)
  })

  it("flown on and on it never gets to an edge: the sky goes with it round and round, and stays where it is left", async () => {
    await board()
    engine.place(700, 420, 0)
    key("ArrowUp")
    for (let i = 0; i < 140; i++) {
      await run(0.1)
      expect(1440 - at().x).toBeGreaterThan(1440 * 0.3)
      expect(sound.play.mock.calls.some(([name]) => name === "bump")).toBe(false)
    }
    // More than a whole round of the world, with the mouse out of the window or not.
    document.documentElement.dispatchEvent(new MouseEvent("mouseleave"))
    expect(pan.offset().x).toBeLessThan(-3744)
    key("ArrowUp", "keyup")
    await run(3)
    const { x } = pan.offset()
    await run(3)
    expect(pan.offset().x).toBe(x)
    // Backwards, the view keeps the room behind it.
    key("KeyS")
    await until(() => pan.offset().x > x + 200)
    expect(at().x).toBeGreaterThan(1440 * 0.3)
    key("KeyS", "keyup")
  })

  it("says whether it could be taken: not while something covers it", async () => {
    start({ view: { ...SKY, covered: true } })
    await run(1)
    expect(pilot!.take()).toBe(false)
    expect(stage.dataset.piloting).toBeUndefined()
    pilot!.setView(SKY)
    expect(pilot!.take()).toBe(true)
  })

  it("waits under a dialog, and goes on when it closes", async () => {
    await board()
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    dialog.dataset.at = "600,300,240,240"
    stage.append(dialog)
    await run(3)
    const waiting = at()
    point(300, 700)
    await run(2)
    expect(at()).toEqual(waiting)
    dialog.remove()
    await run(0.5)
    point(300, 700)
    await run(4)
    expect(Math.hypot(at().x - 300, at().y - 700)).toBeLessThan(60)
  })

  it("does not open again the memory it has just come out of, while the camera goes back or after", async () => {
    await board({ id: "memories", kind: "memories", star: "memory-orb", covered: false })
    const orb = (magnetic: boolean) =>
      `<button data-memory-id="m0" ${magnetic ? 'data-magnetic="light"' : ""} data-cursor-label="Uno" data-at="678,428,44,44"></button>`
    const space = (approach: string) => {
      page.innerHTML = `<div class="mem-stage" data-approach="${approach}">${orb(approach === "idle")}</div>`
    }
    space("idle")
    await run(1)
    point(700, 450)
    await until(() => calls.onEntered.mock.calls.length > 0)
    // The camera goes in, the glass opens and closes, the camera comes back: meanwhile no memory can be chosen.
    space("flying")
    await run(1)
    space("open")
    const glass = Object.assign(document.createElement("div"), { role: "dialog" })
    glass.setAttribute("role", "dialog")
    glass.dataset.at = "0,0,1440,900"
    stage.append(glass)
    await run(2)
    expect(shown()).toBe(false)
    glass.remove()
    space("leaving")
    await run(1.2)
    space("idle")
    await run(2)
    point(702, 451)
    await run(4)
    expect(calls.onEntered).toHaveBeenCalledTimes(1)
    // Having gone away from it, it can be entered again.
    point(1100, 700)
    await run(4)
    point(700, 450)
    await until(() => calls.onEntered.mock.calls.length > 1)
  })

  it.each([[900, 350], [560, 450], [200, 450], [720, 180]])("waits beside a memory star that stays closed, at %i,%i, where the panel it opens does not hide it", async (x, y) => {
    const orb: ShipTarget = { id: "memory-orb", kind: "memories", box: { left: x, right: x, top: y, bottom: y }, wake: 110, core: 36 }
    start({ sky: { pan, drawn: () => [], bells: () => [], ...sky, zoomed: (at) => at, targets: () => [orb], far: () => null, keepOut: () => [] } })
    page.innerHTML = `<button data-cursor-id="memory-orb" data-cursor-label="Recuerdos"></button>`
    const panel = document.createElement("div")
    panel.setAttribute("role", "dialog")
    panel.dataset.at = "512,223,416,454"
    page.querySelector("button")!.addEventListener("click", () => stage.append(panel))
    await run(8)
    pilot!.take()
    point(x, y)
    await until(() => panel.isConnected)
    await run(3)
    expect(shown()).toBe(true)
    expect(clearance(at(), [rectOf(panel)])).toBeGreaterThanOrEqual(RADIUS)
    expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(330)
    panel.remove()
    await run(2)
    expect(calls.onEntered).toHaveBeenCalledTimes(1)
  })

  it("goes through a tunnel: in before it, out after it", async () => {
    await board()
    pilot!.setView({ id: "warp", kind: "sky", covered: true })
    await run(1)
    expect(shown()).toBe(false)
    page.innerHTML = ""
    pilot!.setView({ id: "memories", kind: "memories", star: "memory-orb", covered: false })
    await run(1)
    expect(shown()).toBe(true)
    expect(stage.dataset.piloting).toBe("")
  })

  it("is silent while something of the page is heard", async () => {
    await board()
    const audio = document.createElement("audio")
    let paused = false
    Object.defineProperty(audio, "paused", { get: () => paused })
    page.append(audio)
    audio.dispatchEvent(new Event("play"))
    expect(sound.hush).toHaveBeenLastCalledWith(true)
    paused = true
    audio.dispatchEvent(new Event("pause"))
    expect(sound.hush).toHaveBeenLastCalledWith(false)
    paused = false
    audio.dispatchEvent(new Event("play"))
    audio.remove()
    await run(1)
    expect(sound.hush).toHaveBeenLastCalledWith(false)
  })

  it("leaves nothing behind", async () => {
    await board()
    pilot!.dispose()
    expect(vi.getTimerCount()).toBe(0)
    expect(stage.dataset.piloting).toBeUndefined()
    expect(host.children).toHaveLength(0)
  })
})

describe("what is written beside the ship", () => {
  const label = [140, 26] as const
  const boxAt = (side: string, { x, y } = at()) => {
    const [[w, h], gap] = [label, RADIUS + 6]
    const [left, top] = { above: [x - w / 2, y - gap - h], below: [x - w / 2, y + gap], right: [x + gap, y - h / 2], left: [x - gap - w, y - h / 2] }[side]!
    return { left, top, right: left + w, bottom: top + h }
  }
  const clearOf = (side: string) => boxes().every((b) => {
    const l = boxAt(side)
    return b.left >= l.right || b.right <= l.left || b.top >= l.bottom || b.bottom <= l.top
  })

  it("has a side at once, still or not, flown or not: off every name, and never off the screen", async () => {
    start()
    await run(8)
    const { x, y } = at()
    page.innerHTML = `<p data-at="${x - 60},${y - 110},120,40">Un nombre</p>`
    expect(pilot!.labelSide(...label, true)).not.toBe("above")
    expect(clearOf(pilot!.labelSide(...label, true)!)).toBe(true)
    page.innerHTML = ""
    pilot!.take()
    for (const [x, y] of [[50, 50], [1390, 50], [50, 850], [1390, 850], [700, 60]]) {
      engine.place(x, y)
      const { left, top, right, bottom } = boxAt(pilot!.labelSide(...label, true)!, { x, y })
      expect(Math.min(left, top, 1440 - right, 900 - bottom), `${x},${y}`).toBeGreaterThanOrEqual(8)
    }
    key("KeyW")
    await run(0.3)
    expect(pilot!.labelSide(...label)).toBeNull()
    expect(pilot!.labelSide(...label, true)).not.toBeNull()
    // Where every side has something, it still is on the screen.
    page.innerHTML = `<p data-at="0,0,1440,900">Todo ocupado</p>`
    expect(pilot!.labelSide(...label, true)).not.toBeNull()
  })

  it("tells the first of some places with nothing under it: no name, no control, nor itself", async () => {
    await board()
    const star = { left: 540, top: 600, right: 640, bottom: 660 }
    const free = { left: 20, top: 400, right: 120, bottom: 440 }
    engine.place(1000, 200)
    expect(pilot!.clearOf([star, free])).toBe(1)
    expect(pilot!.clearOf([free, star])).toBe(0)
    engine.place(150, 420)
    expect(pilot!.clearOf([star, free])).toBe(-1)
  })
})

describe("a finger flying it", () => {
  const PHONE = { width: 390, height: 844 }

  it.each([[70, 0], [0, 70], [-50, -50]])("goes where it is pushed (%i, %i), for as long as it is, about the middle of a phone all the way", async (dx, dy) => {
    size = PHONE
    await board()
    page.innerHTML = ""
    // From a corner, where it may have been parked.
    engine.place(40, 800, 0)
    push(dx, dy)
    await run(3)
    const from = pan.offset()
    for (let i = 0; i < 60; i++) {
      await run(0.1)
      expect(at().x).toBeGreaterThan(390 * 0.2)
      expect(at().x).toBeLessThan(390 * 0.8)
      expect(at().y).toBeGreaterThan(844 * 0.2)
      expect(at().y).toBeLessThan(844 * 0.8)
    }
    const went = { x: from.x - pan.offset().x, y: from.y - pan.offset().y }
    expect(Math.atan2(went.y, went.x)).toBeCloseTo(Math.atan2(dy, dx), 1)
    expect(Math.hypot(went.x, went.y)).toBeGreaterThan(1500)
    lift()
    await run(4)
    expect(engine.frame.speed).toBe(0)
    const { x, y } = pan.offset()
    await run(2)
    expect(pan.offset()).toEqual({ x, y })
  })

  it("over a star it goes by however fast, and lifted beside it, it goes in", async () => {
    for (const far of [64, 120]) {
      await board()
      engine.place(500, 189, 0)
      push(far, 0)
      await run(2)
      expect(calls.onNear).toHaveBeenCalledWith("writing", "Escritos")
      expect(calls.onEntered).not.toHaveBeenCalled()
      lift()
      pilot!.dispose()
      calls.onNear.mockClear()
    }
    pan.follow({ x: 0, y: 0 })
    await board()
    engine.place(700, 189, 0)
    push(64, 0)
    await run(0.25)
    lift()
    await run(2)
    expect(calls.onEntered.mock.calls).toEqual([["star"]])
  })

  it("boosted over a star with the keys it never goes in either", async () => {
    await board()
    engine.place(300, 189, 0)
    key("ControlLeft", "keydown", CTRL)
    await run(1.6)
    expect(engine.frame.speed).toBeGreaterThan(550)
    expect(calls.onNear).toHaveBeenCalledWith("writing", "Escritos")
    expect(calls.onEntered).not.toHaveBeenCalled()
    key("ControlLeft", "keyup")
  })

  it("scrolls a page at its end with the finger in the middle of it, enters what it is lifted over, and leaves by the portal", async () => {
    size = PHONE
    await board(PLACE)
    page.innerHTML = `<div data-ship-back><button>Universo</button><i data-ship-portal data-at="150,28,48,48"></i></div>
      <div class="overflow-y-auto" data-at="0,81,390,763"><button data-ship-entry="0" data-at="24,300,342,90">Uno</button></div>`
    const [scroller, entry, back] = [page.querySelector(".overflow-y-auto")!, page.querySelector("[data-ship-entry]")!, page.querySelector("button")!]
    let top = 0
    Object.defineProperties(scroller, { scrollHeight: { value: 2400 }, clientHeight: { value: 763 }, scrollTop: { get: () => top } })
    scroller.scrollTo = ((to: ScrollToOptions) => void (top = to.top!)) as never
    const [opened, left] = [vi.fn(), vi.fn()]
    entry.addEventListener("click", opened)
    back.addEventListener("click", left)
    await run(0.4)
    engine.place(195, 480, Math.PI / 2)
    push(0, 64)
    await run(2.5)
    expect(top).toBeGreaterThan(300)
    expect(calls.onEntered).not.toHaveBeenCalled()
    lift()
    engine.place(195, 420, -Math.PI / 2)
    push(0, -40)
    await run(0.15)
    lift()
    await run(2)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(calls.onEntered.mock.calls).toEqual([["entry"]])
    engine.place(174, 300, -Math.PI / 2)
    push(0, -64)
    await until(() => left.mock.calls.length > 0, 3)
    expect(calls.onEntered).toHaveBeenLastCalledWith("portal")
    lift()
  })

  it("goes on through a crossing with the finger still down", async () => {
    await board()
    page.innerHTML = ""
    push(64, 0)
    pilot!.setView({ ...PLACE })
    await run(1.05)
    await run(1)
    const { x } = engine.frame
    await run(0.2)
    expect(engine.frame.x - x).toBeGreaterThan(20)
    lift()
  })

  it("a second finger shoots, and the ship goes on the way it was sent", async () => {
    await board()
    engine.place(500, 420, 0)
    push(64, 0)
    await run(0.6)
    const { speed } = engine.frame
    finger("pointerdown", 700, 200, { id: 8 })
    await run(0.05)
    finger("pointerup", 700, 200, { id: 8 })
    await run(0.2)
    expect(sound.play.mock.calls.filter(([name]) => name === "shot")).toHaveLength(1)
    expect(engine.frame.speed).toBeGreaterThan(speed * 0.95)
    expect(Math.abs(engine.frame.angle)).toBeLessThan(0.1)
    lift()
  })

  it("the stick is drawn where it lands, and gone with it and with the ship", async () => {
    const stick = document.createElement("div")
    stick.innerHTML = "<i></i>"
    start({ stick })
    await run(8)
    pilot!.take()
    const on = () => "on" in stick.dataset
    push(40, 0)
    expect(on()).toBe(true)
    expect(stick.style.transform).toBe("translate3d(200px, 600px, 0)")
    lift()
    expect(on()).toBe(false)
    push(40, 0)
    pilot!.release()
    expect(on()).toBe(false)
  })

  it("nothing is left selected when the ship is taken", async () => {
    start()
    await run(8)
    const word = page.querySelector("button")!
    document.getSelection()!.selectAllChildren(word)
    expect(document.getSelection()!.toString()).toBe("stories")
    pilot!.take()
    expect(document.getSelection()!.toString()).toBe("")
  })
})

describe("the view of a boosted ship", () => {
  const ahead = async (reduced: boolean, boosted: boolean) => {
    start({ reduced })
    await run(8)
    pilot!.take()
    engine.place(500, 420, 0)
    if (boosted) key("ControlLeft", "keydown", CTRL)
    else key("KeyW")
    await run(5)
    const room = 1440 - at().x
    const { speed } = engine.frame
    key("ControlLeft", "keyup")
    key("KeyW", "keyup")
    pilot!.dispose()
    return { room, speed }
  }

  it("is a little further ahead, and with less motion where it always is", async () => {
    const [plain, boosted, calm] = [await ahead(false, false), await ahead(false, true), await ahead(true, true)]
    expect(boosted.speed).toBeGreaterThan(plain.speed * 1.6)
    expect(boosted.room).toBeGreaterThan(plain.room + 80)
    expect(boosted.room).toBeLessThan(plain.room + 260)
    expect(calm.speed).toBeCloseTo(boosted.speed, 0)
    expect(Math.abs(calm.room - plain.room)).toBeLessThan(20)
  })
})

describe("the sky it flies in", () => {
  const boardWith = async (view = SKY, over: Partial<PilotOptions> = {}) => {
    start({ view, around: createAround, discs, ...over })
    await run(8)
    pilot!.take()
  }
  const centres = (of: HTMLElement) =>
    [...of.querySelectorAll<HTMLElement>("[data-part]")].filter((el) => el.style.display !== "none").map(({ style }) => {
      const [, x, y] = /translate3d\((-?[\d.e-]+)px, (-?[\d.e-]+)px/.exec(style.transform)!
      return { x: Number(x) + parseFloat(style.width) / 2, y: Number(y) + parseFloat(style.height) / 2 }
    })
  /** The discs that are open, by the whole tens of px they are at. */
  const opened = () => centres(discs).map(({ x, y }) => `${Math.round(x / 10) * 10},${Math.round(y / 10) * 10}`)
  const heard = (noise: string) => sound.play.mock.calls.filter(([name]) => name === noise).length
  /** Moves the sky until there is a rock with free sky round it. */
  async function rock() {
    for (let y = 0; y < 1980; y += 300) {
      for (let x = 0; x < 3744; x += 400) {
        pan.follow({ x, y })
        await run(0.05)
        const found = centres(far).find((r) => r.x > 400 && r.x < 1000 && r.y > 250 && r.y < 650)
        if (found) return found
      }
    }
    throw new Error("no rock")
  }

  it("a disc opens on a star as soon as the ship stays there, and closes if it leaves", async () => {
    await boardWith()
    engine.place(821 + 20, 189, 0)
    await run(0.1)
    expect(heard("tear")).toBe(1)
    expect(opened()).toEqual(["820,190"])
    expect(calls.onEntered).not.toHaveBeenCalled()
    key("KeyW")
    await run(1.5)
    key("KeyW", "keyup")
    expect(heard("seal")).toBe(1)
    expect(opened()).toEqual([])
    expect(calls.onEntered).not.toHaveBeenCalled()
  })

  it("never for passing by, nor over an entry", async () => {
    await boardWith()
    engine.place(560, 189, 0)
    key("KeyW")
    await run(2)
    key("KeyW", "keyup")
    expect(calls.onNear).toHaveBeenCalledWith("writing", "Escritos")
    expect(heard("tear")).toBe(0)
    pilot!.dispose()
    await boardWith(PLACE)
    page.innerHTML = `<button data-ship-entry="0" data-at="48,130,500,72">Uno</button>`
    point(400, 166)
    await until(() => calls.onNear.mock.lastCall?.[1] !== undefined && page.querySelector("[data-near]") !== null)
    await run(0.3)
    expect(calls.onEntered).not.toHaveBeenCalled()
    expect(heard("tear")).toBe(0)
  })

  it("goes in through one and comes out of another, a moment after it opens, and both close", async () => {
    await boardWith()
    page.querySelector("[data-cursor-id=writing]")!.addEventListener("click", () => {
      page.innerHTML = ""
      pilot!.setView({ ...PLACE, id: "place writing", star: "writing" })
    })
    engine.place(821 + 20, 189, Math.PI)
    await until(() => calls.onEntered.mock.calls.length > 0, 2)
    // The one it stayed on is the one it goes into.
    expect(heard("tear")).toBe(1)
    expect(opened()).toEqual(["820,190"])
    await until(() => heard("tear") === 2, 2)
    expect(shown()).toBe(false)
    await run(0.1)
    expect(opened()).toHaveLength(2)
    expect(shown()).toBe(false)
    await run(0.2)
    expect(shown()).toBe(true)
    await run(2)
    expect(opened()).toEqual([])
    expect([heard("tear"), heard("seal")]).toEqual([2, 2])
    expect(stage.dataset.piloting).toBe("")
    key("KeyW")
    const { x, y } = engine.frame
    await run(0.4)
    expect(Math.hypot(engine.frame.x - x, engine.frame.y - y)).toBeGreaterThan(20)
    key("KeyW", "keyup")
  })

  it("the disc stays on its star while the sky zooms into it", async () => {
    await boardWith()
    pilot!.setView({ ...PLACE, id: "place projects", star: "projects" })
    await run(0.1)
    const near = (x: number, y: number) => centres(discs).map((c) => Math.hypot(c.x - x, c.y - y) < 2)
    expect(near(1080, 495)).toEqual([true])
    zoomed = ({ x, y }) => ({ x: x + 60, y: y - 45 })
    await run(0.05)
    expect(near(1140, 450)).toEqual([true])
  })

  it.each([["going in", 0.2], ["waiting for the way out", 0.56], ["coming out", 0.85]])("let go while %s, no disc is left and the ship is back", async (_when, seconds) => {
    await boardWith()
    page.innerHTML = ""
    pilot!.setView({ ...PLACE })
    await run(seconds)
    pilot!.release()
    await run(1.5)
    expect(opened()).toEqual([])
    await run(6)
    expect(shown()).toBe(true)
    expect(clearance(at(), [])).toBeGreaterThan(RADIUS)
    expect(pilot!.take()).toBe(true)
    key("KeyW")
    await run(0.5)
    expect(engine.frame.speed).toBeGreaterThan(30)
    key("KeyW", "keyup")
  })

  it("another trip while it waits for the way out: it comes out once, in the last place", async () => {
    await boardWith()
    page.innerHTML = ""
    pilot!.setView({ ...PLACE })
    await run(0.56)
    expect(shown()).toBe(false)
    const leave = vi.spyOn(engine, "leave")
    pilot!.setView(SKY)
    await run(1.5)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(shown()).toBe(true)
    const [x, y] = STARS.now!
    expect(Math.hypot(at().x - x, at().y - y)).toBeLessThan(260)
    await run(1)
    expect(opened()).toEqual([])
  })

  it("a dialog, or the intro, that comes while it waits for the way out does not lose it", async () => {
    await boardWith()
    page.innerHTML = ""
    pilot!.setView({ ...PLACE })
    await run(0.5)
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    dialog.dataset.at = "0,0,1440,900"
    stage.append(dialog)
    await run(2)
    expect(shown()).toBe(false)
    dialog.remove()
    await run(1)
    expect(shown()).toBe(true)
    pilot!.setView({ ...SKY })
    await run(0.56)
    pilot!.setView({ ...SKY, covered: true })
    await run(2)
    expect(shown()).toBe(false)
    expect(opened()).toEqual([])
    pilot!.setView({ ...SKY })
    await run(1.5)
    expect(shown()).toBe(true)
    key("KeyW")
    await run(0.5)
    expect(engine.frame.speed).toBeGreaterThan(30)
    key("KeyW", "keyup")
  })

  it("through a tunnel, the disc closes by itself under it", async () => {
    await boardWith()
    pilot!.setView({ id: "warp", kind: "sky", star: "now", covered: true })
    await run(0.3)
    expect(opened()).toHaveLength(1)
    await run(1.5)
    expect(opened()).toEqual([])
  })

  it("a flown ship is pushed back by a rock and heard; one that nobody flies stays", async () => {
    await boardWith()
    const { x, y } = await rock()
    engine.place(x - 130, y, 0)
    key("KeyW")
    let before = 0
    for (let i = 0; i < 100 && heard("bump") === 0; i++) {
      before = engine.frame.vx
      await run(0.017)
    }
    expect(heard("bump")).toBe(1)
    // With the push still held: alone it would only go faster.
    await run(0.034)
    expect(engine.frame.vx).toBeLessThan(before - 15)
    // Leaning on it is not a drum.
    await run(0.4)
    key("KeyW", "keyup")
    expect(heard("bump")).toBeLessThan(3)
    pilot!.dispose()
    sound.play.mockClear()
    start({ around: createAround, discs })
    await run(8)
    const parked = at()
    for (let i = 0; i < 40; i++) {
      const found = centres(far)[0] ?? { x: 0, y: 0 }
      const { x: px, y: py } = pan.offset()
      pan.follow({ x: px + parked.x - found.x + 50, y: py + parked.y - found.y })
      await run(0.1)
    }
    expect(Math.hypot(engine.frame.x - parked.x, engine.frame.y - parked.y)).toBeLessThan(1)
    expect(heard("bump")).toBe(0)
  })

  it.each(SHIP_IDS)("%s boosted against a rock does not go through it, on a slow screen either", async (id) => {
    chooseShip(id)
    for (const slow of [false, true]) {
      await boardWith()
      const { x, y } = await rock()
      engine.place(x - 330, y, 0)
      const nearest = () => Math.min(...centres(far).map((r) => (r.x > engine.frame.x - 20 ? Math.hypot(r.x - engine.frame.x, r.y - engine.frame.y) : Infinity)))
      key("ControlLeft", "keydown", CTRL)
      // One frame in six.
      const lags = slow && [
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) => setTimeout(() => f(performance.now()), 96) as unknown as number),
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation((frame) => clearTimeout(frame)),
      ]
      let hit = Infinity
      for (let i = 0; i < 120 && hit === Infinity; i++) {
        await run(0.017)
        if (heard("bump") > 0) hit = nearest()
      }
      key("ControlLeft", "keyup")
      expect(hit, `${id} ${slow}`).toBeLessThan(110)
      expect(hit, `${id} ${slow}`).toBeGreaterThan(20)
      pilot!.dispose()
      if (lags) for (const lag of lags) lag.mockRestore()
      sound.play.mockClear()
    }
  })

  it("a shot that reaches a rock breaks it and rings nothing", async () => {
    await boardWith()
    const { x, y } = await rock()
    engine.place(x - 200, y, 0)
    key("Space")
    key("Space", "keyup")
    await run(0.6)
    expect(heard("crack")).toBe(1)
    expect(sound.ring).not.toHaveBeenCalled()
    expect(sky.rang).not.toHaveBeenCalled()
    expect(page.querySelectorAll("button")).toHaveLength(4)
  })

  it("says where the nearest rock is, and what a shot did to it and where", async () => {
    const onRock = vi.fn<NonNullable<PilotOptions["onRock"]>>()
    await boardWith(SKY, { onRock })
    const { x, y } = await rock()
    engine.place(x - 200, y, 0)
    const found = pilot!.nearestRock()!
    expect(Math.hypot(found.x - x, found.y - y)).toBeLessThan(6)
    key("Space")
    await until(() => onRock.mock.calls.some(([{ type }]) => type !== "crack"), 6)
    key("Space", "keyup")
    const [event] = onRock.mock.calls[0]!
    expect(event.type).toBe("crack")
    expect(Math.hypot(event.x - x, event.y - y)).toBeLessThan(80)
    pilot!.setView(PLACE)
    expect(pilot!.nearestRock()).toBeNull()
  })

  it("the rocks are still inside a place, and gone with the ship", async () => {
    await boardWith()
    await rock()
    pilot!.setView({ ...PLACE })
    await run(3)
    const before = centres(far)
    expect(before.length).toBeGreaterThan(0)
    await run(5)
    expect(centres(far)).toEqual(before)
    pilot!.setView(SKY)
    await run(3)
    expect(centres(far)).not.toEqual(before)
    pilot!.dispose()
    expect(far.childElementCount + discs.childElementCount).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
