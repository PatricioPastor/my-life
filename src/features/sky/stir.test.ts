import { describe, expect, it } from "vitest"
import { DROPS, createStir, type Stir } from "./stir"

const FRAME = 1 / 60
/** Moves the hand along `path` (CSS px by seconds) from `from` for `seconds`, and answers with the most it ever did. */
function move(stir: Stir, from: number, seconds: number, path: (t: number) => readonly [number, number]) {
  const most = { energy: 0, drag: 0, turn: 0 }
  for (let t = from; t < from + seconds - 1e-9; t += FRAME) {
    stir.step(FRAME, t, ...path(t), true)
    most.energy = Math.max(most.energy, stir.energy)
    most.drag = Math.max(most.drag, Math.hypot(stir.drag.x, stir.drag.y))
    most.turn = Math.max(most.turn, Math.abs(stir.turn))
  }
  return most
}
const circle = (t: number) => [700 + 160 * Math.cos(t * 2.4), 450 + 112 * Math.sin(t * 2.4)] as const

describe("createStir", () => {
  it("does nothing until a hand moves, and the first place it is found is not a move", () => {
    const stir = createStir()
    stir.step(FRAME, 0, 900, 500, false)
    stir.step(FRAME, FRAME, 100, 100, true)
    stir.step(FRAME, 2 * FRAME, 100, 100, true)
    expect([stir.energy, stir.drag.x, stir.drag.y, stir.turn, stir.left(1)]).toEqual([0, 0, 0, 0, 0])
  })

  it("answers at once to a move, and drags the gas its way", () => {
    const stir = createStir()
    move(stir, 0, 0.25, (t) => [100 + 800 * t, 300])
    expect(stir.energy).toBeGreaterThan(0.7)
    expect(stir.drag.x).toBeGreaterThan(30)
    expect(Math.abs(stir.drag.y)).toBeLessThan(1)
    expect(stir.at.x).toBeGreaterThan(280)
  })

  it("never adds up: ten seconds of circles do no more than the first two", () => {
    const stir = createStir()
    const first = move(stir, 0, 2, circle)
    const later = move(stir, 2, 8, circle)
    expect(later.energy).toBeLessThanOrEqual(first.energy * 1.01)
    expect(later.drag).toBeLessThanOrEqual(first.drag * 1.05)
    expect(first.energy).toBeLessThanOrEqual(1)
  })

  it("is gone about a second after the hand stops, however long it had been moving", () => {
    for (const seconds of [0.5, 10]) {
      const stir = createStir()
      const most = move(stir, 0, seconds, circle)
      const last = circle(seconds - FRAME)
      move(stir, seconds, 1.1, () => last)
      expect(stir.energy).toBeLessThan(0.05)
      expect(Math.hypot(stir.drag.x, stir.drag.y)).toBeLessThan(most.drag * 0.05)
      expect(Math.abs(stir.turn)).toBeLessThan(most.turn * 0.08)
      expect(stir.left(seconds + 1.6)).toBe(0)
    }
  })

  it("turns the gas the way the hand goes round", () => {
    const [one, other] = [createStir(), createStir()]
    move(one, 0, 1, circle)
    move(other, 0, 1, (t) => circle(-t))
    expect(one.turn).toBeGreaterThan(0.3)
    expect(other.turn).toBeLessThan(-0.3)
  })

  it("leaves a few drops along its way, the oldest replaced first", () => {
    const stir = createStir()
    move(stir, 0, 3, (t) => [600 * t, 200])
    const at = Array.from({ length: DROPS }, (_, i) => stir.drops[i * 4])
    expect(new Set(at).size).toBe(DROPS)
    expect(Math.max(...at) - Math.min(...at)).toBeLessThan(900)
    expect(stir.left(3)).toBe(DROPS)
  })

  it("keeps its calm on a slow device", () => {
    const stir = createStir()
    for (let t = 0; t < 4; t += 0.1) stir.step(0.1, t, ...circle(t), true)
    expect(Math.hypot(stir.drag.x, stir.drag.y)).toBeLessThan(260)
  })
})
