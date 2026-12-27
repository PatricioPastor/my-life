import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AuthResult, Visitor } from "@/features/auth"

const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))
vi.mock("./font", () => ({
  FONT_WAIT_MS: 800,
  loadGambarino: () => Promise.resolve(),
  fontReadyOrTimeout: () => Promise.resolve("ready"),
}))
vi.mock("@/features/cursor", () => ({ MagneticCursor: () => null }))
// The portal is the real one; only its canvas and the hardware check are stood in for.
vi.mock("@/features/entry/acceleration", () => ({ detectAcceleration: () => "full" }))
vi.mock("@/features/portal/create-tunnel-renderer", () => ({ createTunnelRenderer: () => ({ refresh() {}, stop() {} }) }))

// The accounts port: the visitor is set per test, signing in is a mock.
const auth = vi.hoisted(() => ({
  visitor: { status: "anonymous" } as Visitor,
  listeners: new Set<() => void>(),
  set(next: Visitor) {
    this.visitor = next
    for (const l of this.listeners) l()
  },
}))
const signIn = vi.fn<(i: { username: string; password: string }) => Promise<AuthResult>>()
const refresh = vi.fn(async () => auth.visitor)
vi.mock("@/features/auth/client/visitor-store", async () => {
  const React = await import("react")
  return {
    useVisitor: () => {
      const visitor = React.useSyncExternalStore(
        (l: () => void) => {
          auth.listeners.add(l)
          return () => auth.listeners.delete(l)
        },
        () => auth.visitor,
      )
      return { visitor, refresh }
    },
    signIn: (i: { username: string; password: string }) => signIn(i),
    signUp: vi.fn(),
    signOut: vi.fn(),
  }
})

// The lazy journey is a stand-in that reports its props and mounts, and offers the replay control.
const journey = vi.hoisted(() => ({ mounts: 0, props: null as null | Record<string, unknown> }))
vi.mock("next/dynamic", async () => {
  const React = await import("react")
  return {
    default: () =>
      function JourneyStub(props: { onReplayIntro?: () => void; onReady?: () => void; crossed?: boolean }) {
        journey.props = props
        React.useEffect(() => {
          journey.mounts += 1
          props.onReady?.()
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [])
        return (
          <div data-journey data-crossed={props.crossed ? "true" : "false"}>
            {props.onReplayIntro && (
              <button type="button" onClick={props.onReplayIntro}>
                Ver intro
              </button>
            )}
          </div>
        )
      },
  }
})

import { PROJECT } from "@/features/projects/project-fixture"
import { CROSS_FADE_MS, CROSS_WARP_MS, Experience } from "./experience"
import { STORY } from "./story-fixture"

const PROJECTS = [PROJECT]
const PUBLISHED = { stories: [], writings: [], now: null, projects: [] }
const fetchSpy = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  window.localStorage.clear()
  window.history.replaceState(null, "", "/")
  vi.stubGlobal("fetch", fetchSpy)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
  auth.visitor = { status: "anonymous" }
  journey.mounts = 0
  journey.props = null
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  track.mockReset()
  signIn.mockReset()
  refresh.mockClear()
  fetchSpy.mockReset()
})

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** The warp, then the fade: each step's timer is armed by an effect of the one before, so they run one by one. */
async function crossOver() {
  await advance(CROSS_WARP_MS)
  await advance(CROSS_FADE_MS)
}
const layer = () => document.querySelector("[data-portal-layer]")
const crossed = () => document.querySelector("[data-journey]")?.getAttribute("data-crossed") === "true"
const intro = () => document.querySelector(".ob")
const incognito = () => screen.getByRole("button", { name: "Entrar de incógnito" })

