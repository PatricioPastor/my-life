import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createShip, type ShipEngine, type ShipOptions } from "./create-ship"
import { PAINTS } from "./looks/paints"
import { TRAIL_IDS, TRAILS } from "./looks/trails"
import { forgetForTests, TRAIL_KEY } from "./remembered"
import { SHIPS } from "./ships/catalog"
import type { Bell } from "./shots/shots"
import { shipTones, wakeTones } from "./solid/tones"
import type { ShipSound } from "./sound/ship-sound"

const ctx = () =>
  new Proxy({}, { get: (_, key) => (key === "canvas" ? undefined : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D

const AHEAD = { thrust: 1, turn: 0 }
const AT = (s: ShipEngine) => ({ x: s.frame.x, y: s.frame.y })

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

  describe("something of the sky knocks on it", () => {
    const [AT, BACK] = [{ x: 538, y: 400 }, { x: -120, y: 0 }]
    const bumps = (sound: ReturnType<typeof fakeSound>) => sound.play.mock.calls.filter(([n]) => n === "bump")

    it("flown it is pushed back, heard and seen as at an edge; a touch that goes on only pushes", () => {
      const [sound, onEvent] = [fakeSound(), vi.fn()]
      const s = create({ sound, onEvent })
      s.take()
      s.bump(AT, BACK, 0.5)
      run(0.1)
      expect(s.frame.vx).toBeLessThan(-30)
      expect(s.frame.x).toBeLessThan(498)
      expect(bumps(sound)).toEqual([["bump", 0.5]])
      expect(onEvent.mock.calls.map(([e]) => e)).toEqual([{ type: "bump", ...AT, nx: -1, ny: 0, strength: 0.5 }])
      expect(s.frame.particles).toBeGreaterThan(5)
      const { vx } = s.frame
      s.bump(AT, BACK, 0)
      run(1 / 60)
      expect(s.frame.vx).toBeLessThan(vx)
      expect(bumps(sound)).toHaveLength(1)
    })

    it("nobody flying it, it stays where it is and asks for nothing", () => {
      const sound = fakeSound()
      const s = create({ sound })
      run(1)
      s.bump(AT, BACK, 1)
      expect(frames.size).toBe(0)
      run(0.5)
      expect([s.frame.x, s.frame.y, s.frame.speed]).toEqual([500, 400, 0])
      expect(sound.play).not.toHaveBeenCalled()
    })

    it("with less motion it is pushed and heard, with no sparks", () => {
      const sound = fakeSound()
      const s = create({ sound, reduced: true })
      s.take()
      s.bump(AT, BACK, 0.5)
      run(0.1)
      expect(s.frame.vx).toBeLessThan(-30)
      expect(bumps(sound)).toHaveLength(1)
      expect(s.frame.particles).toBe(0)
    })
  })

  it("boosted against something it is stopped there, whatever the push; at its own speed it only gets the push", () => {
    for (const [boost, stops] of [[true, true], [false, false]] as const) {
      const s = create({ ship: "mula" })
      s.setWorld({ bounds: { left: -1e5, top: -1e5, right: 1e5, bottom: 1e5 }, stars: [] })
      s.take()
      s.steer({ helm: { ...AHEAD, ...(boost && { boost }) } })
      run(2)
      const { vx } = s.frame
      s.bump(AT(s), { x: -150, y: 0 }, 1)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(1 / 60)
      if (stops) expect(s.frame.vx).toBeLessThan(40)
      else expect(s.frame.vx).toBeGreaterThan(vx - 150)
      s.dispose()
    }
  })

  it("met on its way, it is put back where it was met", () => {
    const s = create()
    s.take()
    s.steer({ helm: AHEAD })
    run(0.5)
    s.bump(AT(s), { x: -600, y: 0 }, 1, { x: s.frame.x - 40, y: 400 })
    const { x } = s.frame
    run(1 / 60)
    expect(s.frame.x).toBeLessThan(x - 30)
    expect(s.frame.vx).toBeLessThan(0)
  })

  describe("the drift and the boost", () => {
    const SLIDE = { thrust: 1, turn: 1, drift: true }
    const BOOST = { thrust: 1, turn: 0, boost: true }
    const free = (options: ShipOptions = {}) => {
      const s = create(options)
      s.setWorld({ bounds: { left: -1e5, top: -1e5, right: 1e5, bottom: 1e5 }, stars: [] })
      s.take()
      return s
    }

    it("are told and heard, each as much as there is of it", () => {
      const sound = fakeSound()
      const s = free({ sound })
      s.steer({ helm: AHEAD })
      run(1)
      expect(sound.update).toHaveBeenLastCalledWith(expect.objectContaining({ drift: 0, boost: 0 }))
      expect(s.frame.boost).toBe(0)
      s.steer({ helm: { ...SLIDE, boost: true } })
      run(0.4)
      const { drift, boost, speed } = sound.update.mock.lastCall![0]
      expect(drift).toBeGreaterThan(0.3)
      expect(boost).toBeGreaterThan(0.9)
      expect(Math.max(drift, boost, speed)).toBeLessThanOrEqual(1)
      expect(s.frame.boost).toBeGreaterThan(0.9)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(4)
      expect(frames.size).toBe(0)
      expect(sound.update.mock.lastCall![0].drift).toBe(0)
    })

    it("leave more behind them, and nothing at all with less motion", () => {
      const most = (helm: object, reduced = false) => {
        const s = free({ reduced })
        s.steer({ helm: AHEAD })
        run(1)
        s.steer({ helm: { ...AHEAD, ...helm } })
        let top = 0
        for (let i = 0; i < 36; i++) {
          run(1 / 60)
          top = Math.max(top, s.frame.particles)
        }
        const { speed } = s.frame
        s.dispose()
        return { top, speed }
      }
      const plain = most({})
      expect(most({ boost: true }).top).toBeGreaterThan(plain.top * 1.15)
      expect(most({ turn: 1, drift: true }).top).toBeGreaterThan(most({ turn: 1 }).top)
      expect(most({ boost: true }, true)).toEqual({ top: 0, speed: expect.closeTo(most({ boost: true }).speed, 3) })
      expect(most({ turn: 1, drift: true }, true).top).toBe(0)
    })

    it("holding only the drift, at rest, asks for no frames", () => {
      const s = free()
      s.steer({ helm: { thrust: 0, turn: 0, drift: true } })
      run(2)
      expect(frames.size).toBe(0)
    })

    it("do not outlive a crossing nor the controls", async () => {
      const s = free()
      s.steer({ helm: BOOST })
      run(1)
      const inside = s.enter({ x: s.frame.x, y: s.frame.y })
      run(1)
      await inside
      const out = s.leave({ x: 100, y: 100 }, 0)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(1)
      await out
      expect(s.frame.boost).toBe(0)
      s.steer({ helm: SLIDE })
      run(0.5)
      s.release()
      run(6)
      expect(frames.size).toBe(0)
      expect(s.frame.speed).toBe(0)
    })

    it("a shot at a point while something steers leaves at once, and the ship goes on where it was sent", () => {
      const there = { bells: () => [], part: vi.fn(() => []), rang: vi.fn() }
      const s = free({ range: there })
      s.steer({ helm: { thrust: 1, turn: 0, way: 0 } })
      run(1)
      const { vx } = s.frame
      s.shootAt({ x: s.frame.x, y: s.frame.y - 300 })
      run(1 / 60)
      expect(there.part).toHaveBeenCalledTimes(1)
      const [from, to] = there.part.mock.calls[0] as unknown as [{ x: number; y: number }, { x: number; y: number }]
      expect(to.y).toBeLessThan(from.y - 200)
      run(0.4)
      expect(there.part).toHaveBeenCalledTimes(1)
      expect(Math.abs(s.frame.angle)).toBeLessThan(0.05)
      expect(s.frame.vx).toBeGreaterThan(vx * 0.95)
    })
  })

  it("a rock takes its shot, and the star behind does not ring", () => {
    const sound = fakeSound()
    const range = { bells: () => [{ id: "now", x: 700, y: 400, radius: 30 }], part: () => [], rang: vi.fn(), hit: vi.fn((x: number) => x > 600) }
    const s = create({ sound, range })
    s.take()
    s.shootAt({ x: 900, y: 400 })
    run(1)
    expect(range.hit).toHaveBeenCalled()
    expect(range.rang).not.toHaveBeenCalled()
    expect(sound.ring).not.toHaveBeenCalled()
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

    it("follows what it goes into while that moves, down to the last character", async () => {
      const drawn = spy()
      const s = create()
      let star = { x: 520, y: 410 }
      const inside = s.enter(() => star)
      let last: number[] = []
      for (let i = 0; i < 26; i++) {
        star = { x: star.x + 3, y: star.y - 1 }
        drawn.mockClear()
        run(1 / 60)
        // Their left edge on the layer: copies of nine arguments, one per character.
        const xs = drawn.mock.calls.filter((call) => call.length === 9 && s.frame.loose > 0).map((call) => Number(call[5]))
        if (xs.length > 3) last = [star.x, ...xs]
      }
      run(1)
      await inside
      const [x, ...xs] = last
      expect(xs.length).toBeGreaterThan(3)
      expect(Math.abs(xs.reduce((a, b) => a + b, 0) / xs.length - x)).toBeLessThan(16)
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

  describe("its paint and its aura", () => {
    /** Every colour written with, on any canvas. */
    const inks = () => {
      const used = new Set<string>()
      vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
        (() => new Proxy({}, { get: () => () => {}, set: (_, key, value) => (key === "fillStyle" && used.add(String(value)), true) })) as never,
      )
      return used
    }
    const auraCanvas = () => host.querySelector<HTMLCanvasElement>("[data-part=aura]")

    it("is drawn in the tones of its paint, and changes in place", () => {
      const used = inks()
      const s = create({ paint: "nacar" })
      const of = (paint: "nacar" | "jade") => shipTones(paint).filter((tone) => used.has(tone) && !shipTones(paint === "jade" ? "nacar" : "jade").includes(tone))
      expect(of("nacar").length).toBeGreaterThan(6)
      used.clear()
      s.setPaint("jade")
      expect(of("jade").length).toBeGreaterThan(6)
      expect(of("nacar")).toEqual([])
      expect(s.frame).toMatchObject({ x: 500, y: 400, visible: true })
    })

    it("the trail and the shots leave in it too", () => {
      const used = inks()
      const s = create({ paint: "cereza" })
      s.take()
      s.steer({ helm: AHEAD })
      run(0.8)
      expect(used).toContain(PAINTS.cereza.trail[1])
      used.clear()
      s.setPaint("marea")
      run(0.6)
      expect(used).toContain(PAINTS.marea.trail[1])
      expect(used).not.toContain(PAINTS.cereza.trail[1])
    })

    it("a trail of its own colours the flame, the shots and the engines, whatever the paint, and changes in place", () => {
      const used = inks()
      const s = create({ paint: "cereza", trail: "hielo" })
      expect(used).not.toContain(PAINTS.cereza.trail[2])
      s.take()
      s.steer({ helm: AHEAD })
      run(0.8)
      expect(used).toContain(TRAILS.hielo.tints[1])
      expect(used).not.toContain(PAINTS.cereza.trail[1])
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(1.5)
      used.clear()
      s.setTrail("trenza")
      // Nothing of the engines burns now: only the shot.
      s.fire(true)
      run(0.1)
      s.fire(false)
      expect(used).toContain(TRAILS.trenza.flame![1])
      expect(used).not.toContain(TRAILS.hielo.flame![1])
      expect(used).not.toContain(TRAILS.trenza.tints[0])
      s.setTrail("juego")
      s.steer({ helm: AHEAD })
      run(0.6)
      expect(used).toContain(PAINTS.cereza.trail[1])
      expect(s.frame.visible).toBe(true)
    })

    it("what it leaves as it comes apart is of the trail too", () => {
      const used = inks()
      const s = create({ paint: "marea", trail: "fuego" })
      used.clear()
      void s.enter({ x: 540, y: 380 })
      run(0.25)
      expect(s.frame.loose).toBeGreaterThan(10)
      for (const tone of wakeTones("marea", "fuego")) expect(used).toContain(tone)
      expect(wakeTones("marea", "fuego")).toEqual([TRAILS.fuego.flame![2], TRAILS.fuego.flame![1]])
    })

    it.each(TRAIL_IDS)("the trail %s comes from the engines, is gone in under a second, and at rest asks for nothing", (trail) => {
      const s = create({ trail })
      s.take()
      s.steer({ helm: { ...AHEAD, boost: true } })
      run(1)
      expect(s.frame.particles).toBeGreaterThan(8)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(9)
      expect(s.frame.particles).toBe(0)
      expect(frames.size).toBe(0)
    })

    it("the one remembered is worn from the start, and a strange one is that of the paint", () => {
      const used = inks()
      localStorage.setItem(TRAIL_KEY, "iris")
      forgetForTests()
      create({ paint: "marea" })
      expect(used).not.toContain(PAINTS.marea.trail[2])
      ship!.dispose()
      used.clear()
      localStorage.setItem(TRAIL_KEY, "humo")
      forgetForTests()
      create({ paint: "marea" })
      expect(used).toContain(PAINTS.marea.trail[2])
      localStorage.clear()
      forgetForTests()
    })

    it("with no aura there is nothing of it: no canvas, no frame, no clock", () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const s = create({ aura: "ninguna" })
      s.breathe(true)
      run(1)
      expect(auraCanvas()).toBeNull()
      expect(frames.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      vi.useRealTimers()
    })

    it("at rest it breathes slowly on a clock of its own, never on every frame, and only when it is let", () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const s = create({ aura: "halo" })
      run(1)
      expect(auraCanvas()!.style.visibility).toBe("visible")
      expect([frames.size, vi.getTimerCount()]).toEqual([0, 0])
      s.breathe(true)
      expect([frames.size, vi.getTimerCount()]).toEqual([0, 1])
      const beats = vi.spyOn(globalThis, "setTimeout")
      vi.advanceTimersByTime(1000)
      expect(beats.mock.calls.length).toBeGreaterThan(4)
      expect(beats.mock.calls.length).toBeLessThanOrEqual(20)
      expect(frames.size).toBe(0)
      s.breathe(false)
      expect(vi.getTimerCount()).toBe(0)
      vi.useRealTimers()
    })

    it.each<[string, (s: ShipEngine) => void]>([
      ["less motion", (s) => s.setReduced(true)],
      ["a slow device", (s) => s.setSimple(true)],
      ["the ship away", (s) => s.show(false)],
      ["no aura", (s) => s.setAura("ninguna")],
    ])("with %s it does not breathe", (_what, change) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const s = create({ aura: "orbita" })
      run(1)
      s.breathe(true)
      expect(vi.getTimerCount()).toBe(1)
      change(s)
      expect(vi.getTimerCount()).toBe(0)
      vi.useRealTimers()
    })

    it("squeezed where there is no room for it, the ship takes it off, and puts it on again", () => {
      const s = create({ aura: "prisma" })
      s.setSize(44, true)
      expect(auraCanvas()).toBeNull()
      s.setSize(96, false)
      expect(auraCanvas()!.style.visibility).toBe("visible")
    })

    it("flown and still again, nothing is asked for", () => {
      const s = create({ aura: "prisma" })
      s.take()
      s.steer({ helm: AHEAD })
      run(0.5)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(9)
      expect(frames.size).toBe(0)
    })

    it("goes out as the ship comes apart into a point, and comes back with it", async () => {
      const s = create({ aura: "halo" })
      const going = s.enter({ x: 520, y: 410 })
      run(0.3)
      expect(Number(auraCanvas()!.style.opacity)).toBeLessThan(0.3)
      run(1)
      await going
      expect(auraCanvas()!.style.visibility).toBe("hidden")
      const coming = s.leave({ x: 300, y: 300 }, 0)
      run(1)
      await coming
      expect(auraCanvas()!.style.opacity).toBe("1")
    })
  })

  describe("shown close, in its cabin", () => {
    const hull = () => host.querySelector<HTMLCanvasElement>("[data-part=ship]")!
    const middle = () => {
      const [, x, y] = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(hull().style.transform)!
      return { x: Number(x) + parseFloat(hull().style.width) / 2, y: Number(y) + parseFloat(hull().style.height) / 2 }
    }
    const BAY = { x: 720, y: 330, size: 300 }

    it("goes there from where it is without a jump, in the time of a control, and its own place waits for it", () => {
      const s = create({ size: 96 })
      s.present(BAY)
      let [last, far] = [{ x: 500, y: 400 }, 0]
      for (let i = 0; i < 24; i++) {
        run(1 / 60)
        const at = middle()
        far = Math.max(far, Math.hypot(at.x - last.x, at.y - last.y))
        last = at
      }
      expect(Math.abs(last.x - 720)).toBeLessThan(1)
      expect(Math.abs(last.y - 330)).toBeLessThan(1)
      expect(far).toBeLessThan(60)
      expect(s.frame).toMatchObject({ x: 500, y: 400, speed: 0 })
    })

    it("turns slowly while it is there, and coming back it is at rest where it was, as it was", () => {
      const s = create({ size: 96 })
      const small = hull().style.width
      s.present(BAY)
      run(1)
      expect(parseFloat(hull().style.width)).toBeGreaterThan(400)
      expect(frames.size).toBe(1)
      s.present(null)
      run(1)
      expect(frames.size).toBe(0)
      expect(hull().style.width).toBe(small)
      expect(Math.abs(middle().x - 500)).toBeLessThan(1)
      expect(s.frame).toMatchObject({ x: 500, y: 400, angle: 0 })
    })

    it("follows its place when the screen changes under it, at once", () => {
      const s = create()
      s.present(BAY)
      run(1)
      s.present({ ...BAY, x: 300, y: 240 })
      run(1 / 60)
      expect(Math.abs(middle().x - 300)).toBeLessThan(1)
    })

    it("taken from there, it flies from there", () => {
      const s = create({ size: 96 })
      s.present(BAY)
      run(1)
      s.take()
      expect(s.frame.x).toBeCloseTo(720, 0)
      s.steer({ helm: AHEAD })
      run(1)
      expect(Math.hypot(s.frame.x - 720, s.frame.y - 330)).toBeGreaterThan(20)
      expect(parseFloat(hull().style.width)).toBeLessThan(200)
      s.steer({ helm: { thrust: 0, turn: 0 } })
      run(9)
      expect(frames.size).toBe(0)
    })

    it("another ship, paint or aura is put on right there, and answers with its engines", () => {
      const s = create()
      s.present(BAY)
      run(1)
      expect(s.frame.particles).toBe(0)
      s.setPaint("marea")
      run(0.2)
      expect(s.frame.particles).toBeGreaterThan(5)
      run(3)
      expect(s.frame.particles).toBe(0)
      // A trail is shown for longer: its form needs time to be seen.
      s.setTrail("burbujas")
      run(1)
      expect(s.frame.particles).toBeGreaterThan(5)
      s.setShip("aro")
      s.setAura("orbita")
      run(0.1)
      expect(parseFloat(hull().style.width)).toBeGreaterThan(400)
      expect(host.querySelector<HTMLElement>("[data-part=aura]")!.style.visibility).toBe("visible")
      run(3)
      expect(s.frame.particles).toBe(0)
    })

    it("with less motion it is simply there, still, seen from its front corner", () => {
      const s = create({ reduced: true, aura: "prisma" })
      s.present(BAY)
      expect(Math.abs(middle().x - 720)).toBeLessThan(1)
      run(0.1)
      expect(frames.size).toBe(0)
      s.setPaint("jade")
      run(0.1)
      expect(s.frame.particles).toBe(0)
      expect(frames.size).toBe(0)
      s.present(null)
      expect(Math.abs(middle().x - 500)).toBeLessThan(1)
    })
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
