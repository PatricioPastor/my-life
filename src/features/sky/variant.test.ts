import { afterEach, describe, expect, it, vi } from "vitest"
import { chosenSky, prismaticPortal } from "./variant"

const lab = window as { __sky?: string }

afterEach(() => {
  delete lab.__sky
  vi.unstubAllEnvs()
  window.history.replaceState(null, "", "/")
})

describe("chosenSky", () => {
  it("is Prisma, whatever the page is told, outside a lab build", () => {
    expect(chosenSky()).toBe("prisma")
    lab.__sky = "C"
    expect(chosenSky()).toBe("prisma")
    expect(prismaticPortal()).toBe(false)
  })

  it("follows the injected global in a lab build, and is Prisma for anything unknown", () => {
    vi.stubEnv("NEXT_PUBLIC_SKY_LAB", "1")
    expect(chosenSky()).toBe("prisma")
    expect(prismaticPortal()).toBe(true)
    lab.__sky = "B"
    expect(chosenSky()).toBe("nacar")
    lab.__sky = "C"
    expect(chosenSky()).toBe("aurora")
    lab.__sky = "hoy"
    expect(chosenSky()).toBe("ember")
    expect(prismaticPortal()).toBe(false)
    lab.__sky = "toString"
    expect(chosenSky()).toBe("prisma")
  })

  it("takes it from the address too, only in a lab build, and keeps it when the address changes", () => {
    window.history.replaceState(null, "", "/?cielo=B")
    expect(chosenSky()).toBe("prisma")
    vi.stubEnv("NEXT_PUBLIC_SKY_LAB", "1")
    expect(chosenSky()).toBe("nacar")
    window.history.replaceState(null, "", "/")
    expect(chosenSky()).toBe("nacar")
  })
})
