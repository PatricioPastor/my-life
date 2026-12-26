import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))

import { Onboarding } from "./onboarding"
import { initialOnboarding, type OnboardingState } from "./onboarding-machine"
import { STORY } from "./story-fixture"

afterEach(() => {
  cleanup()
  track.mockReset()
})

const at = (phase: OnboardingState["phase"]): OnboardingState => ({ ...initialOnboarding, phase })

describe("Onboarding", () => {
  it("has no greeting and no question: the two phrases only, the current one active", () => {
    render(<Onboarding story={STORY} state={at("life")} dispatch={vi.fn()} />)
    expect(document.querySelectorAll(".ob-line")).toHaveLength(2)
    expect(screen.getByText("esta, es mi vida").closest(".ob-line")!.getAttribute("data-on")).toBe("true")
    expect(screen.getByText("pero narrada de una forma diferente").closest(".ob-line")!.getAttribute("aria-hidden")).toBe("true")
    for (const gone of ["buenoniaa", "buenanochee", "¿qué te trae por acá?", "Mi trabajo", "Mi historia"]) {
      expect(screen.queryByText(gone), gone).toBeNull()
    }
  })

  it("splits each phrase into aria-hidden letters, words kept whole", () => {
    render(<Onboarding story={STORY} state={at("life")} dispatch={vi.fn()} />)
    const line = screen.getByText("esta, es mi vida").closest(".ob-line")!
    const letters = line.querySelectorAll(".ob-letter")
    expect(letters.length).toBe("esta,esmivida".length)
    expect(line.querySelectorAll(".ob-word").length).toBe(4)
    for (const l of letters) expect(l.closest("[aria-hidden=true]")).toBeTruthy()
    const first = letters[0] as HTMLElement
    expect(first.style.getPropertyValue("--dx")).toMatch(/px$/)
    expect(first.style.getPropertyValue("--delay")).toMatch(/ms$/)
    expect(first.style.getPropertyValue("--dur")).toMatch(/ms$/)
  })

  it("renders the same origins on every render of a phrase", () => {
    const { unmount } = render(<Onboarding story={STORY} state={at("life")} dispatch={vi.fn()} />)
    const grab = () =>
      Array.from(document.querySelectorAll(".ob-line")[0]!.querySelectorAll<HTMLElement>(".ob-letter")).map((l) => l.getAttribute("style"))
    const a = grab()
    unmount()
    render(<Onboarding story={STORY} state={at("life")} dispatch={vi.fn()} />)
    expect(grab()).toEqual(a)
  })

  it("shows the CTA as a real button only in the cta phase and reports its click", () => {
    const dispatch = vi.fn()
    const { rerender } = render(<Onboarding story={STORY} state={at("different")} dispatch={dispatch} />)
    expect(screen.queryByRole("button", { name: "¿por qué creé esto?" })).toBeNull()
    rerender(<Onboarding story={STORY} state={at("cta")} dispatch={dispatch} />)
    fireEvent.click(screen.getByRole("button", { name: "¿por qué creé esto?" }))
    expect(dispatch).toHaveBeenCalledWith({ type: "cta" })
  })

  it("offers Saltar from the first moment, before any phrase has formed", () => {
    const dispatch = vi.fn()
    render(<Onboarding story={STORY} state={at("idle")} dispatch={dispatch} />)
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    expect(dispatch).toHaveBeenCalledWith({ type: "skip" })
  })

  it("offers Saltar during the sequence and the story", () => {
    for (const phase of ["life", "cta", "story"] as const) {
      const dispatch = vi.fn()
      render(<Onboarding story={STORY} state={at(phase)} dispatch={dispatch} />)
      fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
      expect(dispatch, phase).toHaveBeenCalledWith({ type: "skip" })
      cleanup()
    }
  })

  it("tracks skipping without any payload", () => {
    render(<Onboarding story={STORY} state={at("life")} dispatch={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    expect(track.mock.calls).toEqual([["onboarding_skipped"]])
  })

  it("has no hardware step around the story", () => {
    render(<Onboarding story={STORY} state={at("story")} dispatch={vi.fn()} />)
    expect(screen.queryByText(/aceleración por hardware/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull()
  })
})
