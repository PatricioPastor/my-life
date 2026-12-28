import { afterEach, describe, expect, it } from "vitest"
import { berthsFor } from "./calm-spot"
import { beneath, hitSize, isComing, movedHand, presses, type Hand } from "./grab"

const SCREENS = [[1440, 900], [1920, 1080], [1024, 768], [390, 844]] as const
const REACTS_S = 0.12

describe("the target of the ship", () => {
  it("is its whole shape and a margin, never under 56 px, and at rest it stays inside the room the ship keeps", () => {
    for (const [width, height] of SCREENS) {
      for (const berth of berthsFor({ width, height })) {
        const hit = hitSize(berth.size)
        expect(hit).toBeGreaterThanOrEqual(56)
        expect(hit).toBeGreaterThanOrEqual(berth.size * 1.12 + 12)
        if (!berth.bare) expect(hit / 2).toBeLessThanOrEqual(berth.radius + berth.air)
      }
    }
  })

  it.each(SCREENS)("is caught by the first press of a hand from any side, at %i x %i, while the ship drifts", (width, height) => {
    const { size } = berthsFor({ width, height })[0]
    const hit = hitSize(size)
    let [tries, caught] = [0, 0]
    for (let k = 0; k < 720; k++) {
      // A small, repeatable spread of ways in, speeds, drifts and aims.
      const [from, way] = [(k * 137.5 * Math.PI) / 180, (k * 53.7 * Math.PI) / 180]
      const drift = 60 + (k % 7) * 12
      const ship = { x: width / 2, y: height / 2 }
      const start = { x: ship.x + Math.cos(from) * 420, y: ship.y + Math.sin(from) * 420 }
      const lasts = 0.45 + (k % 5) * 0.12
      // The hand corrects its way by where it saw the ship 150 ms before, and lands a little off the middle.
      const off = { x: Math.sin(k * 1.7) * size * 0.28, y: Math.cos(k * 2.3) * size * 0.2 }
      const seen: { x: number; y: number }[] = []
      let speed = drift
      let waiting = false
      let hand: Hand | null = null
      for (let t = 0; t < lasts + REACTS_S; t += 1 / 60) {
        seen.push({ ...ship })
        const aim = seen[Math.max(seen.length - 10, 0)]!
        const s = Math.min(t / lasts, 1)
        const eased = s * s * (3 - 2 * s)
        const to = { x: start.x + (aim.x + off.x - start.x) * eased, y: start.y + (aim.y + off.y - start.y) * eased }
        hand = movedHand(hand, to, t * 1000)
        waiting = isComing(hand, ship, hit, t * 1000, { waiting, leaving: false })
        speed = waiting ? Math.max(speed - 620 / 60, 0) : drift
        ship.x += (Math.cos(way) * speed) / 60
        ship.y += (Math.sin(way) * speed) / 60
      }
      tries++
      if (Math.hypot(hand!.x - ship.x, hand!.y - ship.y) <= hit / 2) caught++
    }
    expect(caught / tries).toBeGreaterThanOrEqual(0.98)
  })
})

describe("whether someone is coming", () => {
  const ship = { x: 500, y: 500 }
  const coming = (x: number, over: { waiting?: boolean; leaving?: boolean } = {}, now = 100) =>
    isComing({ x, y: 500, at: 0, vx: 0, vy: 0 }, ship, 124, now, { waiting: false, leaving: false, ...over })

  it("is told from far enough to stop in time, and is not taken back at the edge of it", () => {
    expect(coming(500 + 62 + 100)).toBe(true)
    expect(coming(500 + 62 + 130)).toBe(false)
    expect(coming(500 + 62 + 130, { waiting: true })).toBe(true)
    expect(isComing(null, ship, 124, 0, { waiting: true, leaving: false })).toBe(false)
  })

  it("is told sooner of a hand that comes fast and straight, and not of one that goes by", () => {
    const hand = (vx: number, vy: number) => isComing({ x: 780, y: 500, at: 90, vx, vy }, ship, 124, 100, { waiting: false, leaving: false })
    expect(hand(-600, 0)).toBe(true)
    expect(hand(600, 0)).toBe(false)
    expect(hand(-300, 500)).toBe(false)
    expect(hand(-100, 0)).toBe(false)
  })

  it("does not hold a ship that is getting out of the way, unless the pointer is right on it", () => {
    expect(coming(500 + 62 + 40, { leaving: true })).toBe(false)
    expect(coming(500 + 40, { leaving: true })).toBe(true)
  })

  it("is over for a pointer that was left beside it, not for one left on it", () => {
    expect(coming(500 + 62 + 40, {}, 5000)).toBe(false)
    expect(coming(520, {}, 5000)).toBe(true)
  })
})

describe("what the ship is over", () => {
  afterEach(() => {
    document.body.innerHTML = ""
    Reflect.deleteProperty(document, "elementsFromPoint")
  })
  const under = (html: string) => {
    document.body.innerHTML = `<div data-ship-ui><button id="ship"></button></div>${html}<div id="sky"></div>`
    document.elementsFromPoint = () => [...document.querySelectorAll("#ship, [data-under], #sky")]
    return beneath(document, 1, 1)
  }

  it("is a star, a control or words, and never the ship itself or the empty sky", () => {
    expect(under("")).toBeNull()
    const star = under(`<button id="star"><span data-under>Ahora</span></button>`)!
    expect(star.id).toBe("star")
    expect(presses(star)).toBe(true)
    const words = under(`<p id="text" data-under>Un relato</p>`)!
    expect(words.id).toBe("text")
    expect(presses(words)).toBe(false)
  })
})
