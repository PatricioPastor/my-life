import { describe, expect, it } from "vitest"
import { FILM } from "./film-push"
import { createStir, type Stir } from "./stir"

const FRAME = 1 / 60
/** Moves the hand along `path` (CSS px by seconds) from `from` for `seconds`, and answers with the most it ever did. */
function move(stir: Stir, from: number, seconds: number, path: (t: number) => readonly [number, number]) {
  const most = { energy: 0, drag: 0 }
  const born = new Set<number>()
  for (let t = from; t < from + seconds - 1e-9; t += FRAME) {
    stir.step(FRAME, t, ...path(t), true)
    most.energy = Math.max(most.energy, stir.energy)
    most.drag = Math.max(most.drag, Math.hypot(stir.drag.x, stir.drag.y))
    for (let i = 0; i < FILM.rings; i++) if (stir.rings[i * 4 + 3] > 0) born.add(stir.rings[i * 4 + 2])
  }
  return { ...most, rings: [...born].sort((a, b) => a - b) }
}
const circle = (t: number) => [700 + 160 * Math.cos(t * 2.4), 450 + 112 * Math.sin(t * 2.4)] as const

describe("createStir", () => {
  it("does nothing until a hand moves, and the first place it is found is not a move", () => {
    const stir = createStir()
    stir.step(FRAME, 0, 900, 500, false)
    stir.step(FRAME, FRAME, 100, 100, true)
    stir.step(FRAME, 2 * FRAME, 100, 100, true)
    expect([stir.energy, stir.drag.x, stir.drag.y]).toEqual([0, 0, 0])
    expect(Array.from(stir.rings)).toEqual(new Array(FILM.rings * 4).fill(0))
  })

  it("answers at once to a move, and drags the film its way", () => {
    const stir = createStir()
    move(stir, 0, 0.3, (t) => [100 + 800 * t, 300])
    expect(stir.energy).toBeGreaterThan(0.6)
    expect(stir.drag.x).toBeGreaterThan(25)
    expect(Math.abs(stir.drag.y)).toBeLessThan(1)
    expect(stir.at.x).toBeGreaterThan(250)
  })

  it("a slow hand is felt too, and less than a fast one", () => {
    const [slow, fast] = [120, 900].map((speed) => move(createStir(), 0, 1, (t) => [100 + speed * t, 300]))
    expect(slow.drag).toBeGreaterThan(FILM.drag * 0.25)
    expect(slow.drag).toBeLessThan(fast.drag * 0.6)
  })

  it("follows a jerky pointer smoothly", () => {
    const stir = createStir()
    let [last, most] = [0, 0]
    for (let i = 0; i < 60; i++) {
      // It only reports every sixth frame, 60 px on.
      stir.step(FRAME, i * FRAME, 100 + Math.floor(i / 6) * 60, 300, true)
      if (i > 0) most = Math.max(most, stir.at.x - last)
      last = stir.at.x
    }
    expect(most).toBeLessThan(30)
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
      move(stir, seconds, 1.2, () => last)
      expect(stir.energy).toBeLessThan(0.06)
      expect(Math.hypot(stir.drag.x, stir.drag.y)).toBeLessThan(most.drag * 0.06)
    }
  })

  it("leaves a ring now and then while it goes, never one before the last but one is over", () => {
    const { rings } = move(createStir(), 0, 6, (t) => [600 * t, 200])
    expect(rings.length).toBeGreaterThan(4)
    for (let i = FILM.rings; i < rings.length; i++) expect(rings[i] - rings[i - FILM.rings]).toBeGreaterThanOrEqual(FILM.ringLasts - 1e-3)
  })

  it("leaves one last ring where it stops, and none when it hardly moved", () => {
    const stir = createStir()
    const stop = [300, 300] as const
    const { rings } = move(stir, 0, 2.5, (t) => (t < 0.25 ? [180 + 480 * t, 300] : stop))
    expect(rings).toHaveLength(1)
    expect(stir.rings[0]).toBeGreaterThan(280)
    expect(move(createStir(), 0, 2, (t) => [300 + Math.min(t, 0.2) * 40, 300]).rings).toHaveLength(0)
  })

  it("keeps its calm on a slow device", () => {
    const stir = createStir()
    let most = 0
    for (let t = 0; t < 4; t += 0.1) {
      stir.step(0.1, t, ...circle(t), true)
      most = Math.max(most, Math.hypot(stir.drag.x, stir.drag.y))
    }
    expect(most).toBeLessThan(FILM.drag * 1.3)
  })
})
