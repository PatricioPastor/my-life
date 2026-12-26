// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { signedUrl } from "@/features/memories/cloudinary-url"
import { verifyOwner } from "@/shared/db/verified-owner"
import type { ContentAsset } from "../../entry"
import { MAX_CHUNK_BYTES, serveAssetWith, type ServeAssetDeps } from "./serve-asset"
import { AUDIO_TRANSFORM, imageTransform, POSTER_TRANSFORM, VIDEO_TRANSFORM } from "./transforms"

const ID = "11111111-1111-4111-8111-111111111111"
const PUBLIC_ID = "my-life/content/secreto"
const SECRET = "very-secret-api-secret"
const OWNER = verifyOwner({ username: "patricio", approval: "approved", isOwner: true })!

const IMAGE: ContentAsset = { id: ID, kind: "image", publicId: PUBLIC_ID, format: "png", bytes: 1, width: 900, height: 600, durationMs: null, alt: "", caption: "" }
const VIDEO: ContentAsset = { ...IMAGE, kind: "video", format: "mov", durationMs: 1000 }
const AUDIO: ContentAsset = { ...IMAGE, kind: "audio", format: "webm", width: null, height: null, durationMs: 1000 }

/** Byte i is `i % 251`, so a slice can be checked by value. */
const bytes = (size: number, from = 0) => Uint8Array.from({ length: size }, (_, i) => (from + i) % 251)
const read = async (response: Response) => new Uint8Array(await response.arrayBuffer())

/** Who can read the asset, and how Cloudinary answers. */
let readable: { guest: boolean; visitor: boolean; owner: boolean }
let asset: ContentAsset
let upstream: (range: string | null) => Response
let deps: ServeAssetDeps
const requested = () => vi.mocked(deps.fetch).mock.calls.map(([url, init]) => [String(url), new Headers(init?.headers).get("range")])

beforeEach(() => {
  readable = { guest: false, visitor: false, owner: false }
  asset = IMAGE
  upstream = () => new Response(bytes(100), { headers: { "content-length": "100", "set-cookie": "cld=1", "x-request-id": "cld" } })
  deps = {
    currentVisitor: vi.fn(async () => null),
    currentOwner: vi.fn(async () => null),
    find: {
      asReader: vi.fn(async (handle) => ((handle === null ? readable.guest : readable.visitor) ? asset : null)),
      asOwner: vi.fn(async () => (readable.owner ? asset : null)),
    },
    cloudinary: { cloudName: "demo", apiSecret: SECRET },
    fetch: vi.fn(async (_url, init) => upstream(new Headers(init?.headers).get("range"))) as unknown as typeof fetch,
    log: vi.fn(),
  }
})

const serve = (query = "w=640", headers: Record<string, string> = {}, id = ID) =>
  serveAssetWith(deps, { id, request: new Request(`https://site.test/api/content/assets/${id}?${query}`, { headers }) })

const signIn = () => vi.mocked(deps.currentVisitor).mockResolvedValue({ handle: "ana" })

describe("who gets an asset", () => {
  /** Every refusal: the same status, headers and empty body, and Cloudinary never asked. */
  const expectRefused = async (response: Response) => {
    expect(response.status).toBe(404)
    expect(Object.fromEntries(response.headers)).toEqual({ "cache-control": "private, no-store", "cross-origin-resource-policy": "same-origin" })
    expect((await read(response)).length).toBe(0)
    expect(deps.fetch).not.toHaveBeenCalled()
  }

  it("gives a guest an asset of a public entry, without looking at the session", async () => {
    readable.guest = true
    const response = await serve()
    expect(response.status).toBe(200)
    expect(await read(response)).toEqual(bytes(100))
    expect(deps.currentVisitor).not.toHaveBeenCalled()
  })

  it("refuses a guest anything else, and says the same as for an asset that does not exist", async () => {
    readable.visitor = readable.owner = true
    await expectRefused(await serve())
    readable.visitor = readable.owner = false
    await expectRefused(await serve())
  })

  // currentVisitor answers null for a pending or a rejected account, read fresh each time.
  it("stops at once for an account that stops being approved: the same address, refused on the next request", async () => {
    readable.visitor = true
    signIn()
    expect((await serve()).status).toBe(200)
    vi.mocked(deps.fetch).mockClear()
    vi.mocked(deps.currentVisitor).mockResolvedValue(null)
    await expectRefused(await serve())
  })

  it("stops at once when the entry is archived or unpublished, for an approved visitor too", async () => {
    signIn()
    readable.visitor = true
    expect((await serve()).status).toBe(200)
    vi.mocked(deps.fetch).mockClear()
    readable.visitor = false
    await expectRefused(await serve())
  })

  it("reads as the approved visitor, by their own handle", async () => {
    signIn()
    readable.visitor = true
    await serve()
    expect(vi.mocked(deps.find.asReader).mock.calls).toEqual([[null, ID], ["ana", ID]])
    expect(deps.currentOwner).not.toHaveBeenCalled()
  })

  it("shows the owner what is not published yet, and only the owner", async () => {
    signIn()
    readable.owner = true
    await expectRefused(await serve())
    vi.mocked(deps.currentOwner).mockResolvedValue(OWNER)
    const response = await serve()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
  })

  it.each(["", "x", "../secreto", `${ID}/..`, "AAAAAAAA-1111-4111-8111-111111111111"])("refuses %j before the database", async (id) => {
    readable.guest = true
    await expectRefused(await serveAssetWith(deps, { id, request: new Request("https://site.test/x?w=640") }))
    expect(deps.find.asReader).not.toHaveBeenCalled()
  })
})

