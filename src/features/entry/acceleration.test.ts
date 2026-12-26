import { afterEach, describe, expect, it, vi } from "vitest"
import type { RendererInfo } from "@/features/onboarding/gpu"

const probe = vi.fn<() => RendererInfo>()
vi.mock("@/features/onboarding/gpu-probe", () => ({ probeRenderer: () => probe() }))
const { detectAcceleration } = await import("./acceleration")

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"

afterEach(() => vi.unstubAllGlobals())

const withAgent = (userAgent: string) => vi.stubGlobal("navigator", { userAgent })

describe("detectAcceleration", () => {
  it("plays the full portal on a hardware renderer, and when the renderer is masked", () => {
    withAgent(CHROME)
    probe.mockReturnValue({ webgl2: true, renderer: "ANGLE (NVIDIA GeForce)" })
    expect(detectAcceleration()).toBe("full")
    probe.mockReturnValue({ webgl2: true })
    expect(detectAcceleration()).toBe("full")
  })

  it("plays the light version on a software renderer or without WebGL2", () => {
    withAgent(CHROME)
    probe.mockReturnValue({ webgl2: true, renderer: "SwiftShader" })
    expect(detectAcceleration()).toBe("light")
    probe.mockReturnValue({ webgl2: false })
    expect(detectAcceleration()).toBe("light")
  })

  it("trusts Safari, which has no toggle to suggest, as the hardware step does", () => {
    withAgent(SAFARI)
    probe.mockReturnValue({ webgl2: true, renderer: "Apple software renderer" })
    expect(detectAcceleration()).toBe("full")
  })
})
