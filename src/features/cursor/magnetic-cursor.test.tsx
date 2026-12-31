import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { useRef } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MagneticCursor, type CursorTarget } from "./magnetic-cursor"

let frames: FrameRequestCallback[] = []
let clock = 0
let pressScale = 1
let reducedQueries = 0

function mockMedia(fine: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => (q.includes("reduced-motion") && reducedQueries++, {
    matches: q.includes("pointer: fine") ? fine : false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

beforeEach(() => {
  frames = []
  clock = 0
  pressScale = 1
  reducedQueries = 0
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal("cancelAnimationFrame", () => {})
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.cursorLabel === "Historias") {
      // The press feedback scales the button about its center, exactly like `.press:active`.
      const w = 48 * pressScale
      const l = 224 - w / 2
      return { left: l, top: l, width: w, height: w, right: l + w, bottom: l + w, x: l, y: l } as DOMRect
    }
    return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 } as DOMRect
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function runFrames(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) {
      const batch = frames
      frames = []
      clock += 16
      for (const cb of batch) cb(clock)
    }
  })
}

function Stage({ onCapture, onActivate }: { onCapture: (t: CursorTarget | null) => void; onActivate?: () => void }) {
  const ref = useRef<HTMLElement>(null)
  return (
    <main ref={ref}>
      <button type="button" onClick={onActivate} data-magnetic="strong" data-cursor-id="stories" data-cursor-label="Historias" data-cursor-context="x">
        Historias
      </button>
      <input aria-label="campo" />
      <a href="#x" data-testid="link">
        enlace
      </a>
      <label data-testid="label">
        etiqueta
      </label>
      <MagneticCursor stageRef={ref} onCapture={onCapture} />
    </main>
  )
}