describe("what may be asked for", () => {
  beforeEach(() => void (readable.guest = true))

  it.each(["", "w=641", "w=0640", "w=99999", "w=-1", "w=640,e_blur", "w=640&w=320", "t=f_png", "w=640&poster=1", "w=640&x=1", "poster=1"])(
    "takes only a width of the list for an image: %j is refused, and nothing is asked of Cloudinary",
    async (query) => {
      expect((await serve(query)).status).toBe(404)
      expect(deps.fetch).not.toHaveBeenCalled()
    },
  )

  it("asks Cloudinary for the signed size, in webp only for a browser that reads it", async () => {
    const webp = await serve("w=640", { accept: "image/avif,image/webp,*/*" })
    const jpg = await serve("w=1280")
    expect(requested()).toEqual([
      [signedUrl("image", "demo", PUBLIC_ID, imageTransform(640, "webp"), SECRET), null],
      [signedUrl("image", "demo", PUBLIC_ID, imageTransform(1280, "jpg"), SECRET), null],
    ])
    expect([webp, jpg].map((r) => [r.headers.get("content-type"), r.headers.get("vary")])).toEqual([
      ["image/webp", "Accept"],
      ["image/jpeg", "Accept"],
    ])
  })

  it("plays a video as mp4 and an audio as mp3, and gives a video its poster", async () => {
    asset = VIDEO
    expect((await serve("")).headers.get("content-type")).toBe("video/mp4")
    expect((await serve("poster=1")).headers.get("content-type")).toBe("image/jpeg")
    asset = AUDIO
    expect((await serve("")).headers.get("content-type")).toBe("audio/mpeg")
    expect((await serve("poster=1")).status).toBe(404)
    expect((await serve("w=640")).status).toBe(404)
    expect(requested().map(([url]) => url)).toEqual(
      [VIDEO_TRANSFORM, POSTER_TRANSFORM, AUDIO_TRANSFORM].map((t) => signedUrl("video", "demo", PUBLIC_ID, t, SECRET)),
    )
  })
})

