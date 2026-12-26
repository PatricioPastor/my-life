import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Visitor } from "@/features/auth"

const mocks = vi.hoisted(() => ({ askForEntry: vi.fn(), visitor: { status: "loading" } as Visitor, params: { star: "historias", slug: "secreta" } }))
vi.mock("@/features/content/reader/ask", () => ({ askForEntry: mocks.askForEntry }))
vi.mock("@/features/auth", () => ({ useVisitor: () => ({ visitor: mocks.visitor, refresh: vi.fn() }) }))
vi.mock("next/navigation", () => ({ useParams: () => mocks.params }))
vi.mock("./entry-experience", () => ({ EntryExperience: ({ openEntry }: { openEntry: unknown }) => <p>Abierta {JSON.stringify(openEntry)}</p> }))

import { EntryNotFound } from "./entry-not-found"

const page = <EntryNotFound published={{}} projects={[]} />
const show = async (visitor: Visitor) => {
  mocks.visitor = visitor
  const view = render(page)
  await act(async () => {})
  return view
}

beforeEach(() => {
  mocks.params = { star: "historias", slug: "secreta" }
  mocks.askForEntry.mockReset().mockResolvedValue({ ok: true, entry: { slug: "secreta" } })
})
afterEach(cleanup)

describe("EntryNotFound", () => {
  it("is the same page, and asks nothing, for everyone who is not approved", async () => {
    const pages: string[] = []
    for (const visitor of [{ status: "loading" }, { status: "anonymous" }, { status: "pending", username: "ana" }, { status: "rejected", username: "ana" }] as Visitor[]) {
      pages.push((await show(visitor)).container.innerHTML)
      cleanup()
    }
    expect(new Set(pages).size).toBe(1)
    expect(pages[0]).toContain("Esta página no existe o no está disponible.")
    expect(pages[0]).not.toMatch(/secreta|sesión|cuenta/)
    expect(mocks.askForEntry).not.toHaveBeenCalled()
  })

  it("opens it for an approved visitor who may have it, and closes it when they sign out", async () => {
    const view = await show({ status: "approved", username: "ana" })
    expect(mocks.askForEntry.mock.calls).toEqual([["stories", "secreta"]])
    expect(screen.getByText(/Abierta/).textContent).toContain('{"facet":"stories","slug":"secreta"}')
    mocks.visitor = { status: "anonymous" }
    view.rerender(<EntryNotFound published={{}} projects={[]} />)
    expect(screen.queryByText(/Abierta/)).toBeNull()
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy()
  })

  it.each([
    ["there is no such entry", { ok: true, entry: null }],
    ["it cannot be asked", { ok: false, error: "unavailable" }],
  ])("stays not found for an approved visitor when %s", async (_label, answer) => {
    mocks.askForEntry.mockResolvedValue(answer)
    await show({ status: "approved", username: "ana" })
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("No hay nada aquí")
  })

  it("asks nothing for an address that is no star", async () => {
    mocks.params = { star: "recuerdos", slug: "x" }
    await show({ status: "approved", username: "ana" })
    expect(mocks.askForEntry).not.toHaveBeenCalled()
  })
})
