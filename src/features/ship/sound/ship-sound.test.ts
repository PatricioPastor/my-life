import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SHIPS } from "../ships/catalog"
import { FakeContext, type FakeNode } from "./fake-audio"
import { createShipSound, FADE_S, MAX_LEVEL, OUTPUT, type ShipSound } from "./ship-sound"

const { timbre } = SHIPS.ballena
let contexts: FakeContext[]
let on: boolean
let notify: () => void
let hidden: boolean

const create = () => {
  const context = new FakeContext()
  contexts.push(context)
  return context as unknown as AudioContext
}
const made: ShipSound[] = []
const sound = () => {
  const s = createShipSound({ create, enabled: () => on, subscribe: (f) => ((notify = f), () => (notify = () => {})) })
  made.push(s)
  return s
}

/** The gain everything goes through before the limiter. */
const master = (c: FakeContext) => c.nodes.find((n) => n.to.some((t) => t.kind === "limiter"))!
const level = (c: FakeContext) => master(c).gain.calls.at(-1)!.value
const sources = (c: FakeContext) => c.nodes.filter((n) => n.kind === "oscillator" || n.kind === "noise")
const hide = (value: boolean) => {
  hidden = value
  document.dispatchEvent(new Event("visibilitychange"))
}

beforeEach(() => {
  vi.useFakeTimers()
  contexts = []
  on = true
  hidden = false
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden)
})
afterEach(() => {
  for (const s of made.splice(0)) s.dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("the ship's sound", () => {
  it("creates nothing until the visitor takes the controls", () => {
    const s = sound()
    s.update({ thrust: 1, speed: 1, near: 1 })
    s.play("bump", 1)
    s.hush(true)
    s.hush(false)
    hide(true)
    hide(false)
    expect(contexts).toHaveLength(0)
    s.start(timbre)
    s.start(timbre)
    expect(contexts).toHaveLength(1)
    expect(contexts[0].resume).toHaveBeenCalled()
  })

  it("sends everything through one low level and a limiter, and fades in", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    const limiter = c.nodes.find((n) => n.kind === "limiter")!
    // A browser's limiter raises what goes through it, so the level that counts comes after it.
    const out = c.nodes.filter((n) => n.to.includes(c.destination))
    expect(limiter.to).toEqual(out)
    expect(out).toHaveLength(1)
    expect(out[0].gain.value).toBe(OUTPUT)
    expect(OUTPUT).toBeLessThanOrEqual(0.3)
    expect(limiter.threshold.value).toBeLessThanOrEqual(-18)
    expect(limiter.ratio.value).toBeGreaterThanOrEqual(12)
    const { calls } = master(c).gain
    expect(calls[0]).toMatchObject({ how: "set", value: 0 })
    expect(calls.at(-1)).toMatchObject({ how: "target", value: MAX_LEVEL })
    expect(MAX_LEVEL).toBeLessThanOrEqual(0.2)
  })

  it("never jumps a level: thrust, speed and nearness only move targets", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    const before = c.nodes.map((n) => n.gain.calls.length)
    s.update({ thrust: 1, speed: 0.8, near: 0.5 })
    const later = c.nodes.flatMap((n, i) => n.gain.calls.slice(before[i]))
    expect(later.length).toBeGreaterThan(0)
    expect(later.every((call) => call.how === "target")).toBe(true)
    // An engine that works harder is higher and louder.
    const pitch = () => Math.min(...c.nodes.filter((n) => n.kind === "oscillator").map((n) => n.frequency.value))
    const fast = pitch()
    s.update({ thrust: 0, speed: 0, near: 0 })
    expect(pitch()).toBeLessThan(fast)
  })

  it("the drift and the boost each have a layer of their own, quieter than the engine at full, that comes and goes softly", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    const gains = () => c.nodes.filter((n) => n.kind === "gain").map((n) => n.gain.value)
    const flight = { thrust: 1, speed: 1, near: 0 }
    s.update(flight)
    const plain = gains()
    s.update({ ...flight, drift: 0, boost: 0 })
    expect(gains()).toEqual(plain)
    const louder = (more: { drift?: number; boost?: number }) => {
      const before = c.nodes.map((n) => n.gain.calls.length)
      s.update({ ...flight, ...more })
      expect(c.nodes.flatMap((n, i) => n.gain.calls.slice(before[i])).every((call) => call.how === "target")).toBe(true)
      const which = gains().flatMap((v, i) => (v > plain[i]! + 0.01 ? [i] : []))
      return { which, most: Math.max(...which.map((i) => gains()[i]!)) }
    }
    const [drift, boost] = [louder({ drift: 1 }), louder({ boost: 1 })]
    expect(drift.which).toHaveLength(1)
    expect(boost.which).toHaveLength(1)
    expect(drift.which).not.toEqual(boost.which)
    const engine = Math.max(...plain.filter((_, i) => c.nodes.filter((n) => n.kind === "gain")[i] !== master(c) && plain[i] !== OUTPUT))
    expect(Math.max(drift.most, boost.most)).toBeLessThan(engine)
    s.update({ ...flight, drift: 0, boost: 0 })
    expect(gains()).toEqual(plain)
  })

  it("every short sound starts and ends at silence, and lets its nodes go", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    for (const name of ["brake", "bump", "enter", "leave", "shot", "crack", "glass", "inward", "tear", "seal"] as const) {
      const from = c.nodes.length
      s.play(name, 1)
      const added = c.nodes.slice(from)
      const played = added.filter((n) => n.kind === "oscillator" || n.kind === "noise")
      expect(played.length, name).toBeGreaterThan(0)
      for (const n of played) {
        expect(n.stop, name).toHaveBeenCalledTimes(1)
        n.onended?.()
        expect(n.disconnect, name).toHaveBeenCalled()
      }
      const envelopes = added.filter((n) => n.kind === "gain")
      expect(envelopes.length, name).toBeGreaterThan(0)
      for (const n of envelopes) {
        expect(n.gain.calls[0].value, name).toBeLessThanOrEqual(0.0001)
        expect(n.gain.calls.at(-1)!.value, name).toBeLessThanOrEqual(0.0001)
      }
    }
  })

  it("a shot sounds like its ship, softer than a bump, and what it rings always has the same note", () => {
    const shot = (id: keyof typeof SHIPS) => {
      const s = sound()
      s.start(SHIPS[id].timbre)
      const c = contexts.at(-1)!
      const from = c.nodes.length
      s.play("shot", 1)
      const added = c.nodes.slice(from)
      const loud = (kind: FakeNode[]) => Math.max(...kind.filter((n) => n.kind === "gain").flatMap((n) => n.gain.calls.map((k) => k.value)))
      const quiet = loud(added)
      const next = c.nodes.length
      s.play("bump", 1)
      expect(quiet, id).toBeLessThan(loud(c.nodes.slice(next)) * 0.5)
      return JSON.stringify(added.filter((n) => n.kind === "oscillator").map((n) => [n.type, n.frequency.calls[0].value]))
    }
    expect(new Set((Object.keys(SHIPS) as (keyof typeof SHIPS)[]).map(shot)).size).toBe(4)
    const s = sound()
    s.start(timbre)
    const c = contexts.at(-1)!
    const pitches = (note: number) => {
      c.currentTime += 1
      const from = c.nodes.length
      s.ring(note)
      return c.nodes.slice(from).filter((n) => n.kind === "oscillator").map((n) => n.frequency.calls[0].value)
    }
    const first = pitches(0)
    expect(first.length).toBeGreaterThan(0)
    expect(pitches(1)).not.toEqual(first)
    expect(pitches(0)).toEqual(first)
    // Many at once are one.
    const from = c.nodes.length
    s.ring(2)
    expect(c.nodes).toHaveLength(from)
  })

  it("rocks and disc portals are quieter than a bump, and a portal is the lowest of all", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    const played = (name: Parameters<ShipSound["play"]>[0]) => {
      const from = c.nodes.length
      s.play(name, 1)
      const added = c.nodes.slice(from)
      return {
        loudest: Math.max(...added.filter((n) => n.kind === "gain").flatMap((n) => n.gain.calls.map((k) => k.value))),
        lowest: Math.min(...added.filter((n) => n.kind === "oscillator").flatMap((n) => n.frequency.calls.map((k) => k.value))),
      }
    }
    const bump = played("bump").loudest
    for (const name of ["crack", "glass", "inward", "tear", "seal"] as const) expect(played(name).loudest, name).toBeLessThan(bump * 0.6)
    expect(played("tear").lowest).toBeLessThan(120)
    expect(played("seal").lowest).toBeLessThan(120)
    expect(played("glass").lowest).toBeGreaterThan(400)
  })

  it("fades out when released, then stops every source and closes", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    s.stop()
    expect(master(c).gain.calls.at(-1)).toMatchObject({ how: "target", value: 0 })
    expect(c.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(FADE_S * 1000 + 100)
    expect(c.close).toHaveBeenCalledTimes(1)
    for (const n of sources(c)) expect(n.stop).toHaveBeenCalled()
    s.start(timbre)
    expect(contexts).toHaveLength(2)
  })

  it("taking the controls again while it fades keeps the same one", () => {
    const s = sound()
    s.start(timbre)
    s.stop()
    vi.advanceTimersByTime(60)
    s.start(timbre)
    vi.advanceTimersByTime(2000)
    expect(contexts).toHaveLength(1)
    expect(contexts[0].close).not.toHaveBeenCalled()
    expect(level(contexts[0])).toBe(MAX_LEVEL)
  })

  it("goes quiet in a hidden tab and comes back with it", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    hide(true)
    expect(level(c)).toBe(0)
    expect(c.suspend).not.toHaveBeenCalled()
    vi.advanceTimersByTime(FADE_S * 1000 + 100)
    expect(c.suspend).toHaveBeenCalledTimes(1)
    hide(false)
    expect(c.resume).toHaveBeenCalledTimes(2)
    expect(level(c)).toBe(MAX_LEVEL)
  })

  it("is silent while something else is heard", () => {
    const s = sound()
    s.hush(true)
    s.start(timbre)
    const [c] = contexts
    expect(level(c)).toBe(0)
    const before = c.nodes.length
    s.play("bump", 1)
    expect(c.nodes).toHaveLength(before)
    s.hush(false)
    expect(level(c)).toBe(MAX_LEVEL)
    s.hush(true)
    expect(level(c)).toBe(0)
  })

  it("switched off it makes nothing; the switch works while flying", () => {
    on = false
    const s = sound()
    s.start(timbre)
    s.choose(timbre)
    expect(contexts).toHaveLength(0)
    on = true
    notify()
    expect(contexts).toHaveLength(1)
    on = false
    notify()
    expect(level(contexts[0])).toBe(0)
    vi.advanceTimersByTime(FADE_S * 1000 + 100)
    expect(contexts[0].close).toHaveBeenCalledTimes(1)
  })

  it("choosing a ship is heard once and everything is released after", () => {
    const s = sound()
    s.choose(timbre)
    expect(contexts).toHaveLength(1)
    vi.advanceTimersByTime(200)
    s.choose(SHIPS.grillo.timbre)
    expect(contexts).toHaveLength(1)
    vi.advanceTimersByTime(5000)
    expect(contexts[0].close).toHaveBeenCalledTimes(1)
  })

  it("giving the controls back right after choosing silences the engine, not the notes", () => {
    const s = sound()
    s.start(timbre)
    const [c] = contexts
    const engine = sources(c)
    s.choose(timbre)
    s.stop()
    for (const n of engine) expect(n.stop).toHaveBeenCalledTimes(1)
    expect(level(c)).toBe(MAX_LEVEL)
    vi.advanceTimersByTime(3000)
    expect(c.close).toHaveBeenCalledTimes(1)
  })

  it("each ship has its own voice", () => {
    const voice = (id: keyof typeof SHIPS) => {
      const s = sound()
      s.start(SHIPS[id].timbre)
      const c = contexts.at(-1)!
      return JSON.stringify(c.nodes.filter((n: FakeNode) => n.kind === "oscillator").map((n) => [n.type, n.frequency.value]))
    }
    expect(new Set((Object.keys(SHIPS) as (keyof typeof SHIPS)[]).map(voice)).size).toBe(4)
  })

  it("disposing closes at once and stops listening", () => {
    const s = sound()
    s.start(timbre)
    s.dispose()
    expect(contexts[0].close).toHaveBeenCalledTimes(1)
    hide(true)
    hide(false)
    s.start(timbre)
    expect(contexts).toHaveLength(1)
  })

  it("a browser with no sound flies in silence", () => {
    const s = createShipSound({
      create: () => { throw new Error("no audio") }, enabled: () => true, subscribe: () => () => {},
    })
    expect(() => {
      s.start(timbre)
      s.update({ thrust: 1, speed: 1, near: 0 })
      s.play("bump", 1)
      s.choose(timbre)
      s.stop()
      s.dispose()
    }).not.toThrow()
  })
})
