import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { forgetSeenForTests } from "@/shared/lib/seen"
import { EXPLORED_KEY, ExploreHint } from "./explore-hint"

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  forgetSeenForTests()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const hint = () => screen.queryByText("Arrastra para explorar")

describe("ExploreHint", () => {
  it("comes up once, shortly after the sky is there, and goes by itself", async () => {
    render(<ExploreHint explored={false} />)
    expect(hint()).toBeNull()
    await advance(2000)
    expect(hint()).toBeTruthy()
    await advance(7000)
    await advance(300)
    expect(hint()).toBeNull()
    cleanup()
    render(<ExploreHint explored={false} />)
    await advance(20_000)
    expect(hint()).toBeNull()
  })

  it("goes at the first use, and never comes for someone who already moved the sky", async () => {
    const { rerender } = render(<ExploreHint explored={false} />)
    await advance(2000)
    expect(hint()).toBeTruthy()
    rerender(<ExploreHint explored />)
    await advance(400)
    expect(hint()).toBeNull()
    cleanup()
    localStorage.clear()
    forgetSeenForTests()
    render(<ExploreHint explored />)
    await advance(20_000)
    expect(hint()).toBeNull()
    expect(localStorage.getItem(EXPLORED_KEY)).not.toBeNull()
  })

  it("takes no pointer, and says when it is there so the memory star's label stays off it", async () => {
    const onShown = vi.fn()
    render(<ExploreHint explored={false} onShown={onShown} />)
    await advance(2000)
    expect(hint()!.closest(".pointer-events-none")).not.toBeNull()
    expect(onShown).toHaveBeenLastCalledWith(true)
    await advance(7000)
    await advance(300)
    expect(onShown).toHaveBeenLastCalledWith(false)
  })

  it("works with storage blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    render(<ExploreHint explored={false} />)
    await advance(2000)
    expect(hint()).toBeTruthy()
  })
})
