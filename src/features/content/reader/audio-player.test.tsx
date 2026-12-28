import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { DeliveredAsset } from "../media/delivered"
import { AudioPlayer } from "./audio-player"

const ASSET = { src: "/audio.mp3", durationMs: 65_000 } as DeliveredAsset

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it("its only button is an icon: it says what it does, and what of, to a reader and under the reticle", () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
  render(<AudioPlayer asset={ASSET} name="la voz de mi abuela" />)
  const button = screen.getByRole("button", { name: "Reproducir la voz de mi abuela" })
  expect(button.dataset.cursorLabel).toBe("Reproducir")
  fireEvent.click(button)
  expect(button.getAttribute("aria-label")).toBe("Pausar la voz de mi abuela")
  expect(button.dataset.cursorLabel).toBe("Pausar")
})
