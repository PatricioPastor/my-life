import { beforeEach, describe, expect, it, vi } from "vitest"

const ask = vi.hoisted(() => ({ askForEntries: vi.fn(), askForEntry: vi.fn() }))
vi.mock("@/features/content/reader/ask", () => ask)

import { createContentStore, entryKey } from "./content-store"

const summary = (slug: string, visibility = "public") => ({ slug, title: slug, visibility })
const REF = { facet: "stories" as const, slug: "uno" }
const later = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
const FAILED = { ok: false, error: "unavailable" }

beforeEach(() => {
  ask.askForEntries.mockReset().mockResolvedValue({ ok: true, entries: [summary("uno")] })
  ask.askForEntry.mockReset().mockResolvedValue({ ok: true, entry: { slug: "uno", body: "Texto" } })
})

describe("lists", () => {
  it("are asked for, and say so while they come", async () => {
    const store = createContentStore()
    const done = store.askList("ana", "stories")
    expect(store.read("ana").lists.stories).toEqual({ state: "loading" })
    await done
    expect(store.read("ana").lists.stories).toEqual({ state: "ready", entries: [summary("uno")] })
  })

  it("keep what they had when asking again fails", async () => {
    const store = createContentStore()
    await store.askList("ana", "stories")
    ask.askForEntries.mockResolvedValue(FAILED)
    await store.askList("ana", "stories")
    expect(store.read("ana").lists.stories).toEqual({ state: "failed", entries: [summary("uno")] })
  })
})

describe("entries", () => {
  it("are asked for once each time one is opened, keeping the text on screen meanwhile", async () => {
    const store = createContentStore()
    const first = store.askEntry("ana", REF)
    expect(store.read("ana").entries[entryKey(REF)]).toEqual({ state: "loading" })
    await first
    const shown = store.read("ana").entries[entryKey(REF)]
    expect(shown).toEqual({ state: "ready", entry: { slug: "uno", body: "Texto" } })
    ask.askForEntry.mockResolvedValue({ ok: true, entry: { slug: "uno", body: "Texto" } })
    const again = store.askEntry("ana", REF)
    expect(store.read("ana").entries[entryKey(REF)]).toBe(shown)
    await again
    // The same text is the same object: nothing on the page is drawn again.
    expect(store.read("ana").entries[entryKey(REF)]).toBe(shown)
    ask.askForEntry.mockResolvedValue(FAILED)
    await store.askEntry("ana", REF)
    expect(store.read("ana").entries[entryKey(REF)]).toBe(shown)
  })

  it("are asked for once while the answer is on its way, by the same reader", async () => {
    const store = createContentStore()
    await Promise.all([store.askEntry(undefined, REF), store.askEntry(null, REF), store.askList(null, "stories"), store.askList(null, "stories")])
    expect([ask.askForEntry.mock.calls.length, ask.askForEntries.mock.calls.length]).toEqual([1, 1])
    await Promise.all([store.askEntry(null, REF), store.askEntry("ana", REF)])
    expect(ask.askForEntry).toHaveBeenCalledTimes(3)
  })

  it("go when the reader may no longer have them", async () => {
    const store = createContentStore()
    await store.askEntry("ana", REF)
    ask.askForEntry.mockResolvedValue({ ok: true, entry: null })
    await store.askEntry("ana", REF)
    expect(store.read("ana").entries[entryKey(REF)]).toEqual({ state: "gone" })
  })

  it("say when they could not be loaded, and can be asked for again", async () => {
    const store = createContentStore()
    ask.askForEntry.mockResolvedValueOnce(FAILED)
    await store.askEntry(null, REF)
    expect(store.read(null).entries[entryKey(REF)]).toEqual({ state: "failed" })
    await store.askEntry(null, REF)
    expect(store.read(null).entries[entryKey(REF)]).toMatchObject({ state: "ready" })
  })
})

describe("who is reading", () => {
  it("shows nothing of one account to another, or to nobody, from the moment it changes", async () => {
    const store = createContentStore()
    await store.askList("ana", "stories")
    await store.askEntry("ana", REF)
    for (const who of [null, "luis"]) expect(store.read(who)).toEqual({ lists: {}, entries: {} })
    // And forgets it as soon as anyone else asks.
    await store.askList(null, "now")
    expect(JSON.stringify(store.read("ana"))).not.toContain("uno")
  })

  it("throws away an answer that arrives after its reader has gone", async () => {
    const store = createContentStore()
    const slow = later()
    ask.askForEntries.mockReturnValueOnce(slow.promise)
    const asked = store.askList("ana", "stories")
    await store.askList(null, "now")
    slow.resolve({ ok: true, entries: [summary("secreta", "approved")] })
    await asked
    expect(JSON.stringify([store.read(null), store.read("ana")])).not.toContain("secreta")
  })

  it("keeps what was asked for before the session was known: the server already knew it", async () => {
    const store = createContentStore()
    await store.askEntry(undefined, REF)
    expect(store.read("ana").entries[entryKey(REF)]).toMatchObject({ state: "ready" })
    await store.askList("ana", "stories")
    expect(store.read("ana").entries[entryKey(REF)]).toMatchObject({ state: "ready" })
    expect(store.read(null).entries).toEqual({})
  })
})

it("tells who listens, and gives the same object while nothing changes", async () => {
  const store = createContentStore()
  const heard = vi.fn()
  const stop = store.subscribe(heard)
  await store.askList(null, "stories")
  expect(heard).toHaveBeenCalledTimes(2)
  expect(store.read(null)).toBe(store.read(null))
  stop()
  await store.askList(null, "stories")
  expect(heard).toHaveBeenCalledTimes(2)
})
