// @vitest-environment node
/** The public cache over the real Next.js data cache (IncrementalCache, unstable_cache, updateTag). */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, { AsyncLocalStorage: process.getBuiltinModule("node:async_hooks").AsyncLocalStorage })
})
vi.mock("server-only", () => ({}))
const { listPublished, getPublished } = vi.hoisted(() => ({ listPublished: vi.fn(), getPublished: vi.fn() }))
vi.mock("./prisma-content-repository", () => ({
  PrismaContentRepository: class {
    listPublished = listPublished
    getPublished = getPublished
  },
}))

import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external"
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external"
import { IncrementalCache } from "next/dist/server/lib/incremental-cache"
import { executeRevalidates } from "next/dist/server/revalidation-utils"
import { expirePublicContent, LAST_COPY_MS, loadPublicEntries, loadPublicEntry, PUBLIC_COPY_MS, readPublicEntries } from "./public-content"

const missing = async () => {
  throw new Error("ENOENT")
}
const incrementalCache = new IncrementalCache({
  dev: false, minimalMode: false, flushToDisk: false, requestHeaders: {}, maxMemoryCacheSize: 1e6, serverDistDir: "/none/server",
  fs: { readFile: missing, stat: missing }, getPrerenderManifest: () => ({ preview: { previewModeId: "x" }, routes: {} }),
} as never)

function request<T>(phase: "render" | "action", work: () => Promise<T>): Promise<T> {
  const store = { incrementalCache, route: "/x", page: "/x/page", nextFetchId: 1, pendingRevalidatedTags: [], cacheLifeProfiles: {} } as never
  const unit = { type: "request", phase, url: { pathname: "/x", search: "" }, implicitTags: { tags: [], expirationsByCacheKind: new Map() } } as never
  return workAsyncStorage.run(store, () =>
    workUnitAsyncStorage.run(unit, async () => {
      const result = await work()
      await executeRevalidates(store)
      return result
    }),
  )
}
/** The second purge never runs: there is no `afterContext` here, as when the instance dies before it. */
const purge = () => request("action", async () => expirePublicContent())
const slugs = async () => (await request("render", () => loadPublicEntries("stories"))).map((e) => e.slug)
const secret = { slug: "secreto", visibility: "public" }

const entry = (links: Record<string, unknown> = {}) => ({ ...secret, title: "Título secreto", body: "Texto secreto", links })
const text = async () => JSON.stringify(await request("render", () => loadPublicEntry("stories", "secreto")))

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://app_user@db.invalid/x")
  vi.useFakeTimers({ toFake: ["Date", "performance"] })
  listPublished.mockReset().mockResolvedValue([secret])
  getPublished.mockReset().mockResolvedValue(entry())
  vi.advanceTimersByTime(5)
  await purge()
  vi.advanceTimersByTime(5)
})

it("keeps a copy for a minute, so the pages made meanwhile ask the database once", async () => {
  expect(await slugs()).toEqual(["secreto"])
  vi.advanceTimersByTime(PUBLIC_COPY_MS)
  expect(await slugs()).toEqual(["secreto"])
  expect(listPublished).toHaveBeenCalledTimes(1)
  expect(PUBLIC_COPY_MS).toBeLessThanOrEqual(60_000)
})

it("drops a restricted entry with the purge", async () => {
  expect(await slugs()).toEqual(["secreto"])
  vi.advanceTimersByTime(5)
  listPublished.mockResolvedValue([])
  await purge()
  expect(await slugs()).toEqual([])
})

/** A read that starts, sees the entry public, and only answers once the entry has been restricted and purged. */
async function race(mock: typeof listPublished, before: unknown, after: () => void, read: () => Promise<unknown>) {
  let finish!: (value: unknown) => void
  mock.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const slow = read()
  await vi.waitFor(() => expect(mock).toHaveBeenCalled())
  after()
  await purge()
  vi.advanceTimersByTime(5)
  finish(before)
  await slow
}

// S2: a read that started before the restriction stores its copy after the purge, and nothing purges again.
describe.each([
  ["just past the bound", PUBLIC_COPY_MS],
  ["after a week without a visit", 7 * 24 * 3_600_000],
])("a copy a racing read stored, %s", (_label, later) => {
  it("is not served as a list", async () => {
    await race(listPublished, [secret], () => void listPublished.mockResolvedValue([]), slugs)
    vi.advanceTimersByTime(later)
    expect(await slugs()).toEqual([])
    expect(await slugs()).toEqual([])
  })

  it("is not served as an entry, even while the list still names it", async () => {
    await race(getPublished, entry(), () => void getPublished.mockResolvedValue(null), text)
    vi.advanceTimersByTime(later)
    expect(await text()).toBe("null")
    expect(await text()).toBe("null")
  })

  it("is not served as the title of a link inside another entry", async () => {
    const linked = { e1: { id: "e1", facet: "now", slug: "otra", title: "Otra, ya restringida" } }
    await race(getPublished, entry(linked), () => void getPublished.mockResolvedValue(entry()), text)
    vi.advanceTimersByTime(later)
    expect(await text()).not.toContain("ya restringida")
    expect(await text()).toContain("Texto secreto")
  })

  it("is not served when the database cannot be asked either: nothing is, instead", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    await race(listPublished, [secret], () => void listPublished.mockRejectedValue(new Error("down")), slugs)
    vi.advanceTimersByTime(later)
    expect(await slugs()).toEqual([])
  })
})

describe("while the database does not answer", () => {
  const read = () => request("render", () => readPublicEntries("stories"))
  const down = () => {
    for (const mock of [listPublished, getPublished]) mock.mockRejectedValue(new Error("connect app_user:hunter2@db"))
  }
  let said: () => string
  beforeEach(() => {
    const spies = [vi.spyOn(console, "warn"), vi.spyOn(console, "error")].map((spy) => spy.mockReset().mockImplementation(() => {}))
    said = () => spies.flatMap((spy) => spy.mock.calls.flat()).map((part) => (part instanceof Error ? `${part.message} ${part.stack}` : String(part))).join(" ")
  })

  it.each([
    ["a minute", PUBLIC_COPY_MS + 1],
    ["most of a day", LAST_COPY_MS - 1000],
  ])("goes on with the last list and the last text it had, %s old, and asks again", async (_label, later) => {
    await slugs()
    await text()
    down()
    vi.advanceTimersByTime(later)
    expect(await slugs()).toEqual(["secreto"])
    expect(await text()).toContain("Texto secreto")
    expect(said()).not.toContain("hunter2")
    listPublished.mockResolvedValue([secret, { slug: "nueva", visibility: "public" }])
    expect(await slugs()).toEqual(["secreto", "nueva"])
  })

  it("lets go of it after a day: not known, which is not the same as empty", async () => {
    await slugs()
    down()
    vi.advanceTimersByTime(LAST_COPY_MS + 1)
    expect(await read()).toBeNull()
  })

  it("never goes back to what there was before a purge: that may be restricted now", async () => {
    await slugs()
    await text()
    vi.advanceTimersByTime(5)
    await purge()
    down()
    vi.advanceTimersByTime(5)
    expect(await read()).toBeNull()
    expect(await text()).toBe("null")
  })
})
