import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  AURA_KEY, chooseAura, choosePaint, chooseShip, chosenAura, chosenPaint, chosenShip, followsMouse, forgetForTests, MOUSE_KEY, PAINT_KEY, setFollowsMouse, setSoundOn, SHIP_KEY, SOUND_KEY, soundOn, subscribeAura, subscribePaint, subscribeShip, subscribeSoundOn,
} from "./remembered"

beforeEach(() => {
  localStorage.clear()
  forgetForTests()
})
afterEach(() => vi.restoreAllMocks())

describe("what the device remembers of the ship", () => {
  it("keeps the chosen ship and tells whoever is listening, once per change", () => {
    const heard = vi.fn()
    const stop = subscribeShip(heard)
    expect(chosenShip()).toBe("ballena")
    chooseShip("aro")
    chooseShip("aro")
    expect(heard).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(SHIP_KEY)).toBe("aro")
    forgetForTests()
    expect(chosenShip()).toBe("aro")
    stop()
    chooseShip("mula")
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("a ship that does not exist is the first one", () => {
    localStorage.setItem(SHIP_KEY, "destructor")
    expect(chosenShip()).toBe("ballena")
  })

  it("keeps the paint and the aura, and says when they change", () => {
    const [paint, aura] = [vi.fn(), vi.fn()]
    subscribePaint(paint)
    subscribeAura(aura)
    expect([chosenPaint(), chosenAura()]).toEqual(["nacar", "ninguna"])
    choosePaint("jade")
    chooseAura("orbita")
    chooseAura("orbita")
    expect([paint.mock.calls.length, aura.mock.calls.length]).toEqual([1, 1])
    expect([localStorage.getItem(PAINT_KEY), localStorage.getItem(AURA_KEY)]).toEqual(["jade", "orbita"])
    forgetForTests()
    expect([chosenPaint(), chosenAura()]).toEqual(["jade", "orbita"])
  })

  it("a paint or an aura of another time is the first one", () => {
    localStorage.setItem(PAINT_KEY, "oro")
    localStorage.setItem(AURA_KEY, "")
    expect([chosenPaint(), chosenAura()]).toEqual(["nacar", "ninguna"])
  })

  it("keeps the sound's switch, on until it is turned off", () => {
    const heard = vi.fn()
    subscribeSoundOn(heard)
    expect(soundOn()).toBe(true)
    setSoundOn(false)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(SOUND_KEY)).toBe("off")
    forgetForTests()
    expect(soundOn()).toBe(false)
  })

  it("the mouse does not lead the ship until that is turned on, and it is kept", () => {
    expect(followsMouse()).toBe(false)
    setFollowsMouse(true)
    expect(localStorage.getItem(MOUSE_KEY)).toBe("on")
    forgetForTests()
    expect(followsMouse()).toBe(true)
  })

  it("with storage blocked, the choice lasts the visit", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked") })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked") })
    expect(chosenShip()).toBe("ballena")
    expect(() => chooseShip("grillo")).not.toThrow()
    expect(chosenShip()).toBe("grillo")
    expect(() => (choosePaint("noche"), chooseAura("halo"))).not.toThrow()
    expect([chosenPaint(), chosenAura()]).toEqual(["noche", "halo"])
  })
})
