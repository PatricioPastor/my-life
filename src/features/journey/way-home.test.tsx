import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WAY_HOME_AFTER_MS, WayHome } from "./way-home"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const button = () => screen.queryByRole("button", { name: "Volver al inicio" })

describe("the way back of an empty sky", () => {
  it("is offered a moment after the last star is out of sight, and goes with the first one that is back", async () => {
    const { rerender } = render(<WayHome lost onHome={() => {}} />)
    await advance(WAY_HOME_AFTER_MS - 50)
    expect(button()).toBeNull()
    await advance(100)
    expect(button()).toBeTruthy()
    rerender(<WayHome lost={false} onHome={() => {}} />)
    expect(button()!.closest("[data-leaving]")).not.toBeNull()
    await advance(300)
    expect(button()).toBeNull()
  })

  it("is not offered to someone who is only passing", async () => {
    const { rerender } = render(<WayHome lost onHome={() => {}} />)
    await advance(700)
    rerender(<WayHome lost={false} onHome={() => {}} />)
    await advance(700)
    rerender(<WayHome lost onHome={() => {}} />)
    await advance(700)
    expect(button()).toBeNull()
  })

  it("says whether it was the keyboard that pressed it, which loses the button as it goes", async () => {
    const onHome = vi.fn()
    render(<WayHome lost onHome={onHome} />)
    await advance(1200)
    fireEvent.click(button()!, { detail: 1 })
    fireEvent.click(button()!, { detail: 0 })
    expect(onHome.mock.calls).toEqual([[false], [true]])
  })
})
