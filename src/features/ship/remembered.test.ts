import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  chooseShip, chosenShip, followsMouse, forgetForTests, MOUSE_KEY, setFollowsMouse, setSoundOn, SHIP_KEY, SOUND_KEY, soundOn, subscribeShip, subscribeSoundOn,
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
  })
})