describe("MagneticCursor", () => {
  it("does not mount for coarse pointers", () => {
    mockMedia(false)
    const { container } = render(<Stage onCapture={vi.fn()} />)
    expect(container.querySelector(".mc")).toBeNull()
    expect(container.querySelector("main")?.getAttribute("data-cursor")).toBeNull()
  })

  it("mounts for fine pointers and hides the native cursor on the stage only", () => {
    mockMedia(true)
    const { container } = render(<Stage onCapture={vi.fn()} />)
    expect(container.querySelector(".mc")).not.toBeNull()
    expect(container.querySelector("main")?.getAttribute("data-cursor")).toBe("on")
    expect(document.body.getAttribute("data-cursor")).toBeNull()
  })

  it("captures a star near the pointer, names it, and releases it when the pointer leaves", () => {
    mockMedia(true)
    const onCapture = vi.fn()
    const { container } = render(<Stage onCapture={onCapture} />)
    const button = container.querySelector("button")!
    fireEvent.pointerMove(button, { clientX: 224, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(onCapture).toHaveBeenLastCalledWith({ id: "stories", label: "Historias", context: "x" })
    expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("captured")
    expect(container.querySelector(".mc-tip span")?.textContent).toBe("Historias")
    expect(container.querySelector(".mc-key")?.hasAttribute("hidden")).toBe(false)

    fireEvent.pointerMove(container.querySelector("input")!, { clientX: 900, clientY: 700, pointerType: "mouse" })
    runFrames(2)
    expect(onCapture).toHaveBeenLastCalledWith(null)
    expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("free")
  })

  it("hides the reticle over a text field so the native caret stays usable", () => {
    mockMedia(true)
    const { container } = render(<Stage onCapture={vi.fn()} />)
    fireEvent.pointerMove(container.querySelector("input")!, { clientX: 10, clientY: 10, pointerType: "mouse" })
    runFrames(2)
    expect(container.querySelector(".mc")?.getAttribute("data-visible")).toBe("off")
  })

  it("ignores touch pointers", () => {
    mockMedia(true)
    const onCapture = vi.fn()
    const { container } = render(<Stage onCapture={onCapture} />)
    fireEvent.pointerMove(container.querySelector("button")!, { clientX: 224, clientY: 224, pointerType: "touch" })
    runFrames(2)
  })

  it("restores the stage on unmount", () => {
    mockMedia(true)
    const { container, unmount } = render(<Stage onCapture={vi.fn()} />)
    const main = container.querySelector("main")!
    unmount()
    expect(main.getAttribute("data-cursor")).toBeNull()
  })

  describe("feel", () => {
    const frameOf = (c: HTMLElement) => c.querySelector<HTMLElement>(".mc-frame")!

    it("follows the pointer 1:1 in free movement (no spring lag)", () => {
      mockMedia(true)
      const { container } = render(<Stage onCapture={vi.fn()} />)
      const main = container.querySelector("main")!
      fireEvent.pointerMove(main, { clientX: 600, clientY: 500, pointerType: "mouse" })
      runFrames(1)
      expect(frameOf(container).style.transform).toBe("translate3d(589.0px, 489.0px, 0)")
      fireEvent.pointerMove(main, { clientX: 1300, clientY: 800, pointerType: "mouse" })
      runFrames(1)
      expect(frameOf(container).style.transform).toBe("translate3d(1289.0px, 789.0px, 0)")
    })

    it("does not jump when pressed: the press transform never reaches the position", () => {
      // Regression: `scale` on the same element as the translate multiplied the translation.
      const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css"), "utf8")
      expect(css).not.toMatch(/\.mc\[data-pressed="on"\]\s+\.mc-frame\s*\{/)
      expect(css).toMatch(/\.mc\[data-pressed="on"\]\s+\.mc-body\s*\{[^}]*scale/)
      mockMedia(true)
      const { container } = render(<Stage onCapture={vi.fn()} />)
      expect(container.querySelector(".mc-frame > .mc-body")).not.toBeNull()
    })

    it("keeps the frame put when the press scales the target", () => {
      mockMedia(true)
      const { container } = render(<Stage onCapture={vi.fn()} />)
      const button = container.querySelector("button")!
      fireEvent.pointerMove(button, { clientX: 224, clientY: 224, pointerType: "mouse" })
      runFrames(40)
      const before = { t: frameOf(container).style.transform, w: frameOf(container).style.width }
      fireEvent.pointerDown(button, { clientX: 224, clientY: 224, pointerType: "mouse", button: 0 })
      pressScale = 0.9
      runFrames(40)
      expect({ t: frameOf(container).style.transform, w: frameOf(container).style.width }).toEqual(before)
      fireEvent.pointerUp(button, { clientX: 224, clientY: 224, pointerType: "mouse" })
      runFrames(40)
      expect(frameOf(container).style.width).not.toBe(before.w)
    })

    it("activates the captured star exactly once when the click lands in the capture zone but outside it", () => {
      mockMedia(true)
      const onActivate = vi.fn()
      const { container } = render(<Stage onCapture={vi.fn()} onActivate={onActivate} />)
      const main = container.querySelector("main")!
      fireEvent.pointerMove(main, { clientX: 260, clientY: 224, pointerType: "mouse" })
      runFrames(2)
      expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("captured")
      fireEvent.click(main, { clientX: 260, clientY: 224, detail: 1 })
      expect(onActivate).toHaveBeenCalledTimes(1)
    })

    it("does not double-activate a click that already lands on the captured star", () => {
      mockMedia(true)
      const onActivate = vi.fn()
      const { container } = render(<Stage onCapture={vi.fn()} onActivate={onActivate} />)
      const button = container.querySelector("button")!
      fireEvent.pointerMove(button, { clientX: 224, clientY: 224, pointerType: "mouse" })
      runFrames(2)
      fireEvent.click(button, { detail: 1 })
      expect(onActivate).toHaveBeenCalledTimes(1)
    })

    it("does not turn a keyboard click elsewhere into an activation of the captured star", () => {
      mockMedia(true)
      const onActivate = vi.fn()
      const { container } = render(<Stage onCapture={vi.fn()} onActivate={onActivate} />)
      fireEvent.pointerMove(container.querySelector("main")!, { clientX: 260, clientY: 224, pointerType: "mouse" })
      runFrames(2)
      fireEvent.click(container.querySelector("input")!, { detail: 0 })
      expect(onActivate).not.toHaveBeenCalled()
    })

    it("never swallows a click on another control while a star is captured", () => {
      mockMedia(true)
      const onActivate = vi.fn()
      const { container, getByTestId } = render(<Stage onCapture={vi.fn()} onActivate={onActivate} />)
      fireEvent.pointerMove(container.querySelector("main")!, { clientX: 260, clientY: 224, pointerType: "mouse" })
      runFrames(2)
      expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("captured")
      for (const el of [container.querySelector("input")!, getByTestId("link"), getByTestId("label")]) {
        const notPrevented = fireEvent.click(el, { detail: 1 })
        expect(notPrevented).toBe(true)
      }
      expect(onActivate).not.toHaveBeenCalled()
    })

    it("focuses a text field clicked while the submit is captured, without submitting", () => {
      mockMedia(true)
      const onActivate = vi.fn()
      const { container } = render(<Stage onCapture={vi.fn()} onActivate={onActivate} />)
      fireEvent.pointerMove(container.querySelector("main")!, { clientX: 260, clientY: 224, pointerType: "mouse" })
      runFrames(2)
      const input = container.querySelector("input")!
      fireEvent.pointerDown(input, { pointerType: "mouse", button: 0 })
      fireEvent.mouseDown(input)
      input.focus()
      fireEvent.pointerUp(input, { pointerType: "mouse", button: 0 })
      fireEvent.click(input, { detail: 1 })
      expect(document.activeElement).toBe(input)
      expect(onActivate).not.toHaveBeenCalled()
    })

    describe("pointerdown suppression (stands in for the sky's sparkle drop)", () => {
      const setup = () => {
        mockMedia(true)
        const { container } = render(<Stage onCapture={vi.fn()} />)
        const main = container.querySelector("main")!
        const sparkle = vi.fn()
        main.addEventListener("pointerdown", sparkle)
        fireEvent.pointerMove(main, { clientX: 260, clientY: 224, pointerType: "mouse" })
        runFrames(2)
        expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("captured")
        return { container, main, sparkle }
      }

      it("does not fire for a primary press that will be forwarded", () => {
        const { main, sparkle } = setup()
        fireEvent.pointerDown(main, { clientX: 260, clientY: 224, pointerType: "mouse", button: 0 })
        expect(sparkle).not.toHaveBeenCalled()
      })

      it("fires for a normal press on the captured star itself", () => {
        const { container, sparkle } = setup()
        fireEvent.pointerDown(container.querySelector("button")!, { pointerType: "mouse", button: 0 })
        expect(sparkle).toHaveBeenCalledTimes(1)
      })

      it("fires for a press on another control", () => {
        const { container, sparkle } = setup()
        fireEvent.pointerDown(container.querySelector("input")!, { pointerType: "mouse", button: 0 })
        expect(sparkle).toHaveBeenCalledTimes(1)
      })

      it("fires for a non-primary button", () => {
        const { main, sparkle } = setup()
        fireEvent.pointerDown(main, { clientX: 260, clientY: 224, pointerType: "mouse", button: 2 })
        expect(sparkle).toHaveBeenCalledTimes(1)
      })

      it("fires for a press that lands outside the stage", () => {
        const { sparkle } = setup()
        const outside = document.createElement("div")
        document.body.append(outside)
        outside.addEventListener("pointerdown", sparkle)
        fireEvent.pointerDown(outside, { pointerType: "mouse", button: 0 })
        expect(sparkle).toHaveBeenCalledTimes(1)
        outside.remove()
      })
    })

    describe("a press that never gets its pointerup", () => {
      const pressed = () => document.querySelector(".mc")?.getAttribute("data-pressed")
      it("clears when the window loses focus", () => {
        mockMedia(true)
        const { container } = render(<Stage onCapture={vi.fn()} />)
        fireEvent.pointerDown(container.querySelector("main")!, { pointerType: "mouse", button: 0 })
        expect(pressed()).toBe("on")
        fireEvent.blur(window)
        expect(pressed()).toBeNull()
      })

      it("clears when the page becomes hidden", () => {
        mockMedia(true)
        const { container } = render(<Stage onCapture={vi.fn()} />)
        fireEvent.pointerDown(container.querySelector("main")!, { pointerType: "mouse", button: 0 })
        expect(pressed()).toBe("on")
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
        fireEvent(document, new Event("visibilitychange"))
        delete (document as unknown as Record<string, unknown>).visibilityState
        delete (document as unknown as Record<string, unknown>).hidden
        expect(pressed()).toBeNull()
      })
    })

    it("idles once the pointer is still and everything has settled (free and captured)", () => {
      mockMedia(true)
      const { container } = render(<Stage onCapture={vi.fn()} />)
      const main = container.querySelector("main")!
      fireEvent.pointerMove(main, { clientX: 700, clientY: 600, pointerType: "mouse" })
      runFrames(90)
      expect(frames.length).toBe(0)
      fireEvent.pointerMove(main, { clientX: 224, clientY: 224, pointerType: "mouse" })
      runFrames(150)
      expect(container.querySelector(".mc")?.getAttribute("data-state")).toBe("captured")
      expect(frames.length).toBe(0)
      // ...and wakes on the next movement.
      fireEvent.pointerMove(main, { clientX: 700, clientY: 600, pointerType: "mouse" })
      expect(frames.length).toBeGreaterThan(0)
    })

    it("reads the reduced-motion query once, not on every frame", () => {
      mockMedia(true)
      const { container } = render(<Stage onCapture={vi.fn()} />)
      const main = container.querySelector("main")!
      fireEvent.pointerMove(main, { clientX: 700, clientY: 600, pointerType: "mouse" })
      runFrames(2)
      const after = reducedQueries
      for (let i = 0; i < 20; i++) {
        fireEvent.pointerMove(main, { clientX: 700 + i, clientY: 600, pointerType: "mouse" })
        runFrames(1)
      }
      expect(reducedQueries).toBe(after)
    })
  })
})

describe("the label of the reticle", () => {
  function Plain({ label, bare, cursorContext }: { label?: string; bare?: boolean; cursorContext?: string }) {
    const ref = useRef<HTMLElement>(null)
    return (
      <main ref={ref}>
        <button
          type="button" data-magnetic="light" data-at="1" data-cursor-label={label} data-cursor-bare={bare ? "" : undefined} data-cursor-context={cursorContext}
        >
          Pilotar
        </button>
        <MagneticCursor stageRef={ref} />
      </main>
    )
  }
  const over = (props: Parameters<typeof Plain>[0]) => {
    mockMedia(true)
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const [l, w] = this.dataset.at ? [200, 60] : [0, 0]
      return { left: l, top: l, width: w, height: w, right: l + w, bottom: l + w, x: l, y: l } as DOMRect
    })
    const view = render(<Plain {...props} />)
    const move = (x: number, y: number) => {
      fireEvent.pointerMove(view.container.querySelector("button")!, { clientX: x, clientY: y, pointerType: "mouse" })
      runFrames(40)
    }
    move(236, 226)
    const tip = view.container.querySelector<HTMLElement>(".mc-tip")!
    return { ...view, tip, move, state: () => view.container.querySelector<HTMLElement>(".mc")!.dataset.state }
  }

  it.each([[undefined], [""], ["  "]])("is not there without a text (%j): what is captured says it itself", (label) => {
    const { tip, state } = over({ label })
    expect(state()).toBe("captured")
    expect(tip.dataset.tip).toBe("off")
  })

  it("frames nothing that cannot be seen yet, and takes it once it can", () => {
    let seen = false
    HTMLElement.prototype.checkVisibility = () => seen
    const { state, move, tip } = over({ label: "Abrir" })
    expect(state()).toBe("free")
    expect(tip.dataset.tip).toBe("off")
    seen = true
    move(236, 226)
    expect(state()).toBe("captured")
    Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility")
  })

  it("is not there for a key alone either", () => {
    expect(over({ cursorContext: "algo" }).tip.dataset.tip).toBe("off")
  })

  it("tells the stage while Ctrl explains what it has caught, and no longer", () => {
    const { container, move, unmount } = over({ label: "Historias", cursorContext: "Lo que he vivido" })
    const stage = container.querySelector<HTMLElement>("main")!
    expect(stage.dataset.explained).toBe("")
    move(700, 700)
    expect(stage.dataset.explained).toBeUndefined()
    move(236, 226)
    expect(stage.dataset.explained).toBe("")
    unmount()
    expect(stage.dataset.explained).toBeUndefined()
    cleanup()
    expect(over({ label: "Pilotar" }).container.querySelector<HTMLElement>("main")!.dataset.explained).toBeUndefined()
  })

  it("follows a text that changes, goes with it, and comes back", async () => {
    const { tip, rerender } = over({ label: "Escuchar" })
    const says = async (label?: string) => {
      rerender(<Plain label={label} />)
      await act(async () => {})
      runFrames(2)
      return [tip.dataset.tip, tip.querySelector("span")!.textContent]
    }
    expect(await says("Pausar")).toEqual(["on", "Pausar"])
    expect((await says(undefined))[0]).toBe("off")
    expect(await says("Escuchar")).toEqual(["on", "Escuchar"])
  })

  it("over something with a shape of its own it frames nothing, stays the pointer, and is named clear of it", () => {
    const { container, tip, state, move } = over({ label: "Nave", bare: true })
    const frame = container.querySelector<HTMLElement>(".mc-frame")!
    expect(state()).toBe("bare")
    expect(tip.dataset.tip).toBe("on")
    expect(parseFloat(frame.style.width)).toBe(22)
    expect(frame.style.transform).toBe("translate3d(225.0px, 215.0px, 0)")
    move(216, 246)
    expect(frame.style.transform).toBe("translate3d(205.0px, 235.0px, 0)")
    // Over the middle of it and right past what is drawn there, which fills most of the 60 px of what is pressed.
    const [, x, y] = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(tip.style.transform)!
    expect(Number(x)).toBeCloseTo(230, 0)
    expect(Number(y)).toBeLessThan(230 - 30 * 0.88)
    expect(Number(y)).toBeGreaterThan(230 - 30 * 1.7)
  })
})

describe("MagneticCursor behind a modal", () => {
  function Backdrop({ cover }: { cover: "none" | "aria-hidden" | "inert" }) {
    const ref = useRef<HTMLElement>(null)
    const props = cover === "aria-hidden" ? { "aria-hidden": true } : cover === "inert" ? { inert: true } : {}
    return (
      <main ref={ref}>
        <div data-testid="behind" {...props}>
          <button type="button" data-magnetic="strong" data-cursor-id="stories" data-cursor-label="Historias">
            Historias
          </button>
        </div>
        <MagneticCursor stageRef={ref} />
      </main>
    )
  }
  const settle = async () => {
    await act(async () => {})
    runFrames(3)
  }
  const state = (c: HTMLElement) => c.querySelector(".mc")?.getAttribute("data-state")

  it("captures a target that nothing covers", async () => {
    mockMedia(true)
    const { container } = render(<Backdrop cover="none" />)
    fireEvent.pointerMove(container.querySelector("button")!, { clientX: 224, clientY: 224, pointerType: "mouse" })
    await settle()
    expect(state(container)).toBe("captured")
  })

  it.each(["aria-hidden", "inert"] as const)("never captures a target under an %s ancestor", async (cover) => {
    mockMedia(true)
    const { container } = render(<Backdrop cover={cover} />)
    fireEvent.pointerMove(container.querySelector("button")!, { clientX: 224, clientY: 224, pointerType: "mouse" })
    await settle()
    expect(state(container)).toBe("free")
    expect(container.querySelector(".mc-tip")?.getAttribute("data-tip")).toBe("off")
  })

  it.each(["aria-hidden", "inert"] as const)("lets go of a captured target the moment it is covered by %s, and takes it back after", async (cover) => {
    mockMedia(true)
    const { container } = render(<Backdrop cover="none" />)
    const behind = container.querySelector<HTMLElement>("[data-testid=behind]")!
    const button = container.querySelector("button")!
    fireEvent.pointerMove(button, { clientX: 224, clientY: 224, pointerType: "mouse" })
    await settle()
    expect(state(container)).toBe("captured")
    if (cover === "inert") behind.setAttribute("inert", "")
    else behind.setAttribute("aria-hidden", "true")
    await settle()
    expect(state(container)).toBe("free")
    behind.removeAttribute(cover)
    await settle()
    expect(state(container)).toBe("captured")
  })
})

describe("MagneticCursor on a sky that is being moved", () => {
  const setup = () => {
    mockMedia(true)
    const onActivate = vi.fn()
    const onCapture = vi.fn()
    const { container } = render(<Stage onCapture={onCapture} onActivate={onActivate} />)
    const main = container.querySelector("main")!
    const state = () => container.querySelector(".mc")?.getAttribute("data-state")
    fireEvent.pointerMove(main, { clientX: 260, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(state()).toBe("captured")
    return { main, onActivate, onCapture, state }
  }

  it("lets go of the star while a hand drags the sky, and catches it again after", () => {
    const { main, state, onCapture } = setup()
    fireEvent.pointerDown(main, { clientX: 260, clientY: 224, pointerType: "mouse", button: 0 })
    main.dataset.panning = "drag"
    fireEvent.pointerMove(main, { clientX: 262, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(state()).toBe("free")
    expect(onCapture).toHaveBeenLastCalledWith(null)
    delete main.dataset.panning
    fireEvent.pointerUp(main, { clientX: 262, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(state()).toBe("captured")
  })

  it("is as ever while the visitor flies the ship with the keys", async () => {
    const { main, state, onActivate } = setup()
    main.dataset.piloting = "keys"
    await Promise.resolve()
    runFrames(2)
    expect(state()).toBe("captured")
    fireEvent.click(main, { clientX: 260, clientY: 224, detail: 1 })
    expect(onActivate).toHaveBeenCalledTimes(1)
  })

  it("catches nothing while the mouse leads the ship, and catches again after", async () => {
    const { main, state, onCapture, onActivate } = setup()
    main.dataset.led = ""
    await Promise.resolve()
    runFrames(2)
    expect(state()).toBe("free")
    expect(onCapture).toHaveBeenLastCalledWith(null)
    fireEvent.click(main, { clientX: 260, clientY: 224, detail: 1 })
    expect(onActivate).not.toHaveBeenCalled()
    delete main.dataset.led
    await Promise.resolve()
    runFrames(2)
    expect(state()).toBe("captured")
  })

  it("does not turn the end of a drag into a click on the star beside it", () => {
    const { main, onActivate } = setup()
    main.dataset.panning = "drag"
    fireEvent.click(main, { clientX: 260, clientY: 224, detail: 1 })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it("wakes when the sky starts to move under a still pointer", async () => {
    const { main } = setup()
    runFrames(200)
    expect(frames).toHaveLength(0)
    main.dataset.panning = "glide"
    await Promise.resolve()
    expect(frames.length).toBeGreaterThan(0)
  })

  it("leaves alone what is out of the view or stepped back under a control, so the pointer never vanishes after it", () => {
    const { main, state } = setup()
    const star = main.querySelector("button")!
    star.closest("main")!.querySelector("button")!.setAttribute("data-covered", "true")
    fireEvent.pointerMove(main, { clientX: 262, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(state()).toBe("free")
    star.removeAttribute("data-covered")
    vi.stubGlobal("innerWidth", 190)
    fireEvent.pointerMove(main, { clientX: 189, clientY: 224, pointerType: "mouse" })
    runFrames(2)
    expect(state()).toBe("free")
  })
})
