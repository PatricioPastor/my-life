import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { viewMatrix } from "@/features/ship/solid/projection"
import { goldTone, HUE, hueTone, WHITE } from "./looks"
import { createRockPainter, createSheets } from "./rock-painter"
import { rockShape, SHAPES } from "./shapes"

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => {}, set: () => true })) as never)
})
afterEach(() => vi.restoreAllMocks())

it.each(Array.from({ length: SHAPES }, (_, i) => i))("half of rock %i shows its geode from the first time it is drawn", (shape) => {
  const solid = rockShape(shape, "right")
  // The pose, of a few, that turns the bare face most toward the eye.
  let [best, pose] = [-Infinity, { heading: 0, pitch: 0, roll: 0 }]
  for (let h = 0; h < 6.2; h += 0.4) {
    for (let r = 0; r < 6.2; r += 0.4) {
      const m = viewMatrix({ heading: h, pitch: 0, roll: r })
      const facing = m[6] * solid.cut!.n[0] + m[7] * solid.cut!.n[1] + m[8] * solid.cut!.n[2]
      if (facing > best) [best, pose] = [facing, { heading: h, pitch: 0, roll: r }]
    }
  }
  const painter = createRockPainter(document.createElement("canvas"), createSheets(document, 1), solid, 80, 1)!
  painter.draw(pose, null, 1)
  const shards = painter.shards()
  // No hole in its middle, and its bands have the colours of the prism.
  expect(shards.some((s) => Math.hypot(s.x, s.y) < 8)).toBe(true)
  expect(shards.filter((s) => s.tone >= HUE).length).toBeGreaterThan(shards.length * 0.3)
})

it.each(Array.from({ length: SHAPES }, (_, i) => i))("rock %i is stone with a little gold, and shows light only once it is cracked", (shape) => {
  const pose = { heading: 0.7, pitch: 0.3, roll: 0.5 }
  const painter = createRockPainter(document.createElement("canvas"), createSheets(document, 1), rockShape(shape, "whole"), 88, 1)!
  const isLight = (tone: number) => tone >= WHITE && tone < goldTone(0)
  painter.draw(pose, null, 1)
  const whole = painter.shards()
  const gold = whole.filter((s) => s.tone >= goldTone(0)).length / whole.length
  expect(gold).toBeGreaterThan(0.03)
  expect(gold).toBeLessThan(0.25)
  expect(whole.some((s) => isLight(s.tone))).toBe(false)
  painter.draw(pose, { at: [0, 0, 1], ways: [[1, 0, 0], [0, 1, 0]], reach: 2.4, flash: 0 }, 2)
  expect(painter.shards().some((s) => isLight(s.tone))).toBe(true)
  expect(goldTone(0)).toBeGreaterThan(hueTone(5, 3))
})
