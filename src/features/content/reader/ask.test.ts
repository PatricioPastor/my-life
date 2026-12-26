import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { askForEntries, askForEntry } from "./ask"

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => void vi.stubGlobal("fetch", fetchMock.mockReset()))
afterEach(() => void vi.unstubAllGlobals())
const FAILED = { ok: false, error: "unavailable" }

describe("asking for entries", () => {
  it("asks our own address, as the visitor, and never through a cache", async () => {
    fetchMock.mockImplementation(async (url) => Response.json(String(url).endsWith("/uno") ? { ok: true, entry: null } : { ok: true, entries: [] }))
    expect(await askForEntries("writings")).toEqual({ ok: true, entries: [] })
    expect(await askForEntry("writings", "uno")).toEqual({ ok: true, entry: null })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/content/entries/writings", "/api/content/entries/writings/uno"])
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ credentials: "same-origin", cache: "no-store" })
  })

  it.each<[string, () => Promise<Response>]>([
    ["there is no network", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server fails", async () => new Response("<html>", { status: 500 })],
    ["the answer is cut short", async () => new Response('{"ok":true,"ent')],
    ["the answer is something else", async () => Response.json({ hello: 1 })],
  ])("is unavailable, and never throws, when %s", async (_label, answer) => {
    fetchMock.mockImplementation(answer)
    expect(await askForEntries("now")).toEqual(FAILED)
    expect(await askForEntry("now", "uno")).toEqual(FAILED)
  })
})
