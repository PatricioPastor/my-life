import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const listMemories = vi.fn()
vi.mock("@/features/memories/actions", () => ({
  listMemories: () => listMemories(),
  prepareUpload: vi.fn(),
  createMemory: vi.fn(),
  suggestPlace: vi.fn(),
  resolveMapsLink: vi.fn(),
}))
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))
// The accounts port behind the sign-in panel and the account control.
const signIn = vi.fn<(i: { username: string; password: string }) => Promise<AuthResult>>()
const signOut = vi.fn<() => Promise<boolean>>()
vi.mock("@/features/auth/client/visitor-store", () => ({
  signIn: (i: { username: string; password: string }) => signIn(i),
  signUp: vi.fn(),
  signOut: () => signOut(),
}))

// What the entries are read with: nobody asks for the lists or the texts in these tests but who says so.
const ask = vi.hoisted(() => ({ askForEntries: vi.fn(), askForEntry: vi.fn() }))
vi.mock("@/features/content/reader/ask", () => ask)

import type { AuthResult, Visitor } from "@/features/auth"
// Loaded here, so opening one only waits for a promise.
import "@/features/content/reader/entry-reader"
import "@/features/reader/case-study"
import type { PublishedSummary } from "@/features/content/entry"
import { PROJECT } from "@/features/projects/project-fixture"
import { fakeGl } from "@/features/sky/fake-gl"
import { Journey } from "./journey"
import { ORB_EXIT_MS, ORB_RETURN_EXIT_MS, ORB_RETURN_MS, ORB_RETURN_REDUCED_MS, ORB_WARP_MS } from "./portal-timing"

const PROJECTS = [PROJECT]

beforeEach(() => {
  listMemories.mockResolvedValue({ ok: true, memories: [] })
  ask.askForEntries.mockReset().mockResolvedValue({ ok: true, entries: [] })
  ask.askForEntry.mockReset().mockResolvedValue({ ok: true, entry: null })
  vi.useFakeTimers()
  // jsdom has neither WebGL nor 2D canvas; both renderers degrade gracefully.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  listMemories.mockReset()
  track.mockReset()
  signIn.mockReset()
  signOut.mockReset()
})

/** What was asked for, or loaded on demand, arrives. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const NOW: PublishedSummary = {
  id: "n1", facet: "now", slug: "foco", visibility: "public", title: "Foco actual", dateLabel: "Diciembre", summary: "", project: null, minutes: 1, publishedAt: "2026-12-26T00:00:00.000Z",
}

/** What the ship offers, from its cabin. */
const openShip = () => fireEvent.click(screen.getByRole("button", { name: /nave/i }))
const offered = (name: string) => within(screen.getByRole("dialog", { name: "Nave" })).queryByRole("button", { name })
/** Under a tunnel or the intro it is out of everyone's reach. */
const shipOff = () => document.querySelector("[data-ship-ui]")!.hasAttribute("inert")
const closeShip = () => fireEvent.click(offered("Cerrar")!)
const pressShip = (name: string) => {
  openShip()
  fireEvent.click(offered(name)!)
}

const ANON: Visitor = { status: "anonymous" }
const APPROVED: Visitor = { status: "approved", username: "ana" }
const PENDING: Visitor = { status: "pending", username: "ana" }
const REJECTED: Visitor = { status: "rejected", username: "ana" }
const CTA = "Inicia sesión para ver los recuerdos"