describe("what the browser learns", () => {
  it.each([
    ["a public entry's", () => void (readable.guest = true), "public, max-age=60, s-maxage=60"],
    ["a restricted entry's", () => (signIn(), void (readable.visitor = true)), "private, no-store"],
  ])("keeps %s asset for as long as it should, and never says where the file is", async (_label, allow, cache) => {
    allow()
    const response = await serve()
    expect(response.headers.get("cache-control")).toBe(cache)
    expect(JSON.stringify([...response.headers])).not.toMatch(/secreto|cloudinary|cld|cookie|request-id/i)
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin")
    expect(response.redirected).toBe(false)
  })

  it("answers 304 for a public picture the browser already has, after checking access and without asking Cloudinary", async () => {
    readable.guest = true
    const etag = (await serve()).headers.get("etag")!
    expect(etag).toMatch(/^"[^"]+"$/)
    vi.mocked(deps.fetch).mockClear()
    const again = await serve("w=640", { "if-none-match": `"otro", W/${etag}` })
    expect(again.status).toBe(304)
    expect((await read(again)).length).toBe(0)
    expect(again.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=60")
    expect(deps.fetch).not.toHaveBeenCalled()
    // Another size or format is another picture.
    expect((await serve("w=960", { "if-none-match": etag })).status).toBe(200)
    expect((await serve("w=640", { "if-none-match": etag, accept: "image/webp" })).status).toBe(200)
    readable.guest = false
    expect((await serve("w=640", { "if-none-match": etag })).status).toBe(404)
  })

  it("gives a restricted asset no tag to come back with", async () => {
    signIn()
    readable.visitor = true
    expect((await serve()).headers.get("etag")).toBeNull()
  })
})

describe("byte ranges", () => {
  const TOTAL = MAX_CHUNK_BYTES * 3
  beforeEach(() => {
    readable.guest = true
    asset = VIDEO
    // Cloudinary, sending what it is asked for.
    upstream = (range) => {
      const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range ?? "")!
      const start = from === "" ? TOTAL - Number(to) : Number(from)
      const end = from === "" ? TOTAL - 1 : Math.min(Number(to), TOTAL - 1)
      if (start >= TOTAL) return new Response(null, { status: 416, headers: { "content-range": `bytes */${TOTAL}` } })
      return new Response(bytes(8, start), {
        status: 206,
        headers: { "content-range": `bytes ${start}-${end}/${TOTAL}`, "content-length": String(end - start + 1) },
      })
    }
  })

  it.each([
    ["bytes=0-", `bytes=0-${MAX_CHUNK_BYTES - 1}`, `bytes 0-${MAX_CHUNK_BYTES - 1}/${TOTAL}`],
    ["bytes=0-1", "bytes=0-1", `bytes 0-1/${TOTAL}`],
    [`bytes=${MAX_CHUNK_BYTES}-`, `bytes=${MAX_CHUNK_BYTES}-${2 * MAX_CHUNK_BYTES - 1}`, `bytes ${MAX_CHUNK_BYTES}-${2 * MAX_CHUNK_BYTES - 1}/${TOTAL}`],
    ["bytes=-500", "bytes=-500", `bytes ${TOTAL - 500}-${TOTAL - 1}/${TOTAL}`],
  ])("answers %s with one bounded chunk", async (asked, sent, answered) => {
    const response = await serve("", { range: asked })
    expect(requested()[0]![1]).toBe(sent)
    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe(answered)
    expect(response.headers.get("accept-ranges")).toBe("bytes")
  })

  it("never sends a long file whole, even when no range is asked for", async () => {
    const response = await serve("")
    expect(requested()[0]![1]).toBe(`bytes=0-${MAX_CHUNK_BYTES - 1}`)
    expect([response.status, response.headers.get("content-range")]).toEqual([206, `bytes 0-${MAX_CHUNK_BYTES - 1}/${TOTAL}`])
  })

  it("sends a short file whole as a plain 200 when no range is asked for", async () => {
    upstream = () => new Response(bytes(50), { status: 206, headers: { "content-range": "bytes 0-49/50", "content-length": "50" } })
    const response = await serve("")
    expect([response.status, response.headers.get("content-range"), response.headers.get("content-length")]).toEqual([200, null, "50"])
    expect(await read(response)).toEqual(bytes(50))
  })

  it("cuts the range itself when Cloudinary sends everything", async () => {
    upstream = () => new Response(bytes(1000), { headers: { "content-length": "1000" } })
    const response = await serve("", { range: "bytes=10-19" })
    expect([response.status, response.headers.get("content-range"), response.headers.get("content-length")]).toEqual([206, "bytes 10-19/1000", "10"])
    expect(await read(response)).toEqual(bytes(10, 10))
  })

  it("starts over when the browser resumes a file that is no longer the same", async () => {
    const etag = (await serve("", { range: "bytes=0-1" })).headers.get("etag")!
    vi.mocked(deps.fetch).mockClear()
    await serve("", { range: "bytes=500-600", "if-range": etag })
    await serve("", { range: "bytes=500-600", "if-range": '"otro"' })
    expect(requested().map(([, range]) => range)).toEqual(["bytes=500-600", `bytes=0-${MAX_CHUNK_BYTES - 1}`])
  })

  it("answers 416 with the size past the end, with nothing to keep", async () => {
    const response = await serve("", { range: `bytes=${TOTAL}-` })
    expect([response.status, response.headers.get("content-range"), response.headers.get("cache-control")]).toEqual([416, `bytes */${TOTAL}`, "private, no-store"])
  })
})

describe("failures: no bytes, nothing kept, nothing said in the log but what kind", () => {
  beforeEach(() => void (readable.guest = true))

  it.each<[string, () => void, number]>([
    ["the database is down", () => void vi.mocked(deps.find.asReader).mockRejectedValue(new Error("postgresql://app_user:hunter2@db")), 503],
    ["Cloudinary is not configured", () => void (deps.cloudinary = null), 503],
    ["Cloudinary cannot be reached", () => void (deps.fetch = vi.fn().mockRejectedValue(new Error("https://res.cloudinary.com/x"))), 502],
    ["Cloudinary refuses", () => void (upstream = () => new Response("no", { status: 401 })), 502],
    ["the file is gone from Cloudinary", () => void (upstream = () => new Response("no", { status: 404 })), 404],
  ])("when %s", async (_label, arrange, status) => {
    arrange()
    const response = await serve()
    expect(response.status).toBe(status)
    expect((await read(response)).length).toBe(0)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(vi.mocked(deps.log).mock.calls.flat().join(" ")).not.toMatch(/hunter2|cloudinary\.com|secreto/)
  })

  it.each([
    [423, {}],
    [400, { "x-cld-error": "Video is too large to process synchronously" }],
  ])("says a video still being made (%i) is not ready yet, and when to ask again", async (status, headers) => {
    asset = VIDEO
    upstream = () => new Response(null, { status, headers: headers as Record<string, string> })
    const response = await serve("")
    expect([response.status, response.headers.get("retry-after"), response.headers.get("x-asset-state")]).toEqual([503, "10", "processing"])
  })
})