describe("Experience entry", () => {
  it("opens on the portal with its two ways in: no greeting, no question, no intro", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(incognito()).toBeTruthy()
    expect(screen.getByRole("button", { name: "Iniciar sesión" })).toBeTruthy()
    expect(intro()).toBeNull()
    for (const gone of ["buenoniaa", "buenanochee", "¿qué te trae por acá?", "Mi trabajo", "Mi historia"]) {
      expect(screen.queryByText(gone), gone).toBeNull()
    }
  })

  it("has the sky loading behind the portal from the start, with what the stars list for anyone", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(journey.mounts).toBe(1)
    expect(journey.props?.projects).toEqual(PROJECTS)
    expect(journey.props?.published).toEqual(PUBLISHED)
    expect(crossed()).toBe(false)
  })

  it("goes straight across on one incognito click, in 1.5 s or less, storing nothing and asking the server nothing", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    fireEvent.click(incognito())
    expect(track.mock.calls).toEqual([["incognito_entered"]])
    expect(document.querySelector(".entry")!.getAttribute("data-leaving")).toBe("true")
    expect(CROSS_WARP_MS + CROSS_FADE_MS).toBeLessThanOrEqual(1500)
    await advance(CROSS_WARP_MS)
    expect(crossed()).toBe(true)
    await advance(CROSS_FADE_MS)
    expect(layer()).toBeNull()
    expect(signIn).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(journey.mounts).toBe(1)
  })

  it.each(["pending", "approved", "rejected"] as const)("takes a %s visitor across without a click", async (status) => {
    auth.visitor = { status, username: "ana" }
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(document.querySelector(".entry-ctas")!.getAttribute("data-shown")).toBe("false")
    await advance(900)
    await crossOver()
    expect(crossed()).toBe(true)
    expect(layer()).toBeNull()
    expect(track).not.toHaveBeenCalledWith("incognito_entered")
  })

  it("waits a moment for an unknown session, then shows the CTAs once it turns out anonymous", async () => {
    auth.visitor = { status: "loading" }
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(document.querySelector(".entry-ctas")!.getAttribute("data-shown")).toBe("false")
    act(() => auth.set({ status: "anonymous" }))
    expect(document.querySelector(".entry-ctas")!.getAttribute("data-shown")).toBe("true")
    expect(crossed()).toBe(false)
  })

  it("opens the sign-in panel over the portal, and crosses once signed in, whatever the approval", async () => {
    signIn.mockResolvedValue({ ok: true, visitor: { status: "pending", username: "ana" } })
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }))
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(track).toHaveBeenCalledWith("sign_in_opened", { source: "portal" })
    // The portal stays alive behind the panel; only its own words and buttons step back.
    expect(document.querySelector(".entry")).not.toBeNull()
    expect(layer()!.getAttribute("data-panel")).toBe("open")
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "ana" } })
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secreto1" } })
    fireEvent.submit(screen.getByLabelText("Contraseña").closest("form")!)
    await advance(0)
    expect(screen.queryByRole("dialog")).toBeNull()
    await crossOver()
    expect(crossed()).toBe(true)
    expect(layer()).toBeNull()
  })

  it("stays on the portal when the panel is closed without signing in", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await advance(3000)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(crossed()).toBe(false)
    expect(incognito()).toBeTruthy()
  })
})

describe("Experience and moving the sky", () => {
  it("lets the sky be moved only once the portal has gone, and not while the intro plays over it", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(journey.props?.explorable).toBe(false)
    fireEvent.click(incognito())
    await advance(CROSS_WARP_MS)
    expect(journey.props?.explorable).toBe(false)
    await advance(CROSS_FADE_MS)
    expect(journey.props?.explorable).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Ver intro" }))
    await advance(0)
    expect(journey.props?.explorable).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    await advance(1000)
    expect(journey.props?.explorable).toBe(true)
  })
})

describe("Experience intro", () => {
  it("with ?intro plays the phrases first, skippable from the first moment, then shows the portal", async () => {
    window.history.replaceState(null, "", "/?intro")
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(intro()?.getAttribute("data-phase")).toBe("life")
    expect(screen.queryByRole("button", { name: "Entrar de incógnito" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    await advance(1000)
    expect(intro()).toBeNull()
    expect(incognito()).toBeTruthy()
    expect(crossed()).toBe(false)
  })

  it("Ver intro in the sky plays the phrases and the story again, then returns to the sky, not the portal", async () => {
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    fireEvent.click(incognito())
    await crossOver()
    track.mockReset()

    fireEvent.click(screen.getByRole("button", { name: "Ver intro" }))
    expect(track.mock.calls).toEqual([["intro_replayed"]])
    await advance(0)
    expect(intro()?.getAttribute("data-phase")).toBe("life")
    // The control stays out from under the layer while it plays.
    expect(screen.queryByRole("button", { name: "Ver intro" })).toBeNull()
    await advance(3300)
    expect(intro()?.getAttribute("data-phase")).toBe("different")
    await advance(3300)
    expect(intro()?.getAttribute("data-phase")).toBe("cta")
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    await advance(1000)
    expect(intro()).toBeNull()
    expect(layer()).toBeNull()
    expect(crossed()).toBe(true)
    expect(journey.mounts).toBe(1)
  })

  it("remembers nothing about the intro: a later load goes to the portal again", async () => {
    window.history.replaceState(null, "", "/?intro")
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }))
    await advance(1000)
    cleanup()
    window.history.replaceState(null, "", "/")
    render(<Experience story={STORY} published={PUBLISHED} projects={PROJECTS} />)
    await advance(0)
    expect(intro()).toBeNull()
    expect(incognito()).toBeTruthy()
    expect(window.localStorage.length).toBe(0)
  })
})
