import { StrictMode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { TunnelOptions } from "@/features/portal/create-tunnel-renderer"
import { BAR_LEFT, BAR_TOP } from "@/shared/lib/top-bar"

const detect = vi.fn<() => "full" | "light">(() => "full")
vi.mock("./acceleration", () => ({ detectAcceleration: () => detect() }))

const stop = vi.fn()
const createRenderer = vi.fn<(c: HTMLCanvasElement, s: HTMLElement, o: TunnelOptions) => unknown>(() => ({
  refresh() {},
  stop,
}))
vi.mock("@/features/portal/create-tunnel-renderer", () => ({
  createTunnelRenderer: (c: HTMLCanvasElement, s: HTMLElement, o: TunnelOptions) => createRenderer(c, s, o),
}))

const { PortalEntry, LOADING_WAIT_MS } = await import("./portal-entry")
type Props = Parameters<typeof PortalEntry>[0]

const NOTICE = "Para verlo como fue pensado, activa la aceleración por hardware de tu navegador."

beforeEach(() => {
  vi.useFakeTimers()
  detect.mockReset().mockReturnValue("full")
  createRenderer.mockClear()
  stop.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(over: Partial<Props> = {}) {
  const props: Props = { session: "none", onIncognito: vi.fn(), onSignIn: vi.fn(), onAutoEnter: vi.fn(), ...over }
  const view = render(
    <StrictMode>
      <PortalEntry {...props} />
    </StrictMode>,
  )
  const rerender = (next: Partial<Props>) =>
    view.rerender(
      <StrictMode>
        <PortalEntry {...props} {...next} />
      </StrictMode>,
    )
  return { props, rerender, unmount: view.unmount }
}

const incognito = () => screen.getByRole("button", { name: "Entrar de incógnito" })
const signIn = () => screen.getByRole("button", { name: "Iniciar sesión" })
/** Usable: in the page, not disabled and not inside an inert (or hidden) block. */
const usable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && !el.closest("[inert]")
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const lastOptions = () => createRenderer.mock.calls.at(-1)![2]

describe("PortalEntry", () => {
  it("checks the hardware first and only then starts the portal, without holding back the CTAs", () => {
    setup()
    expect(usable(incognito())).toBe(true)
    expect(usable(signIn())).toBe(true)
    expect(detect).not.toHaveBeenCalled()
    expect(createRenderer).not.toHaveBeenCalled()
    advance(1)
    expect(detect).toHaveBeenCalled()
    expect(createRenderer).toHaveBeenCalled()
    expect(detect.mock.invocationCallOrder[0]).toBeLessThan(createRenderer.mock.invocationCallOrder[0])
    expect(lastOptions().build).toBeTypeOf("function")
  })

  it("sets its name on the bar's line and margin, where the way back will be inside", () => {
    setup()
    const classes = screen.getByText("patriciopastor").className.split(" ")
    for (const c of [BAR_TOP, BAR_LEFT, "h-(--bar-row)", "px-(--bar-pad)", "text-xs", "tracking-[0.08em]"]) expect(classes).toContain(c)
  })

  it("keeps both CTAs usable while the portal is still building, with no greeting", () => {
    const { props } = setup()
    advance(300)
    expect(lastOptions().build!(0)).not.toBeNull()
    expect(usable(incognito())).toBe(true)
    fireEvent.click(signIn())
    expect(props.onSignIn).toHaveBeenCalledTimes(1)
    expect(screen.getByText("De incógnito puedes recorrer todo, menos los recuerdos.")).toBeTruthy()
    expect(screen.queryByText(/buen(os|as) (días|tardes|noches)|hola/i)).toBeNull()
  })

  it("enters incognito once, at the first click, and ignores sign-in afterwards", () => {
    const { props } = setup()
    fireEvent.click(incognito())
    expect(props.onIncognito).toHaveBeenCalledTimes(1)
    fireEvent.click(incognito())
    fireEvent.click(signIn())
    expect(props.onIncognito).toHaveBeenCalledTimes(1)
    expect(props.onSignIn).not.toHaveBeenCalled()
  })

  it("lets sign-in be opened again, and never auto-enters once the visitor acted", () => {
    const { props, rerender } = setup()
    fireEvent.click(signIn())
    fireEvent.click(signIn())
    expect(props.onSignIn).toHaveBeenCalledTimes(2)
    rerender({ session: "known" })
    advance(3000)
    expect(props.onAutoEnter).not.toHaveBeenCalled()
  })

  it("lets a known visitor through once, within 1.2 s, without ever showing the CTAs", () => {
    const { props } = setup({ session: "known" })
    expect(usable(incognito())).toBe(false)
    advance(1200)
    expect(props.onAutoEnter).toHaveBeenCalledTimes(1)
    advance(5000)
    expect(props.onAutoEnter).toHaveBeenCalledTimes(1)
    expect(usable(incognito())).toBe(false)
    expect(props.onIncognito).not.toHaveBeenCalled()
  })

  it("waits for a loading session at most LOADING_WAIT_MS before showing the CTAs", () => {
    setup({ session: "loading" })
    expect(LOADING_WAIT_MS).toBeLessThanOrEqual(600)
    expect(usable(incognito())).toBe(false)
    advance(LOADING_WAIT_MS - 1)
    expect(usable(incognito())).toBe(false)
    advance(1)
    expect(usable(incognito())).toBe(true)
  })

  it("never flashes the CTAs when the session answers known in time", () => {
    const { props, rerender } = setup({ session: "loading" })
    advance(300)
    rerender({ session: "known" })
    advance(LOADING_WAIT_MS)
    expect(usable(incognito())).toBe(false)
    advance(1200)
    expect(props.onAutoEnter).toHaveBeenCalledTimes(1)
  })

  it("still auto-enters when known arrives after the CTAs are shown, if the visitor did nothing", () => {
    const { props, rerender } = setup({ session: "loading" })
    advance(LOADING_WAIT_MS + 400)
    expect(usable(incognito())).toBe(true)
    rerender({ session: "known" })
    advance(1200)
    expect(props.onAutoEnter).toHaveBeenCalledTimes(1)
  })

  it("plays the light version with a discreet notice when there is no acceleration", () => {
    detect.mockReturnValue("light")
    setup()
    expect(screen.queryByText(NOTICE)).toBeNull()
    advance(1)
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(lastOptions().maxFps).toBeGreaterThan(0)
    expect(usable(incognito())).toBe(true)
  })

  it("shows no notice and no frame cap with acceleration", () => {
    setup()
    advance(1)
    expect(screen.queryByText(NOTICE)).toBeNull()
    expect(lastOptions().maxFps).toBeUndefined()
  })

  it("falls back to a CSS portal and the notice when the canvas cannot start", () => {
    createRenderer.mockReturnValue(null)
    const { container } = render(
      <PortalEntry session="none" onIncognito={vi.fn()} onSignIn={vi.fn()} onAutoEnter={vi.fn()} />,
    )
    advance(1)
    expect(container.querySelector("[data-entry-fallback]")).not.toBeNull()
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(usable(incognito())).toBe(true)
    createRenderer.mockImplementation(() => ({ refresh() {}, stop }))
  })

  it("fades the finished portal in under reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }))
    const { container } = render(
      <PortalEntry session="none" onIncognito={vi.fn()} onSignIn={vi.fn()} onAutoEnter={vi.fn()} />,
    )
    advance(1)
    expect(container.querySelector("[data-entry-stage]")?.getAttribute("data-reduced")).toBe("true")
  })

  it("warps the portal and retires the CTAs while the parent is leaving", () => {
    const { rerender } = setup()
    advance(1)
    expect(lastOptions().getState()).toBe("idle")
    rerender({ leaving: true })
    expect(lastOptions().getState()).toBe("granted")
    expect(usable(incognito())).toBe(false)
  })

  it("cleans up: no check, no auto-enter and a stopped renderer after unmount", () => {
    const early = setup({ session: "known" })
    early.unmount()
    advance(5000)
    expect(detect).not.toHaveBeenCalled()
    expect(early.props.onAutoEnter).not.toHaveBeenCalled()

    const late = setup()
    advance(1)
    expect(createRenderer).toHaveBeenCalled()
    late.unmount()
    expect(stop).toHaveBeenCalledTimes(createRenderer.mock.calls.length)
  })
})
