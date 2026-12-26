import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ReaderAsset } from "@/features/content"
import { AssetLibrary } from "./asset-library"
import { probeAsset, watchAsset, type Readiness } from "./readiness"

const asset = (id: string, over: Partial<ReaderAsset> = {}): ReaderAsset => ({ id, kind: "audio", width: null, height: null, durationMs: 9, alt: "", caption: "", ...over })
const settle = () => new Promise((resolve) => setTimeout(resolve))

describe("the files the editor knows", () => {
  it("asks once, and all together, for the ones it does not", async () => {
    const load = vi.fn(async (ids: string[]) => ({ ok: true, assets: ids.filter((id) => id !== "gone").map((id) => asset(id)) }) as const)
    const library = new AssetLibrary([asset("a")], { load, describe: vi.fn() })
    library.ensure("a")
    library.ensure("b")
    library.ensure("b")
    library.ensure("gone")
    await settle()
    expect(load).toHaveBeenCalledExactlyOnceWith(["b", "gone"])
    expect(library.getSnapshot().get("b")).toMatchObject({ asset: { src: "/api/content/assets/b" }, fresh: false })
    expect(library.getSnapshot().get("gone")).toBe("missing")
  })

  it("asks again after a failure", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ ok: true, assets: [asset("b")] })
    const library = new AssetLibrary([], { load, describe: vi.fn() })
    library.ensure("b")
    await settle()
    expect(library.getSnapshot().has("b")).toBe(false)
    library.ensure("b")
    await settle()
    expect(library.getSnapshot().has("b")).toBe(true)
  })

  it("changes a description only when the server took it", async () => {
    const describeAsset = vi.fn().mockResolvedValueOnce({ ok: true }).mockRejectedValue(new Error())
    const library = new AssetLibrary([asset("a", { kind: "image", width: 9, height: 9, alt: "Antes" })], { load: vi.fn(), describe: describeAsset })
    const alt = () => (library.getSnapshot().get("a") as { asset: ReaderAsset }).asset.alt
    await expect(library.describe("a", "Después")).resolves.toBe(true)
    expect(alt()).toBe("Después")
    await expect(library.describe("a", "Otra")).resolves.toBe(false)
    expect(alt()).toBe("Después")
  })
})

describe("a file that is still being made", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const answer = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers })

  it("is told apart from one that is ready and one that is not there", async () => {
    const probe = (response: Response) => probeAsset("/a", (async () => response) as typeof fetch)
    expect(await probe(answer(206))).toBe("ready")
    expect(await probe(answer(503, { "X-Asset-State": "processing" }))).toBe("processing")
    expect(await probe(answer(503))).toBe("unavailable")
    expect(await probe(answer(404))).toBe("unavailable")
    expect(await probeAsset("/a", (async () => Promise.reject(new Error())) as typeof fetch)).toBe("unavailable")
  })

  it("is asked for again, quietly, until it is ready", async () => {
    const fetchFn = vi.fn(async () => answer(503, { "X-Asset-State": "processing" })) as unknown as typeof fetch
    const seen: Readiness[] = []
    const stop = watchAsset("/a", (state) => seen.push(state), fetchFn)
    await vi.advanceTimersByTimeAsync(5000 + 10_000)
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect(new Set(seen)).toEqual(new Set(["processing"]))
    vi.mocked(fetchFn).mockResolvedValue(answer(206))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(seen.at(-1)).toBe("ready")
    await vi.advanceTimersByTimeAsync(600_000)
    expect(fetchFn).toHaveBeenCalledTimes(4)
    stop()
  })

  it("stops asking when nobody is looking", async () => {
    const fetchFn = vi.fn(async () => answer(503, { "X-Asset-State": "processing" })) as unknown as typeof fetch
    watchAsset("/a", () => {}, fetchFn)()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(fetchFn).toHaveBeenCalledOnce()
  })
})
