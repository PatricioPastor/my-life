import { afterEach, describe, expect, it, vi } from "vitest"
import { chosenTexture } from "./texture"

const lab = window as { __textura?: string }

afterEach(() => {
  delete lab.__textura
  vi.unstubAllEnvs()
  window.history.replaceState(null, "", "/")
})

describe("chosenTexture", () => {
  it("is the published one outside a lab build, whatever the address or the page says", () => {
    window.history.replaceState(null, "", "/?textura=2")
    expect(chosenTexture()).toBe(0)
    lab.__textura = "3"
    expect(chosenTexture()).toBe(0)
  })

  it("follows the address in a lab build, and keeps it when the address changes", () => {
    vi.stubEnv("NEXT_PUBLIC_SKY_LAB", "1")
    window.history.replaceState(null, "", "/?textura=2")
    expect(chosenTexture()).toBe(2)
    window.history.replaceState(null, "", "/")
    expect(chosenTexture()).toBe(2)
  })

  it("knows hoy, 1, 2 and 3, and nothing else", () => {
    vi.stubEnv("NEXT_PUBLIC_SKY_LAB", "1")
    for (const [name, texture] of [["hoy", 0], ["1", 1], ["2", 2], ["3", 3], ["4", 0], ["toString", 0]] as const) {
      lab.__textura = name
      expect(chosenTexture(), name).toBe(texture)
    }
  })
})
