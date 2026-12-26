// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

interface Cached {
  value: string
  tags: string[]
}
/** `unstable_cache` as Next.js documents it: keyed by key parts and arguments, JSON in and out, a rejection not kept. */
const next = vi.hoisted(() => ({ store: new Map<string, Cached>(), lifetimes: [] as unknown[] }))
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>, keys: string[], options: { tags: string[]; revalidate: number }) =>
    async (...args: unknown[]) => {
      next.lifetimes.push(options.revalidate)
      const key = JSON.stringify([keys, args])
      const hit = next.store.get(key)
      if (hit) return JSON.parse(hit.value)
      const value = await fn(...args)
      next.store.set(key, { value: JSON.stringify(value), tags: options.tags })
      return value
    },
  updateTag: (tag: string) => {
    for (const [key, entry] of next.store) if (entry.tags.includes(tag)) next.store.delete(key)
  },
}))
const repository = vi.hoisted(() => ({ listPublished: vi.fn(), getPublished: vi.fn(), failure: null as Error | null }))
vi.mock("./prisma-content-repository", () => ({
  PrismaContentRepository: class {
    constructor() {
      if (repository.failure) throw repository.failure
      return repository
    }
  },
}))

import { updateTag } from "next/cache"
import { loadPublicEntries, loadPublicEntry, PUBLIC_CONTENT_TAG } from "./public-content"

const summary = (slug: string, visibility = "public") => ({ id: slug, facet: "writings", slug, title: slug, visibility })
const entry = (slug: string, visibility = "public") => ({ ...summary(slug, visibility), body: { version: 1, blocks: [], annotations: {} }, assets: [], links: {} })
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  next.store.clear()
  next.lifetimes.length = 0
  repository.failure = null
  repository.listPublished.mockReset().mockResolvedValue([summary("uno")])
  repository.getPublished.mockReset().mockImplementation(async (_handle, _facet, slug) => entry(slug))
  warn = vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("loadPublicEntries", () => {
  it("reads as a guest, once until the tag is purged", async () => {
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
    expect(repository.listPublished.mock.calls).toEqual([[null, "writings"]])
    repository.listPublished.mockResolvedValue([])
    updateTag(PUBLIC_CONTENT_TAG)
    expect(await loadPublicEntries("writings")).toEqual([])
  })

  it("keeps each facet apart", async () => {
    await loadPublicEntries("writings")
    await loadPublicEntries("stories")
    expect(repository.listPublished.mock.calls.map((c) => c[1])).toEqual(["writings", "stories"])
  })

  it("never lets a restricted entry in, even if the database ever answered with one", async () => {
    repository.listPublished.mockResolvedValue([summary("uno"), summary("privado", "approved")])
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
    expect(JSON.stringify([...next.store.values()])).not.toContain("privado")
  })

  it.each([
    ["the database is not configured", () => (repository.failure = new Error("DATABASE_URL is not set."))],
    ["the database cannot be reached", () => repository.listPublished.mockRejectedValue(new Error("connect postgresql://app_user:hunter2@db"))],
  ])("is empty when %s, which is not cached as the content, and the page tries again in a minute", async (_label, fail) => {
    fail()
    expect(await loadPublicEntries("writings")).toEqual([])
    expect(next.lifetimes.at(-1)).toBe(60)
    expect([...next.store.values()].some((cached) => cached.value === "[]")).toBe(false)
    expect(warn.mock.calls.flat().join(" ")).not.toContain("hunter2")
    // Back up: the very next read has the content.
    repository.failure = null
    repository.listPublished.mockResolvedValue([summary("uno")])
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
  })

  it("lives an hour at most, whatever is purged: a read that raced a purge cannot stay", async () => {
    await loadPublicEntries("writings")
    expect(next.lifetimes).toEqual([3600])
  })
})

describe("loadPublicEntry", () => {
  it("reads a listed entry as a guest, once", async () => {
    expect(await loadPublicEntry("writings", "uno")).toEqual(entry("uno"))
    expect(await loadPublicEntry("writings", "uno")).toEqual(entry("uno"))
    expect(repository.getPublished.mock.calls).toEqual([[null, "writings", "uno"]])
  })

  it("is null for an address that is not listed, without asking the database or filling the cache for it", async () => {
    await loadPublicEntries("writings")
    const size = next.store.size
    for (const slug of ["otro", "x".repeat(5000), "../x"]) expect(await loadPublicEntry("writings", slug)).toBeNull()
    expect(repository.getPublished).not.toHaveBeenCalled()
    expect(next.store.size).toBe(size)
  })

  it.each([
    ["gone", null],
    ["restricted", entry("uno", "approved")],
  ])("is null until the next purge for an entry that is %s by the time it is read, never an error, which would keep an old copy", async (_label, answer) => {
    repository.getPublished.mockResolvedValue(answer)
    expect(await loadPublicEntry("writings", "uno")).toBeNull()
    expect(next.lifetimes).not.toContain(60)
    expect(JSON.stringify([...next.store.values()])).not.toContain("approved")
    repository.getPublished.mockResolvedValue(entry("uno"))
    updateTag(PUBLIC_CONTENT_TAG)
    expect(await loadPublicEntry("writings", "uno")).toEqual(entry("uno"))
  })

  it("is null when the database fails, and tries again", async () => {
    repository.getPublished.mockRejectedValueOnce(new Error("down"))
    expect(await loadPublicEntry("writings", "uno")).toBeNull()
    expect(next.lifetimes.at(-1)).toBe(60)
    expect(await loadPublicEntry("writings", "uno")).toEqual(entry("uno"))
  })
})
