import { describe, expect, it, vi } from "vitest"
import type { ReaderAsset } from "@/features/content"
import { createUploads, type UploadDeps, type UploadView } from "./uploads"

const GRANT = { ok: true, upload: { cloudName: "nube", resource: "video", fields: { a: "1" }, ticket: "t" } } as const
const ASSET = { id: "asset", kind: "audio" } as ReaderAsset
const file = (name = "voz.mp3", type = "audio/mpeg", size = 100) => ({ name, type, size }) as File

function setup(over: Partial<UploadDeps> = {}) {
  const changes: UploadView[][] = []
  const deps: UploadDeps = {
    prepare: vi.fn(async () => GRANT),
    send: vi.fn(async () => ({ ok: true }) as const),
    complete: vi.fn(async () => ({ ok: true, asset: ASSET }) as const),
    onChange: (uploads) => changes.push(uploads),
    onDone: vi.fn(),
    ...over,
  }
  const uploads = createUploads(deps)
  return { uploads, deps, changes, now: () => changes.at(-1) ?? [] }
}
const settle = () => new Promise((resolve) => setTimeout(resolve))

describe("an upload", () => {
  it("asks for permission, sends the file, has it checked and hands the asset over", async () => {
    const t = setup({
      send: vi.fn(async ({ onProgress }) => {
        onProgress(40)
        return { ok: true } as const
      }),
    })
    const id = t.uploads.add({ kind: "audio", file: file(), alt: "", caption: "1998" })
    await settle()
    expect(t.deps.prepare).toHaveBeenCalledWith({ kind: "audio", format: "mp3", bytes: 100 })
    expect(t.deps.send).toHaveBeenCalledWith(expect.objectContaining({ name: "voz.mp3", cloudName: "nube", resource: "video", fields: { a: "1" } }))
    expect(t.deps.complete).toHaveBeenCalledWith({ ticket: "t", alt: "" })
    expect(t.changes.map(([upload]) => upload && [upload.phase, upload.percent])).toEqual([
      ["preparing", 0],
      ["sending", 0],
      ["sending", 40],
      ["checking", 100],
      undefined,
    ])
    expect(t.deps.onDone).toHaveBeenCalledExactlyOnceWith(id, ASSET, "1998")
  })

  it.each<[string, Partial<UploadDeps>, string]>([
    ["the server cannot answer", { prepare: vi.fn(async () => ({ ok: false, error: "unavailable" }) as const) }, "No pudimos subir el archivo. Tu texto está bien: vuelve a intentarlo."],
    ["the request is lost", { prepare: vi.fn(async () => Promise.reject(new Error())) }, "No pudimos subir el archivo. Tu texto está bien: vuelve a intentarlo."],
    ["the session is over", { prepare: vi.fn(async () => ({ ok: false, error: "not_owner" }) as const) }, "Tu sesión terminó. Entra de nuevo en otra pestaña y vuelve a intentarlo."],
    ["the connection drops", { send: vi.fn(async () => ({ ok: false, reason: "failed" }) as const) }, "No pudimos subir el archivo. Tu texto está bien: vuelve a intentarlo."],
    ["the file is not what it said", { complete: vi.fn(async () => ({ ok: false, error: "type" }) as const) }, "Ese archivo no es lo que parece. Prueba con otro."],
    ["it is too long", { complete: vi.fn(async () => ({ ok: false, error: "too_long" }) as const) }, "Un audio dura hasta 60 minutos."],
  ])("stays, failed and with a reason, when %s, and hands over nothing", async (_label, over, error) => {
    const t = setup(over)
    t.uploads.add({ kind: "audio", file: file(), alt: "", caption: "" })
    await settle()
    expect(t.now()).toMatchObject([{ phase: "failed", error }])
    expect(t.deps.onDone).not.toHaveBeenCalled()
  })

  it("tries again from the start, or only the check when the file is already up", async () => {
    const t = setup({ send: vi.fn().mockResolvedValueOnce({ ok: false, reason: "failed" }).mockResolvedValue({ ok: true }) })
    vi.mocked(t.deps.complete).mockResolvedValueOnce({ ok: false, error: "unavailable" })
    const id = t.uploads.add({ kind: "audio", file: file(), alt: "", caption: "" })
    await settle()
    t.uploads.retry(id)
    await settle()
    expect(t.now()).toMatchObject([{ phase: "failed" }])
    expect(t.deps.send).toHaveBeenCalledTimes(2)
    t.uploads.retry(id)
    await settle()
    expect(t.deps.send).toHaveBeenCalledTimes(2)
    expect(t.deps.prepare).toHaveBeenCalledTimes(2)
    expect(t.deps.onDone).toHaveBeenCalledOnce()
    expect(t.now()).toEqual([])
  })

  it("starts over when its hour of permission has passed", async () => {
    const t = setup()
    vi.mocked(t.deps.complete).mockResolvedValueOnce({ ok: false, error: "ticket" })
    const id = t.uploads.add({ kind: "audio", file: file(), alt: "", caption: "" })
    await settle()
    t.uploads.retry(id)
    await settle()
    expect(t.deps.prepare).toHaveBeenCalledTimes(2)
    expect(t.deps.onDone).toHaveBeenCalledOnce()
  })

  it("is cancelled at any moment: the request is cut and nothing arrives later", async () => {
    let signal: AbortSignal | undefined
    let answer: (value: { ok: true }) => void = () => {}
    const t = setup({
      send: vi.fn((options) => {
        signal = options.signal
        return new Promise<{ ok: true }>((resolve) => void (answer = resolve))
      }),
    })
    const id = t.uploads.add({ kind: "audio", file: file(), alt: "", caption: "" })
    await settle()
    t.uploads.cancel(id)
    expect(signal?.aborted).toBe(true)
    expect(t.now()).toEqual([])
    answer({ ok: true })
    await settle()
    expect(t.deps.complete).not.toHaveBeenCalled()
    expect(t.deps.onDone).not.toHaveBeenCalled()
  })
})
