// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ listPublished: vi.fn(), getPublished: vi.fn() }))
vi.mock("@/features/content/actions", () => actions)

import * as entry from "./[slug]/route"
import * as list from "./route"

const url = new Request("https://site.test/api/content/entries/stories")
const getList = (facet: string) => list.GET(url, { params: Promise.resolve({ facet }) })
const getEntry = (facet: string, slug: string) => entry.GET(url, { params: Promise.resolve({ facet, slug }) })
const HEADERS = ["private, no-store", "same-origin"]
const headersOf = (r: Response) => [r.headers.get("cache-control"), r.headers.get("cross-origin-resource-policy")]

beforeEach(() => void vi.clearAllMocks())

describe("the entries a reader asks for", () => {
  it("are decided on every request", () => {
    expect([list.dynamic, entry.dynamic]).toEqual(["force-dynamic", "force-dynamic"])
  })

  it("come from the same reads as everywhere else, kept by nobody", async () => {
    actions.listPublished.mockResolvedValue({ ok: true, entries: [{ slug: "uno" }] })
    actions.getPublished.mockResolvedValue({ ok: true, entry: { slug: "uno" } })
    const [one, two] = [await getList("stories"), await getEntry("stories", "uno")]
    expect(await one.json()).toEqual({ ok: true, entries: [{ slug: "uno" }] })
    expect(await two.json()).toEqual({ ok: true, entry: { slug: "uno" } })
    expect([headersOf(one), headersOf(two)]).toEqual([HEADERS, HEADERS])
    expect([one.status, two.status]).toEqual([200, 200])
    expect(actions.listPublished.mock.calls).toEqual([["stories"]])
    expect(actions.getPublished.mock.calls).toEqual([["stories", "uno"]])
  })

  it("say the same of an entry that is restricted and of one that does not exist", async () => {
    actions.getPublished.mockResolvedValue({ ok: true, entry: null })
    const [restricted, missing] = [await getEntry("stories", "secreta"), await getEntry("stories", "nada")]
    expect([restricted.status, [...restricted.headers], await restricted.text()]).toEqual([missing.status, [...missing.headers], await missing.text()])
  })

  it("answer 503 when they cannot be read, so nobody takes it for an empty star", async () => {
    actions.listPublished.mockResolvedValue({ ok: false, error: "unavailable" })
    actions.getPublished.mockResolvedValue({ ok: false, error: "unavailable" })
    for (const response of [await getList("now"), await getEntry("now", "uno")]) {
      expect([response.status, headersOf(response), await response.json()]).toEqual([503, HEADERS, { ok: false, error: "unavailable" }])
    }
  })
})