describe("Journey behind the portal", () => {
  it("waits behind the portal, sky paused and nothing to press, until the visitor crosses", async () => {
    const view = render(<Journey projects={PROJECTS} crossed={false} visitor={ANON} />)
    expect(screen.queryByRole("button", { name: "Historias" })).toBeNull()
    expect(screen.queryByRole("button", { name: CTA })).toBeNull()
    expect(screen.queryByRole("button", { name: "Ver intro" })).toBeNull()
    view.rerender(<Journey projects={PROJECTS} crossed visitor={ANON} />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
  })

  it("tells the page once its sky has something to show, here the fallback, so the portal knows the sky is there", () => {
    const onReady = vi.fn()
    render(<Journey projects={PROJECTS} crossed={false} onReady={onReady} />)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it("does not call itself ready while the sky is still compiling, so the crossing never opens on nothing", async () => {
    const fake = fakeGl()
    fake.outcome.linked = false
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake.gl as never)
    const onReady = vi.fn()
    render(<Journey projects={PROJECTS} crossed={false} onReady={onReady} />)
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(onReady).not.toHaveBeenCalled()
    fake.outcome.linked = true
    await act(() => vi.advanceTimersByTimeAsync(50))
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it("has no gate at all: no Instagram field, no list, no invitation copy", () => {
    render(<Journey projects={PROJECTS} crossed={false} visitor={ANON} />)
    expect(screen.queryByLabelText("Ingresa con tu Instagram")).toBeNull()
    expect(screen.queryByText(/Solo con invitación|Revisando la lista/)).toBeNull()
  })
})

describe("Journey stage", () => {
  it("clips its overflow instead of hiding it: the zoomed sky and the portal reach past the screen, and a scrollable stage lets a focus scroll it sideways (the memories glass then sits off center)", () => {
    const { container } = render(<Journey projects={PROJECTS} />)
    const main = container.querySelector("main")!
    expect(main.className).toContain("clip-overflow")
    expect(main.className).not.toContain("overflow-hidden")
  })
})

describe("Journey in the sky", () => {
  it("dives into a facet, opens an entry and walks back out", async () => {
    await toSky({ visitor: ANON, published: { now: [NOW] } })
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.getByRole("heading", { name: "Ahora" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Universo" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Foco actual" }))
    await settle()
    // Only a case study has a stack.
    expect(screen.queryByRole("list", { name: "Stack" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.getByRole("heading", { name: "Ahora" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
  })

  it("opens Proyectos with no case study at all: the place says so", async () => {
    await toSky({ projects: [], visitor: ANON, published: { projects: [] } })
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(screen.getByRole("heading", { name: "Proyectos" })).toBeTruthy()
    expect(screen.getByText("Todavía no hay proyectos para mostrar.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(screen.getByRole("button", { name: "Proyectos" })).toBeTruthy()
  })

  it("lists the case studies under Proyectos and reads one as a single text, its stack beside it", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(screen.queryByText("[Nombre del proyecto]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await settle()

    expect(screen.getByRole("heading", { level: 1, name: "Consola de prueba" })).toBeTruthy()
    expect(screen.getByText("Diseño y desarrollo, 2026")).toBeTruthy()
    // Its summary heads the text.
    expect(screen.getByRole("heading", { level: 2, name: PROJECT.meta.summary })).toBeTruthy()
    // The whole text at once, both sides of its break, and nothing to page with.
    const text = screen.getByRole("region", { name: "Consola de prueba" })
    expect(text.textContent).toContain("Una cita.")
    expect(text.textContent).toContain("con fuerza")
    expect(screen.queryByRole("button", { name: "Página siguiente" })).toBeNull()
    expect(screen.queryByText(/^\d+ de \d+$/)).toBeNull()

    const [frontend] = screen.getAllByRole("button", { name: "Frontend" })
    fireEvent.click(frontend!)
    expect(frontend!.getAttribute("aria-expanded")).toBe("true")
    const panel = document.getElementById(frontend!.getAttribute("aria-controls")!)!
    expect([...panel.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(["/tech/nextjs.svg", "/tech/react.svg"])
    expect(panel.textContent).toBe("Next.js 16React 19")
  })

  it("keeps the way back first, ahead of the stack, and above the panel the case study scrolls in", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await settle()
    const back = screen.getByRole("button", { name: "Proyectos" })
    const [firstItem] = screen.getAllByRole("button", { name: "Frontend" })
    expect(back.compareDocumentPosition(firstItem!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const panel = screen.getByRole("region", { name: "Consola de prueba" }).closest(`[class~="overflow-y-auto"]`)!
    expect(panel.contains(back)).toBe(false)
    // The way back's layer is lifted over the panel, which would otherwise paint over it and take its clicks.
    expect(back.closest(`[class~="z-10"]`)).not.toBeNull()
  })
})

describe("Journey analytics", () => {
  it("tracks a facet and an entry by id and index only, never the username", async () => {
    await toSky({ visitor: APPROVED, published: { now: [NOW] } })
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Foco actual" }))
    expect(track.mock.calls).toEqual([
      ["facet_opened", { facet: "now" }],
      ["entry_opened", { facet: "now", index: 0 }],
    ])
    expect(JSON.stringify(track.mock.calls)).not.toContain("ana")
  })
})

describe("Journey replay control", () => {
  it("offers Ver intro from the ship, on the sky, and reports the press", async () => {
    const onReplayIntro = vi.fn()
    await toSky({ onReplayIntro })
    pressShip("Ver intro")
    expect(onReplayIntro).toHaveBeenCalledTimes(1)
  })

  it("is not offered without a handler", async () => {
    await toSky()
    openShip()
    expect(offered("Pilotar")).toBeTruthy()
    expect(offered("Ver intro")).toBeNull()
  })

  it("is not offered behind the portal", () => {
    render(<Journey projects={PROJECTS} crossed={false} onReplayIntro={vi.fn()} />)
    expect(screen.queryByRole("button", { name: "Nave", hidden: true })).toBeNull()
    expect(screen.queryByText("Ver intro")).toBeNull()
  })

  it("is not offered inside a facet", async () => {
    await toSky({ onReplayIntro: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    openShip()
    expect(offered("Pilotar")).toBeTruthy()
    expect(offered("Ver intro")).toBeNull()
  })
})

describe("Journey work mode", () => {
  const OFF = ["Historias", "Escritos", "Ahora"]

  it("opens on the sky: no portal, no ship, no session, and nothing is asked of the server", () => {
    const refreshVisitor = vi.fn()
    render(<Journey projects={PROJECTS} mode="work" refreshVisitor={refreshVisitor} />)
    expect(screen.getByRole("button", { name: "Proyectos" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "patriciopastor" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Nave", hidden: true })).toBeNull()
    expect(screen.queryByText(/sesión/)).toBeNull()
    expect(refreshVisitor).not.toHaveBeenCalled()
    expect(signIn).not.toHaveBeenCalled()
  })

  it("lights only Proyectos: the other stars are drawn off, out of reach and out of the accessibility tree", () => {
    render(<Journey projects={PROJECTS} mode="work" />)
    for (const name of OFF) {
      expect(screen.queryByRole("button", { name })).toBeNull()
      expect(screen.getByText(name).closest("[aria-hidden='true']")).not.toBeNull()
    }
  })

  it("hangs no memory orb, never summons it, and never asks for the memories", async () => {
    render(<Journey projects={PROJECTS} mode="work" />)
    expect(screen.queryByRole("button", { name: "Agregar recuerdo" })).toBeNull()
    expect(screen.queryByRole("button", { name: CTA })).toBeNull()
    fireEvent.keyDown(window, { key: "r" })
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
    expect(track.mock.calls.filter((c) => String(c[0]).startsWith("memory_"))).toEqual([])
    expect(listMemories).not.toHaveBeenCalled()
  })

  it("offers a quiet way to Mi historia on the sky instead of the intro replay", () => {
    render(<Journey projects={PROJECTS} mode="work" onReplayIntro={vi.fn()} />)
    expect(screen.queryByRole("button", { name: "Ver intro" })).toBeNull()
    const link = screen.getByRole("link", { name: "Mi historia" })
    expect(link.getAttribute("href")).toBe("/")
    expect(link.dataset.magnetic).toBe("light")
  })

  it("opens Proyectos, reads a case study and walks back out to the sky", async () => {
    render(<Journey projects={PROJECTS} mode="work" />)
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(screen.getByRole("heading", { name: "Proyectos" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Mi historia" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await settle()
    expect(screen.getByRole("heading", { level: 1, name: "Consola de prueba" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(screen.getByRole("link", { name: "Mi historia" })).toBeTruthy()
    expect(track.mock.calls).toEqual([
      ["facet_opened", { facet: "projects" }],
      ["entry_opened", { facet: "projects", index: 0 }],
    ])
  })

  it("opens a deep-linked case study straight away; Back goes to the Proyectos list, then to the sky", async () => {
    const second = { ...PROJECT, meta: { ...PROJECT.meta, slug: "otra", title: "Otra consola", order: 2 } }
    render(<Journey projects={[PROJECT, second]} mode="work" openProject="otra" />)
    await settle()
    expect(screen.getByRole("heading", { level: 1, name: "Otra consola" })).toBeTruthy()
    expect(screen.getByRole("region", { name: "Otra consola" }).textContent).toContain("con fuerza")

    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(screen.getByRole("heading", { name: "Proyectos" })).toBeTruthy()
    expect(screen.getAllByRole("listitem")).toHaveLength(2)

    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    expect(screen.getByRole("button", { name: "Proyectos" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Mi historia" })).toBeTruthy()
  })

  it("heads a case study that has a logo with it, the title still naming the heading, and lists it by its full logo", async () => {
    const branded = { ...PROJECT, meta: { ...PROJECT.meta, logo: "/projects/consola/logo.svg", mark: "/projects/consola/mark.svg" } }
    render(<Journey projects={[branded]} mode="work" openProject="consola" />)
    await settle()
    const heading = screen.getByRole("heading", { level: 1, name: "Consola de prueba" })
    expect(heading.querySelector("img")?.getAttribute("src")).toBe("/projects/consola/logo.svg")

    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    const row = screen.getByRole("button", { name: "Consola de prueba Una consola de prueba." })
    expect(row.querySelector("img")?.getAttribute("src")).toBe("/projects/consola/logo.svg")
  })

  it("reports a deep link once, as the two clicks it skipped: Proyectos, then that case study", async () => {
    const second = { ...PROJECT, meta: { ...PROJECT.meta, slug: "otra", title: "Otra consola", order: 2 } }
    const { rerender } = render(<Journey projects={[PROJECT, second]} mode="work" openProject="otra" />)
    await settle()
    const landing = [
      ["facet_opened", { facet: "projects" }],
      ["entry_opened", { facet: "projects", index: 1 }],
    ]
    expect(track.mock.calls).toEqual(landing)

    // Re-rendering, opening a stack category and walking back out report nothing more; opening a case study again is
    // a click like any other.
    rerender(<Journey projects={[PROJECT, second]} mode="work" openProject="otra" />)
    fireEvent.click(screen.getAllByRole("button", { name: "Frontend" })[0]!)
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(track.mock.calls).toEqual(landing)
    fireEvent.click(screen.getByRole("button", { name: /Consola de prueba/ }))
    await settle()
    expect(track.mock.calls).toEqual([...landing, ["entry_opened", { facet: "projects", index: 0 }]])
  })

  it("reports nothing on its own when the journey opens on the sky or behind the portal", () => {
    render(<Journey projects={PROJECTS} mode="work" />)
    cleanup()
    render(<Journey projects={PROJECTS} mode="work" openProject="nope" />)
    cleanup()
    render(<Journey projects={PROJECTS} crossed={false} />)
    expect(track).not.toHaveBeenCalled()
  })

  it("opens on the sky for a case study it does not know", () => {
    render(<Journey projects={PROJECTS} mode="work" openProject="nope" />)
    expect(screen.queryByRole("heading", { level: 1, name: "Consola de prueba" })).toBeNull()
    expect(screen.getByRole("button", { name: "Proyectos" })).toBeTruthy()
  })

  it("opens Proyectos with no case study at all: the place says so", () => {
    render(<Journey projects={[]} published={{ projects: [] }} mode="work" />)
    fireEvent.click(screen.getByRole("button", { name: "Proyectos" }))
    expect(screen.getByRole("heading", { name: "Proyectos" })).toBeTruthy()
    expect(screen.getByText("Todavía no hay proyectos para mostrar.")).toBeTruthy()
  })

  it("keeps the story when no mode is given: behind the portal first, with no Mi historia", () => {
    render(<Journey projects={PROJECTS} />)
    expect(screen.queryByRole("button", { name: "Historias" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Mi historia" })).toBeNull()
  })

  it("clears its timers on unmount", () => {
    render(<Journey projects={PROJECTS} mode="work" openProject="consola" />)
    cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })
})

/** Across the portal, on the sky; an approved visitor unless told otherwise. */
async function toSky(props: Partial<Parameters<typeof Journey>[0]> = {}) {
  const view = render(<Journey projects={PROJECTS} crossed visitor={APPROVED} {...props} />)
  await act(() => vi.advanceTimersByTimeAsync(0))
  return view
}

describe("Journey memory orb", () => {
  it("offers the orb on the sky only: not behind the portal, not inside a facet", async () => {
    render(<Journey projects={PROJECTS} crossed={false} visitor={APPROVED} />)
    expect(screen.queryByRole("button", { name: "Agregar recuerdo" })).toBeNull()
    cleanup()
    await toSky()
    expect(screen.getByRole("button", { name: "Agregar recuerdo" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.queryByRole("button", { name: "Agregar recuerdo" })).toBeNull()
  })

  it("flies through the portal to the memories space and comes back to the sky", async () => {
    await toSky({ onReplayIntro: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    expect(track).toHaveBeenLastCalledWith("memory_orb_opened")
    // The portal is opening: the sky's stars and the ship are gone, the memories are not here yet.
    expect(screen.queryByRole("button", { name: "Agregar recuerdo" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Historias" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
    expect(shipOff()).toBe(true)

    await act(() => vi.advanceTimersByTimeAsync(1800))
    expect(screen.getByRole("heading", { name: "Recuerdos" })).toBeTruthy()
    expect(screen.getByText("Todavía no hay recuerdos.")).toBeTruthy()
    openShip()
    expect(offered("Cerrar sesión")).toBeTruthy()
    expect(offered("Ver intro")).toBeNull()
    closeShip()

    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    // The way back runs the tunnel too: the sky is not here yet, and the trip is faster than the way in.
    expect(screen.queryByRole("button", { name: "Historias" })).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS + 50))
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Agregar recuerdo" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
  })

  it("returns through the portal: the tunnel opens over the memories, then fades into the sky", async () => {
    await toSky({ onReplayIntro: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + 100))
    await act(() => vi.advanceTimersByTimeAsync(ORB_EXIT_MS + 100))
    expect(document.querySelector("[data-portal]")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    // The tunnel is up and the memories are still beneath it; the way back cannot be pressed twice.
    expect(document.querySelector("[data-portal]")).not.toBeNull()
    expect(screen.getByRole("heading", { name: "Recuerdos" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Universo" })).toBeNull()
    expect(shipOff()).toBe(true)

    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS - 50))
    expect(screen.queryByRole("button", { name: "Historias" })).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(100))
    // Arrived: the sky is back, the tunnel lingers over it for its half-second fade, then goes.
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
    openShip()
    expect(offered("Ver intro")).toBeTruthy()
    closeShip()
    expect(document.querySelector("[data-portal]")).not.toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_EXIT_MS + 50))
    expect(document.querySelector("[data-portal]")).toBeNull()
    cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("takes the whole return in about half the time of the way in", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + ORB_EXIT_MS + 100))
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS + ORB_RETURN_EXIT_MS + 100))
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
    expect(document.querySelector("[data-portal]")).toBeNull()
    expect(ORB_RETURN_MS + ORB_RETURN_EXIT_MS).toBeLessThan((ORB_WARP_MS + ORB_EXIT_MS) / 1.6)
  })

  it("clears its timers if the visitor leaves in the middle of the way back", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + ORB_EXIT_MS + 100))
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS / 2))
    cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })

  describe("under reduced motion", () => {
    beforeEach(() => {
      vi.stubGlobal(
        "matchMedia",
        (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }),
      )
    })
    afterEach(() => vi.unstubAllGlobals())

    it("crossfades back to the sky in a moment, with no tunnel", async () => {
      await toSky()
      fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
      await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + ORB_EXIT_MS + 100))
      fireEvent.click(screen.getByRole("button", { name: "Universo" }))
      expect(document.querySelector("[data-portal]")).toBeNull()
      expect(screen.getByRole("heading", { name: "Recuerdos" })).toBeTruthy()
      // The memories fade out over the sky instead of being cut.
      const place = screen.getByRole("heading", { name: "Recuerdos" }).closest("[data-memories-layer]") as HTMLElement
      expect(place.style.opacity).toBe("0")
      await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_REDUCED_MS + 50))
      expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
      expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
      expect(document.querySelector("[data-portal]")).toBeNull()
      cleanup()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it("tracks the orb once, with no props", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    const orbCalls = track.mock.calls.filter((c) => c[0] === "memory_orb_opened")
    expect(orbCalls).toEqual([["memory_orb_opened"]])
  })

  it("tracks memory_orb_summoned once per R on the sky, with no props", async () => {
    await toSky()
    fireEvent.keyDown(window, { key: "r" })
    fireEvent.keyDown(window, { key: "R" })
    fireEvent.keyDown(window, { key: "r", repeat: true })
    fireEvent.keyDown(window, { key: "r", ctrlKey: true })
    const calls = track.mock.calls.filter((c) => c[0] === "memory_orb_summoned")
    expect(calls).toEqual([["memory_orb_summoned"], ["memory_orb_summoned"]])
  })

  it("never summons behind the portal or inside a facet", async () => {
    render(<Journey projects={PROJECTS} crossed={false} visitor={APPROVED} />)
    fireEvent.keyDown(window, { key: "r" })
    cleanup()
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    fireEvent.keyDown(window, { key: "r" })
    expect(track.mock.calls.filter((c) => c[0] === "memory_orb_summoned")).toEqual([])
  })

  it("does not summon while the intro layer is replaying over the sky", async () => {
    await toSky()
    const layer = document.createElement("div")
    layer.setAttribute("data-blocks-shortcuts", "")
    document.body.appendChild(layer)
    fireEvent.keyDown(window, { key: "r" })
    layer.remove()
    expect(track.mock.calls.filter((c) => c[0] === "memory_orb_summoned")).toEqual([])
  })

  it("keeps the facet journey working after a round trip to the memories", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(1800))
    fireEvent.click(screen.getByRole("button", { name: "Universo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS + 50))
    fireEvent.click(screen.getByRole("button", { name: "Ahora" }))
    expect(screen.getByRole("heading", { name: "Ahora" })).toBeTruthy()
  })

  it("lets the portal layer go after it has opened, and clears its timers on unmount", async () => {
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(1800))
    expect(document.querySelector("[data-portal]")).not.toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(1400))
    expect(document.querySelector("[data-portal]")).toBeNull()
    cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("Journey memory star by visitor", () => {
  const portal = () => document.querySelector("[data-portal]")
  /** The orb's button, wherever a dialog left it in the accessibility tree. */
  const star = (name: string) => screen.getByRole("button", { name, hidden: true })

  it("names the star after what a click will do", async () => {
    const cases: [Visitor, string][] = [
      [APPROVED, "Agregar recuerdo"],
      [ANON, CTA],
      [{ status: "loading" }, CTA],
      [PENDING, "Tu cuenta espera aprobación"],
    ]
    for (const [visitor, label] of cases) {
      const { container } = await toSky({ visitor })
      expect(star(label)).toBeTruthy()
      expect(container.querySelector("[data-orb-tag]")!.textContent, visitor.status).toContain(label)
      // Locked unless approved: a padlock mark, not only a colour.
      expect(!!container.querySelector("[data-orb-lock]"), visitor.status).toBe(visitor.status !== "approved")
      cleanup()
    }
  })

  it("anonymous: opens the sign-in panel, with no warp, no memories request and no change of screen", async () => {
    await toSky({ visitor: ANON })
    fireEvent.click(star(CTA))
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(track).toHaveBeenCalledWith("sign_in_opened", { source: "star" })
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + ORB_EXIT_MS + 100))
    expect(portal()).toBeNull()
    expect(listMemories).not.toHaveBeenCalled()
    expect(screen.queryByRole("heading", { name: "Recuerdos", hidden: true })).toBeNull()
    expect(screen.getByRole("button", { name: "Historias", hidden: true })).toBeTruthy()
    expect(track).not.toHaveBeenCalledWith("memory_orb_opened")
  })

  it("anonymous, then approved from the star: goes on into the memories by itself", async () => {
    signIn.mockResolvedValue({ ok: true, visitor: APPROVED })
    await toSky({ visitor: ANON })
    fireEvent.click(star(CTA))
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "ana" } })
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secreto1" } })
    fireEvent.submit(screen.getByLabelText("Contraseña").closest("form")!)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(portal()).not.toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + 100))
    expect(screen.getByRole("heading", { name: "Recuerdos" })).toBeTruthy()
    expect(listMemories).toHaveBeenCalledTimes(1)
  })

  it("anonymous, then a pending account from the star: shows the waiting state instead", async () => {
    signIn.mockResolvedValue({ ok: true, visitor: PENDING })
    await toSky({ visitor: ANON })
    fireEvent.click(star(CTA))
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "ana" } })
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secreto1" } })
    fireEvent.submit(screen.getByLabelText("Contraseña").closest("form")!)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByRole("status").textContent).toContain("Tu cuenta espera aprobación")
    expect(portal()).toBeNull()
    expect(listMemories).not.toHaveBeenCalled()
  })

  it("pending: asks again first, and goes in when the account was approved meanwhile", async () => {
    const refreshVisitor = vi.fn(async () => APPROVED)
    await toSky({ visitor: PENDING, refreshVisitor })
    fireEvent.click(star("Tu cuenta espera aprobación"))
    expect(refreshVisitor).toHaveBeenCalledTimes(1)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(portal()).not.toBeNull()
    expect(track).toHaveBeenCalledWith("memory_orb_opened")
  })

  it("pending: still waiting, a small waiting state with a link to message me on Instagram, and no memories request", async () => {
    const refreshVisitor = vi.fn(async () => PENDING)
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    await toSky({ visitor: PENDING, refreshVisitor })
    fireEvent.click(star("Tu cuenta espera aprobación"))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole("status").textContent).toContain("Tu cuenta espera aprobación")
    const link = screen.getByRole("link", { name: "Escríbeme por Instagram" })
    expect(link.getAttribute("href")).toBe("https://ig.me/m/patriciopastor_")
    fireEvent.click(link)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(track).toHaveBeenCalledWith("access_requested")
    expect(portal()).toBeNull()
    expect(listMemories).not.toHaveBeenCalled()
    expect(JSON.stringify(track.mock.calls)).not.toContain("ana")
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }))
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("rejected: a neutral line, no link, no memories", async () => {
    const refreshVisitor = vi.fn(async () => REJECTED)
    await toSky({ visitor: REJECTED, refreshVisitor })
    fireEvent.click(star("Sin acceso a los recuerdos"))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole("status").textContent).toContain("Esta cuenta no tiene acceso a los recuerdos.")
    expect(screen.queryByRole("link", { name: "Escríbeme por Instagram" })).toBeNull()
    expect(listMemories).not.toHaveBeenCalled()
  })

  it("loading: waits for the answer, then acts on it", async () => {
    let answer!: (v: Visitor) => void
    const refreshVisitor = vi.fn(() => new Promise<Visitor>((r) => (answer = r)))
    await toSky({ visitor: { status: "loading" }, refreshVisitor })
    fireEvent.click(star(CTA))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(portal()).toBeNull()
    await act(async () => answer(ANON))
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(listMemories).not.toHaveBeenCalled()
  })

  it("R calls a locked star like any other, and never opens the memories or the panel by itself", async () => {
    await toSky({ visitor: ANON })
    fireEvent.keyDown(window, { key: "r" })
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(track.mock.calls.filter((c) => c[0] === "memory_orb_summoned")).toEqual([["memory_orb_summoned"]])
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(portal()).toBeNull()
    expect(listMemories).not.toHaveBeenCalled()
  })
})

describe("Journey memories without a session", () => {
  it("shows the sign-in CTA inside, and reloads the memories once approved", async () => {
    listMemories.mockResolvedValueOnce({ ok: false, reason: "no_session" }).mockResolvedValue({ ok: true, memories: [] })
    signIn.mockResolvedValue({ ok: true, visitor: APPROVED })
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + 100))
    expect(screen.getByRole("status").textContent).toBe("Inicia sesión para ver los recuerdos.")
    fireEvent.click(screen.getAllByRole("button", { name: "Iniciar sesión" })[0]!)
    expect(track).toHaveBeenCalledWith("sign_in_opened", { source: "memories" })
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "ana" } })
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secreto1" } })
    fireEvent.submit(screen.getByLabelText("Contraseña").closest("form")!)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(listMemories).toHaveBeenCalledTimes(2)
    expect(screen.getByText("Todavía no hay recuerdos.")).toBeTruthy()
  })
})

describe("Journey session, from the ship", () => {
  it("incognito: says so, and Iniciar sesión opens the panel", async () => {
    await toSky({ visitor: ANON })
    openShip()
    expect(screen.getByText("De incógnito")).toBeTruthy()
    fireEvent.click(offered("Iniciar sesión")!)
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(track).toHaveBeenCalledWith("sign_in_opened", { source: "sky" })
  })

  it("signed in: the username and Cerrar sesión", async () => {
    signOut.mockResolvedValue(true)
    await toSky({ visitor: PENDING })
    // Nobody's name hangs in the sky: it is said once, in the cabin.
    expect(screen.queryByText("@ana")).toBeNull()
    openShip()
    expect(screen.getAllByText("@ana")).toHaveLength(1)
    fireEvent.click(offered("Cerrar sesión")!)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it("shows nothing while the session is unknown, and nothing behind the portal", async () => {
    await toSky({ visitor: { status: "loading" } })
    openShip()
    expect(offered("Pilotar")).toBeTruthy()
    expect(offered("Iniciar sesión")).toBeNull()
    expect(offered("Cerrar sesión")).toBeNull()
    expect(screen.queryByText(/De incógnito|@/)).toBeNull()
    cleanup()
    render(<Journey projects={PROJECTS} crossed={false} visitor={APPROVED} />)
    expect(screen.queryByText(/sesión|@ana/)).toBeNull()
  })

  it("a sign-out that fails says so and offers to try again", async () => {
    signOut.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await toSky({ visitor: PENDING })
    pressShip("Cerrar sesión")
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole("alert").textContent).toBe("No se cerró la sesión.")
    fireEvent.click(offered("Reintentar")!)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("a sign-out that fails after the cabin was closed opens it again to say so", async () => {
    let answer!: (done: boolean) => void
    signOut.mockReturnValueOnce(new Promise((r) => (answer = r)))
    await toSky({ visitor: PENDING })
    pressShip("Cerrar sesión")
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    await act(async () => answer(false))
    expect(screen.getByRole("alert").textContent).toBe("No se cerró la sesión.")
    expect(offered("Reintentar")).toBeTruthy()
  })

  it("an old failed sign-out is not shown against a new session", async () => {
    signOut.mockResolvedValueOnce(false)
    const { rerender } = render(<Journey projects={PROJECTS} crossed visitor={PENDING} />)
    await act(() => vi.advanceTimersByTimeAsync(3000))
    pressShip("Cerrar sesión")
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole("alert")).toBeTruthy()
    rerender(<Journey projects={PROJECTS} crossed visitor={ANON} />)
    rerender(<Journey projects={PROJECTS} crossed visitor={PENDING} />)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("@ana")).toBeTruthy()
  })

  it("signing out in the memories returns to the sky", async () => {
    signOut.mockResolvedValue(true)
    await toSky()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recuerdo" }))
    await act(() => vi.advanceTimersByTimeAsync(ORB_WARP_MS + ORB_EXIT_MS + 100))
    pressShip("Cerrar sesión")
    // The sign-out answers first; the way back's timer is armed after it.
    await act(() => vi.advanceTimersByTimeAsync(0))
    await act(() => vi.advanceTimersByTimeAsync(ORB_RETURN_MS + ORB_RETURN_EXIT_MS + 100))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("heading", { name: "Recuerdos" })).toBeNull()
    expect(screen.getByRole("button", { name: "Historias" })).toBeTruthy()
  })
})
