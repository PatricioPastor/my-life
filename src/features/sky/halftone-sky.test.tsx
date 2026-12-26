import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { fakeGl } from "./fake-gl"
import { HalftoneSky } from "./halftone-sky"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("HalftoneSky", () => {
  it("shows the gradient fallback when WebGL2 is unavailable", () => {
    // jsdom has no WebGL: getContext returns null.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(<HalftoneSky preset="solar" />)
    expect(screen.getByTestId("sky-fallback")).toBeTruthy()
  })

  it("defaults to the ember sky", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(<HalftoneSky />)
    // jsdom drops the gradients it cannot parse and keeps the void the fallback ends on.
    const bg = screen.getByTestId("sky-fallback").getAttribute("style") ?? ""
    expect(bg).toContain("rgb(10, 6, 0)")
    expect(bg).not.toContain("rgb(25, 25, 35)")
  })

  it("is ready at once with its fallback, so nothing waits for a sky that will not come", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    const onReady = vi.fn()
    const onUnavailable = vi.fn()
    render(<HalftoneSky onReady={onReady} onUnavailable={onUnavailable} />)
    expect(onUnavailable).toHaveBeenCalledTimes(1)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it("is ready only once the first frame is drawn", async () => {
    const fake = fakeGl()
    fake.outcome.linked = false
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake.gl as never)
    const onReady = vi.fn()
    render(<HalftoneSky hidden onReady={onReady} />)
    await new Promise((r) => setTimeout(r, 60))
    expect(onReady).not.toHaveBeenCalled()
    fake.outcome.linked = true
    await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
    expect(fake.draws.length).toBeGreaterThan(0)
    expect(screen.queryByTestId("sky-fallback")).toBeNull()
  })

  it("falls back to the gradient, and is ready, when the shader fails later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const fake = fakeGl()
    fake.outcome.valid = () => false
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake.gl as never)
    const onReady = vi.fn()
    render(<HalftoneSky hidden onReady={onReady} />)
    await vi.waitFor(() => expect(screen.getByTestId("sky-fallback")).toBeTruthy())
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it("renders its children inside the stage", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(
      <HalftoneSky>
        <button type="button">Stories</button>
      </HalftoneSky>,
    )
    expect(screen.getByRole("button", { name: "Stories" })).toBeTruthy()
  })
})
