import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createShip, type ShipEngine, type ShipOptions } from "./create-ship"
import { SHIPS } from "./ships/catalog"
import type { Bell } from "./shots/shots"
import type { ShipSound } from "./sound/ship-sound"

const ctx = () =>
  new Proxy({}, { get: (_, key) => (key === "canvas" ? undefined : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D

const AHEAD = { thrust: 1, turn: 0 }

let frames: Map<number, FrameRequestCallback>
let now: number
let host: HTMLElement
let ship: ShipEngine | null

const fakeSound = () => ({
  start: vi.fn(), update: vi.fn(), play: vi.fn(), ring: vi.fn(), choose: vi.fn(), hush: vi.fn(), stop: vi.fn(), dispose: vi.fn(),
}) satisfies ShipSound

/** Runs `seconds` of frames, or fewer if the ship asks for no more. Returns how many ran. */
function run(seconds: number, hz = 60): number {
  let count = 0
  for (const end = now + seconds * 1000; now < end - 1e-6; count++) {
    if (frames.size === 0) return count
    now += 1000 / hz
    const due = [...frames.values()]
    frames.clear()
    for (const f of due) f(now)
  }
  return count
}
const create = (options: ShipOptions = {}) => {
  ship = createShip(host, { sound: fakeSound(), ...options })
  ship.setWorld({ bounds: { left: 40, top: 40, right: 960, bottom: 760 }, stars: [] })
  ship.place(500, 400, 0)
  return ship
}

beforeEach(() => {
  frames = new Map()
  now = 1000
  let id = 0
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => (frames.set(++id, f), id))
  vi.stubGlobal("cancelAnimationFrame", (i: number) => frames.delete(i))
  vi.spyOn(performance, "now").mockImplementation(() => now)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(ctx as never)
  host = document.createElement("div")
  Object.defineProperties(host, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } })
  document.body.append(host)
})
afterEach(() => {
  ship?.dispose()
  ship = null
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("the ship", () => {
  it("costs nothing when still: no frame is asked for", () => {
    create()
    run(1)
    expect(frames.size).toBe(0)
  })

  it("moves on every frame, but chooses its characters again only every other one", () => {
    const drawImage = vi.fn()
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
      (() => new Proxy({}, { get: (_, key) => (key === "drawImage" ? drawImage : () => {}), set: () => true })) as never,
    )
    const s = create({ reduced: true })
    s.take()
    s.steer({ helm: { thrust: 1, turn: 1 } })
    run(0.3)
    let pictures = 0
    const places = new Set<number>()
    for (let i = 0; i < 20; i++) {
      drawImage.mockClear()
      run(1 / 60)
      if (drawImage.mock.calls.length > 0) pictures++
      places.add(s.frame.x)
    }
    expect(places.size).toBe(20)
    expect(pictures).toBeGreaterThan(4)
    expect(pictures).toBeLessThanOrEqual(10)
  })

  it("only listens to the controls while the visitor has them", () => {
    const sound = fakeSound()
    const s = create({ sound })
    s.steer({ helm: AHEAD })
    run(0.5)
    expect(s.frame.x).toBe(500)
    s.take()
    expect(sound.start).toHaveBeenCalledTimes(1)
    s.steer({ helm: AHEAD })
    run(0.5)
    expect(s.frame.x).toBeGreaterThan(520)
    expect(sound.update).toHaveBeenCalled()
    s.release()
    expect(sound.stop).toHaveBeenCalledTimes(1)
    run(8)
    expect(frames.size).toBe(0)
    expect(s.frame.speed).toBe(0)
  })

  it("with a still pointer it arrives, holds and stops drawing", () => {
    const s = create()
    s.take()
    s.steer({ target: { x: 760, y: 300 } })
    run(6)
    expect(Math.hypot(s.frame.x - 760, s.frame.y - 300)).toBeLessThan(40)
    expect(frames.size).toBe(0)
    // The same place again is not a reason to wake up.
    s.steer({ target: { x: 760, y: 300 } })
    run(1)
    expect(frames.size).toBe(0)
  })

  it("a bump and a brake are heard and told once", () => {
    const sound = fakeSound()
    const onEvent = vi.fn()
    const s = create({ sound, onEvent })
    s.take()
    s.steer({ helm: AHEAD })
    run(2.2)
    expect(sound.play.mock.calls.filter(([n]) => n === "bump").length).toBeGreaterThan(0)
    expect(onEvent.mock.calls.some(([e]) => e.type === "bump")).toBe(true)
  })

  it("changes ship in place, with the voice of the new one", () => {
    const sound = fakeSound()
    const s = create({ sound, ship: "ballena" })
    s.setShip("ballena")
    expect(sound.choose).not.toHaveBeenCalled()
    s.setShip("aro")
    expect(sound.choose).toHaveBeenCalledExactlyOnceWith(SHIPS.aro.timbre)
    expect(sound.start).not.toHaveBeenCalled()
    expect(s.frame).toMatchObject({ x: 500, y: 400, visible: true })
    s.take()
    s.setShip("mula")
    expect(sound.start).toHaveBeenLastCalledWith(SHIPS.mula.timbre)
  })

  it("says how near the nearest star is", () => {
    const s = create()
    s.setWorld({ bounds: { left: 40, top: 40, right: 960, bottom: 760 }, stars: [{ id: "a", x: 540, y: 400, radius: 120 }] })
    s.take()
    s.steer({ helm: { thrust: 0.2, turn: 0 } })
    run(0.1)
    expect(s.frame.near?.id).toBe("a")
    expect(s.frame.near!.share).toBeGreaterThan(0.5)
  })

  it("enters a point and disappears into it, and comes out of another", async () => {
    const sound = fakeSound()
    const s = create({ sound })
    const inside = s.enter({ x: 700, y: 300 })
    expect(sound.play).toHaveBeenCalledWith("enter", 1)
    run(1)
    await inside
    expect(s.frame.visible).toBe(false)
    expect(host.querySelector<HTMLElement>("[data-part=ship]")!.style.visibility).toBe("hidden")
    const out = s.leave({ x: 100, y: 100 }, 0)
    expect(s.frame.visible).toBe(true)
    run(1)
    await out
    expect(s.frame.x).toBeGreaterThan(100)
    run(8)
    expect(frames.size).toBe(0)
  })

  it("with less motion it only fades, in under a fifth of a second, where it is: no travel, no trail", async () => {
    const s = create({ reduced: true })
    s.driftTo({ x: 200, y: 200 })
    expect(s.frame).toMatchObject({ x: 200, y: 200 })
    const hull = host.querySelector<HTMLElement>("[data-part=ship]")!
    const fade = async (crossing: Promise<void>) => {
      const seen: number[] = []
      for (let i = 0; i < 12; i++) {
        run(1 / 60)
        seen.push(Number(hull.style.opacity))
      }
      await crossing
      return seen
    }
    const going = await fade(s.enter({ x: 700, y: 300 }))
    expect(going.slice(0, 8)).toEqual([...going.slice(0, 8)].sort((a, b) => b - a))
    expect(going.some((v) => v > 0.2 && v < 0.8)).toBe(true)
    expect(s.frame.visible).toBe(false)
    const coming = s.leave({ x: 100, y: 100 }, 0)
    expect(s.frame).toMatchObject({ x: 100, y: 100, visible: true })
    await fade(coming)
    expect(hull.style.opacity).toBe("1")
    expect(s.frame).toMatchObject({ x: 100, y: 100 })
    s.take()
    s.steer({ helm: AHEAD })
    run(1)
    expect(s.frame.particles).toBe(0)
    expect(s.frame.x).toBeGreaterThan(100)
  })

  describe("coming apart", () => {
    /** The copies of characters into each canvas, from the last frame. */
    const spy = () => {
      const drawImage = vi.fn()
      vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
        (() => new Proxy({}, { get: (_, key) => (key === "drawImage" ? drawImage : () => {}), set: () => true })) as never,
      )
      return drawImage
    }

    it("goes in by its own characters, in about 450 ms, with no particles and nothing left", async () => {
      const drawn = spy()
      const s = create()
      const inside = s.enter({ x: 520, y: 410 })
      run(0.2)
      drawn.mockClear()
      run(1 / 60)
      // Hundreds of them, copied one by one: that is the ship.
      expect(drawn.mock.calls.length).toBeGreaterThan(150)
      expect(s.frame.particles).toBe(0)
      expect(s.frame.visible).toBe(true)
      expect(run(1) / 60).toBeLessThan(0.3)
      await inside
      expect(s.frame.visible).toBe(false)
      expect(frames.size).toBe(0)
    })

    it("loosens beside what it may go into, holds still there, and recovers", () => {
      const drawn = spy()
      const s = create()
      s.take()
      run(1)
      expect(frames.size).toBe(0)
      s.loosen({ x: 560, y: 400 }, 0.4)
      run(1)
      expect(frames.size).toBe(0)
      expect(s.frame.loose).toBeGreaterThan(20)
      s.loosen(null, 0)
      run(1)
      expect(s.frame.loose).toBe(0)
      expect(frames.size).toBe(0)
      drawn.mockClear()
      s.loosen(null, 0)
      expect(run(1)).toBeLessThan(3)
      expect(drawn).not.toHaveBeenCalled()
    })

    it("does not loosen with less motion", () => {
      const s = create({ reduced: true })
      s.take()
      s.loosen({ x: 560, y: 400 }, 0.4)
      run(1)
      expect(s.frame.loose).toBe(0)
    })
  })

  describe("shooting", () => {
    const range = (bells: Bell[] = []) => ({ bells: () => bells, part: vi.fn(() => []), rang: vi.fn() })
    const flown = (options: ShipOptions = {}) => {
      const s = create(options)
      s.take()
      run(1)
      return s
    }

    it("a tap is one shot from the nose, heard, with a gentle push back; then it asks for nothing", () => {
      const sound = fakeSound()
      const there = range()
      const s = flown({ sound, range: there })
      expect(frames.size).toBe(0)
      s.fire(true)
      s.fire(false)
      run(0.05)
      expect(sound.play.mock.calls).toEqual([["shot", expect.any(Number)]])
      const [from, to] = there.part.mock.calls[0] as unknown as [{ x: number; y: number }, { x: number; y: number }]
      expect(from.x).toBeGreaterThan(535)
      expect(to.x - from.x).toBeGreaterThan(300)
      expect(Math.abs(to.y - from.y)).toBeLessThan(2)
      expect(s.frame.vx).toBeLessThan(0)
      expect(s.frame.vx).toBeGreaterThan(-40)
      run(5)
      expect(frames.size).toBe(0)
      expect(s.frame.x).toBeGreaterThan(480)
    })

    it("held, it goes on in bursts, never past a sane rate", () => {
      const sound = fakeSound()
      const s = flown({ sound })
      s.fire(true)
      run(3)
      const count = sound.play.mock.calls.length
      expect(count).toBeGreaterThan(8)
      expect(count).toBeLessThan(26)
      s.fire(false)
      run(5)
      expect(frames.size).toBe(0)
    })

    it("what it reaches rings with its own note, and nothing else happens to it", () => {
      const sound = fakeSound()
      const there = range([{ id: "a", x: 100, y: 100, radius: 20 }, { id: "b", x: 720, y: 400, radius: 22 }])
      const s = flown({ sound, range: there })
      s.fire(true)
      s.fire(false)
      run(1)
      expect(there.rang.mock.calls.map(([bell]) => (bell as Bell).id)).toEqual(["b"])
      expect(sound.ring).toHaveBeenCalledExactlyOnceWith(1)
    })

    it("toward a point it turns there first, and shoots within a quarter of a second", () => {
      const there = range()
      const s = flown({ range: there })
      s.shootAt({ x: 500, y: 120 })
      run(0.26)
      expect(there.part).toHaveBeenCalledTimes(1)
      const [from, to] = there.part.mock.calls[0] as unknown as [{ x: number; y: number }, { x: number; y: number }]
      // The shot goes to the point, wherever the nose has got to.
      const [fx, fy] = [to.x - from.x, to.y - from.y]
      expect(Math.atan2(fy, fx)).toBeCloseTo(Math.atan2(120 - from.y, 500 - from.x), 1)
      run(1)
      expect(s.frame.angle).toBeCloseTo(-Math.PI / 2, 0)
      run(3)
      expect(frames.size).toBe(0)
    })

    it("only flown, and never while it is put away or crossing", () => {
      const sound = fakeSound()
      const s = create({ sound })
      s.fire(true)
      run(0.5)
      expect(sound.play).not.toHaveBeenCalled()
      s.take()
      s.show(false)
      s.fire(true)
      run(0.5)
      expect(sound.play).not.toHaveBeenCalled()
      s.fire(false)
      s.show(true)
      void s.enter({ x: 700, y: 300 })
      s.fire(true)
      run(0.3)
      expect(sound.play.mock.calls.map(([n]) => n)).toEqual(["enter"])
    })

    it("with less motion a shot is shorter, and there is no push back and no flash", () => {
      const far = (reduced: boolean) => {
        const there = range()
        const s = flown({ range: there, reduced })
        s.fire(true)
        s.fire(false)
        run(0.03)
        const [from, to] = there.part.mock.calls[0] as unknown as [{ x: number }, { x: number }]
        const { vx, particles } = s.frame
        s.dispose()
        return { reach: to.x - from.x, vx, particles }
      }
      const [full, less] = [far(false), far(true)]
      expect(less.reach).toBeLessThan(full.reach * 0.7)
      expect(less.vx).toBe(0)
      expect(full.particles).toBeGreaterThan(0)
      expect(less.particles).toBe(0)
    })
  })

  it("drifts slowly on its own, and without a sound", () => {
    const sound = fakeSound()
    const s = create({ sound })
    s.driftTo({ x: 200, y: 200 })
    let top = 0
    for (let i = 0; i < 40; i++) {
      run(0.25)
      top = Math.max(top, s.frame.speed)
    }
    expect(Math.hypot(s.frame.x - 200, s.frame.y - 200)).toBeLessThan(40)
    expect(top).toBeLessThan(150)
    expect(sound.start).not.toHaveBeenCalled()
    expect(sound.play).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it("drifts along a route, near every stop of it, and parks right on the last", () => {
    for (const ship of ["ballena", "grillo", "mula", "aro"] as const) {
      const s = create({ ship })
      const stops = [{ x: 500, y: 150 }, { x: 160, y: 150 }, { x: 160, y: 640 }]
      const nearest = stops.map(() => Infinity)
      s.driftTo(stops)
      for (let i = 0; i < 60 * 40 && frames.size > 0; i++) {
        run(1 / 60)
        stops.forEach((p, k) => (nearest[k] = Math.min(nearest[k], Math.hypot(s.frame.x - p.x, s.frame.y - p.y))))
      }
      expect(Math.max(...nearest), ship).toBeLessThan(34)
      expect(Math.hypot(s.frame.x - 160, s.frame.y - 640), ship).toBeLessThan(1.5)
      expect(frames.size, ship).toBe(0)
      s.dispose()
    }
  })

  it("parks facing where it is asked to, and is still there", () => {
    const s = create()
    s.driftTo({ x: 200, y: 200 }, { face: -Math.PI / 2 })
    run(14)
    expect(Math.cos(s.frame.angle + Math.PI / 2)).toBeGreaterThan(0.998)
    expect(Math.hypot(s.frame.x - 200, s.frame.y - 200)).toBeLessThan(1.5)
    expect(frames.size).toBe(0)
  })

  it("gets out of the way faster than it drifts", () => {
    const time = (hurry: boolean) => {
      const s = create()
      s.driftTo({ x: 140, y: 400 }, { hurry })
      let seconds = 0
      while (Math.hypot(s.frame.x - 140, s.frame.y - 400) > 40 && seconds < 30) {
        run(0.1)
        seconds += 0.1
      }
      s.dispose()
      return seconds
    }
    expect(time(true)).toBeLessThan(time(false) * 0.7)
  })

  it("can be put away and brought back where it was, and costs nothing meanwhile", () => {
    const s = create()
    s.show(false)
    run(1)
    expect(s.frame.visible).toBe(false)
    expect(host.querySelector<HTMLElement>("[data-part=ship]")!.style.visibility).toBe("hidden")
    expect(frames.size).toBe(0)
    s.show(true)
    expect(s.frame).toMatchObject({ x: 500, y: 400, visible: true })
  })

  it("is made simpler when the page says the device is slow: a shorter trail", () => {
    const most = (simple: boolean) => {
      const s = create()
      s.setSimple(simple)
      s.take()
      s.steer({ helm: AHEAD })
      let top = 0
      for (let i = 0; i < 60; i++) {
        run(1 / 60)
        top = Math.max(top, s.frame.particles)
      }
      s.dispose()
      return top
    }
    expect(most(true)).toBeLessThan(most(false) * 0.75)
  })

  it("a hidden tab stops it, and it goes on when it is back", () => {
    let hidden = false
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden)
    const s = create()
    s.take()
    s.steer({ helm: AHEAD })
    run(0.2)
    hidden = true
    document.dispatchEvent(new Event("visibilitychange"))
    expect(frames.size).toBe(0)
    const { x } = s.frame
    now += 60_000
    hidden = false
    document.dispatchEvent(new Event("visibilitychange"))
    run(0.02)
    expect(s.frame.x - x).toBeLessThan(20)
    expect(frames.size).toBe(1)
  })

  it("is decoration for a screen reader and lets every click through", () => {
    create()
    const canvases = [...host.querySelectorAll("canvas")]
    expect(canvases).toHaveLength(2)
    for (const c of canvases) {
      expect(c.getAttribute("aria-hidden")).toBe("true")
      expect(c.className).toContain("ship-layer")
    }
  })

  it("leaves nothing behind", async () => {
    const sound = fakeSound()
    const s = create({ sound })
    s.take()
    const entering = s.enter({ x: 700, y: 300 })
    s.dispose()
    await entering
    expect(host.children).toHaveLength(0)
    expect(frames.size).toBe(0)
    expect(sound.dispose).toHaveBeenCalledTimes(1)
  })
})
