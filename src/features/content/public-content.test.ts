// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

interface Cached {
  value: string
  tags: string[]
}
/** `unstable_cache` as Next.js documents it: keyed by key parts and arguments, JSON in and out, a rejection not kept. */
const next = vi.hoisted(() => ({
  store: new Map<string, Cached>(),
  lifetimes: [] as unknown[],
  after: [] as (() => Promise<void>)[],
  afterFails: false,
}))
const drop = (tag: string) => {
  for (const [key, entry] of next.store) if (entry.tags.includes(tag)) next.store.delete(key)
}
/** `after`: the work runs once the answer has gone, when the test says so. */
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    if (next.afterFails) throw new Error("waitUntil is not available")
    next.after.push(task)
  },
}))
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
  updateTag: (tag: string) => drop(tag),
  // Any other profile would go on serving the old copy while a new one is made.
  revalidateTag: (tag: string, profile: { expire?: number }) => void (profile?.expire === 0 && drop(tag)),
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
import { expirePublicContent, loadPublicEntries, loadPublicEntry, PUBLIC_CONTENT_TAG, readPublicEntries, SECOND_PURGE_MS } from "./public-content"

const summary = (slug: string, visibility = "public") => ({ id: slug, facet: "writings", slug, title: slug, visibility })
const entry = (slug: string, visibility = "public") => ({ ...summary(slug, visibility), body: { version: 1, blocks: [], annotations: {} }, assets: [], links: {} })
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  next.store.clear()
  next.lifetimes.length = 0
  next.after.length = 0
  next.afterFails = false
  vi.unstubAllEnvs()
  vi.stubEnv("DATABASE_URL", "postgresql://app_user@db.invalid/x")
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
    expect([...next.store.values()].some((cached) => cached.value.includes("[]"))).toBe(false)
    expect(warn.mock.calls.flat().join(" ")).not.toContain("hunter2")
    // Back up: the very next read has the content.
    repository.failure = null
    repository.listPublished.mockResolvedValue([summary("uno")])
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
  })

  it("is read again after a minute, should every purge be lost", async () => {
    await loadPublicEntries("writings")
    // The name of the time since the last purge does not age; what is read does.
    expect(next.lifetimes).toEqual([false, 60])
  })

  it("needs no database: with none configured it says so without asking, at build too", async () => {
    vi.stubEnv("DATABASE_URL", "")
    for (const phase of ["", "phase-production-build"]) {
      vi.stubEnv("NEXT_PHASE", phase)
      expect(await readPublicEntries("writings")).toBeNull()
      expect(await loadPublicEntry("writings", "uno")).toBeNull()
    }
    expect(repository.listPublished).not.toHaveBeenCalled()
  })

  it("leaves a page made without a database to be made again, by a purge or in a minute: the site may run with one", async () => {
    vi.stubEnv("DATABASE_URL", "")
    await readPublicEntries("writings")
    expect(next.lifetimes).toEqual([60])
    expect([...next.store.values()].map((cached) => cached.tags)).toEqual([[PUBLIC_CONTENT_TAG]])
  })

  it("fails a build whose database does not answer, so the site there was stays, and gives no detail", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build")
    repository.listPublished.mockRejectedValue(new Error("connect postgresql://app_user:hunter2@db"))
    const failure = await readPublicEntries("writings").catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    expect(`${(failure as Error).message} ${String((failure as Error).cause)}`).not.toContain("hunter2")
  })

  it("tells an empty star from one it could not read", async () => {
    repository.listPublished.mockResolvedValueOnce([])
    expect(await readPublicEntries("writings")).toEqual([])
    repository.listPublished.mockRejectedValueOnce(new Error("down"))
    expect(await readPublicEntries("stories")).toBeNull()
  })
})

describe("expirePublicContent", () => {
  afterEach(() => void vi.useRealTimers())

  it("purges at once, for the next reader to wait for what is new", async () => {
    await loadPublicEntries("writings")
    expirePublicContent()
    expect(next.store.size).toBe(0)
  })

  // L6: the read began while the entry was public, and its answer is stored after the purge that restricting it made.
  it("purges again once no read from before can be on its way, so one that raced the first purge does not stay", async () => {
    vi.useFakeTimers()
    let answer!: (rows: unknown) => void
    repository.listPublished.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const racing = loadPublicEntries("writings")
    await vi.advanceTimersByTimeAsync(0)

    expirePublicContent()
    answer([summary("ahora-restringida")])
    await racing
    expect(JSON.stringify([...next.store.values()])).toContain("ahora-restringida")

    const second = next.after[0]!()
    await vi.advanceTimersByTimeAsync(SECOND_PURGE_MS - 1)
    expect(next.store.size).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await second
    expect(next.store.size).toBe(0)
    expect(await loadPublicEntries("writings")).toEqual([summary("uno")])
  })

  it("waits longer than a guest's read can take: Prisma gives a transaction 2 s to start and 5 s to end", () => {
    expect(SECOND_PURGE_MS).toBeGreaterThan(7000)
  })

  it("still purges, and does not fail the change, where nothing can run after the answer", async () => {
    await loadPublicEntries("writings")
    next.afterFails = true
    expect(() => expirePublicContent()).not.toThrow()
    expect(next.store.size).toBe(0)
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
