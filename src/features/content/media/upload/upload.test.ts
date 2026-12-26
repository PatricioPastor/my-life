// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { signCloudinaryParams } from "@/features/memories/cloudinary-signature"
import type { ContentAsset } from "../../entry"
import { EAGER_TRANSFORMS } from "../delivery/transforms"
import { completeUploadWith, type CompleteUploadDeps, type StoredUpload } from "./complete-upload"
import { checkFile, UPLOAD_LIMITS } from "./limits"
import { COMPLETION_SECONDS, prepareUploadWith } from "./prepare-upload"
import { signContentTicket, verifyContentTicket } from "./ticket"
import type { UploadRequest } from "./upload-view"

const SECRET = Buffer.alloc(32, 7).toString("base64url")
const CLOUDINARY = { cloudName: "nube", apiKey: "123", apiSecret: "shhh" }
const NOW_MS = 1_800_000_000_000
const NOW = NOW_MS / 1000
const OWNER = "patricio"
const PID = "my-life/content/00000000-0000-4000-8000-0000000000aa"

const prepare = (input: unknown, over: object = {}) =>
  prepareUploadWith(
    { handle: OWNER, cloudinary: CLOUDINARY, ticketSecret: SECRET, now: () => NOW_MS, newId: () => "00000000-0000-4000-8000-0000000000aa", ...over },
    input as UploadRequest,
  )

describe("preparing an upload", () => {
  it.each([
    [{ kind: "image", format: "heic", bytes: 5000 }, "image", "heic,heif"],
    [{ kind: "video", format: "mov", bytes: 5000 }, "video", "mov"],
    [{ kind: "audio", format: "m4a", bytes: 5000 }, "video", "m4a,mp4"],
  ] as const)("signs what the browser sends, for this kind and format only: %j", (input, resource, formats) => {
    const result = prepare(input)
    if (!result.ok) throw new Error(result.error)
    const { fields, ticket, ...rest } = result.upload
    expect(rest).toEqual({ cloudName: "nube", resource })
    const { signature, api_key, ...signed } = fields
    const eager = EAGER_TRANSFORMS[input.kind].join("|")
    expect(signed).toEqual({
      allowed_formats: formats,
      ...(eager ? { eager, eager_async: "true" } : {}),
      overwrite: "false",
      public_id: PID,
      timestamp: String(NOW),
      type: "authenticated",
    })
    expect(api_key).toBe("123")
    expect(signature).toBe(signCloudinaryParams(signed, "shhh"))
    expect(verifyContentTicket(ticket, SECRET)).toEqual({ h: OWNER, k: input.kind, f: input.format, b: 5000, pid: PID, exp: NOW + COMPLETION_SECONDS })
    expect(JSON.stringify(result)).not.toContain("shhh")
    // Cloudinary honours the signature for an hour: a file that took all of it can still be recorded.
    expect(COMPLETION_SECONDS).toBeGreaterThan(2 * 3600)
  })

  it.each([
    [{ kind: "image", format: "gif", bytes: 1 }, "type"],
    [{ kind: "audio", format: "jpg", bytes: 1 }, "type"],
    [{ kind: "constructor", format: "name", bytes: 1 }, "type"],
    [{ kind: "image", format: "toString", bytes: 1 }, "type"],
    [{ kind: "image", format: "jpg", bytes: UPLOAD_LIMITS.image.bytes + 1 }, "too_large"],
    [{ kind: "image", format: "jpg", bytes: 0 }, "type"],
    [{ kind: "image", format: "jpg", bytes: "9" }, "type"],
    [null, "type"],
  ])("refuses %j", (input, error) => expect(prepare(input)).toEqual({ ok: false, error }))

  it("is unavailable without Cloudinary or the secret", () => {
    const input = { kind: "image", format: "jpg", bytes: 1 }
    expect(prepare(input, { cloudinary: null })).toEqual({ ok: false, error: "unavailable" })
    expect(prepare(input, { ticketSecret: null })).toEqual({ ok: false, error: "unavailable" })
  })
})

describe("the ticket", () => {
  const ticket = { h: OWNER, k: "audio", f: "webm", b: 5000, pid: PID, exp: NOW + 10 } as const

  it("is worth nothing changed, with another secret or signed for something else", async () => {
    const token = signContentTicket(ticket, SECRET)
    expect(verifyContentTicket(token, SECRET)).toEqual(ticket)
    expect(verifyContentTicket(token, Buffer.alloc(32, 8).toString("base64url"))).toBeNull()
    const [, signature] = token.split(".")
    for (const change of [{ h: "eva" }, { k: "image" }, { f: "mp3" }, { b: 9e9 }, { pid: `${PID}b` }]) {
      expect(verifyContentTicket(`${Buffer.from(JSON.stringify({ ...ticket, ...change })).toString("base64url")}.${signature}`, SECRET)).toBeNull()
    }
    // A memory's ticket is signed with the same secret, and the other way round.
    const { signUploadTicket, verifyUploadTicket } = await import("@/features/memories/upload-ticket")
    expect(verifyContentTicket(signUploadTicket({ h: OWNER, pid: "my-life/memories/a", exp: NOW + 10 }, SECRET), SECRET)).toBeNull()
    expect(verifyUploadTicket(token, SECRET, NOW)).toBeNull()
    for (const nonsense of ["", "a", "a.b", "a.b.c", undefined]) expect(verifyContentTicket(nonsense as string, SECRET)).toBeNull()
  })

  it("covers only a file in the content folder", () => {
    expect(verifyContentTicket(signContentTicket({ ...ticket, pid: "my-life/memories/a" }, SECRET), SECRET)).toBeNull()
  })
})

describe("completing an upload", () => {
  const image = { publicId: PID, resourceType: "image", type: "authenticated", format: "jpg", bytes: 5000, width: 40, height: 30, durationSeconds: null, isAudio: false }
  const video = { ...image, resourceType: "video", format: "mp4", durationSeconds: 24.1 }
  const audio = { ...video, format: "mka", width: null, height: null, isAudio: true }
  let stored: StoredUpload | null
  let deps: CompleteUploadDeps
  const created = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    stored = image
    deps = {
      handle: OWNER,
      ticketSecret: SECRET,
      now: () => NOW_MS,
      describe: vi.fn(async () => stored),
      destroy: vi.fn(async () => {}),
      findByPublicId: vi.fn(async () => null),
      log: vi.fn(),
      create: created.mockImplementation(async (asset) => ({ id: "id", ...asset }) as ContentAsset),
    }
  })
  const ticketFor = (kind: "image" | "video" | "audio", format: string, bytes = 5000, h = OWNER) =>
    signContentTicket({ h, k: kind, f: format, b: bytes, pid: PID, exp: NOW + 10 }, SECRET)
  const complete = (ticket: string, alt: unknown = "Una ventana") => completeUploadWith(deps, { ticket, alt } as never)

  it("records what Cloudinary says the file is, not what the browser says", async () => {
    expect(await complete(ticketFor("image", "jpg"))).toMatchObject({ ok: true, asset: { id: "id", kind: "image", alt: "Una ventana" } })
    expect(created).toHaveBeenLastCalledWith({ kind: "image", publicId: PID, format: "jpg", bytes: 5000, width: 40, height: 30, durationMs: null, alt: "Una ventana", caption: "" })
    stored = video
    await complete(ticketFor("video", "mp4"), "")
    expect(created).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "video", width: 40, height: 30, durationMs: 24_100 }))
    // A Chrome recording: Cloudinary calls a webm that only holds sound "mka".
    stored = audio
    await complete(ticketFor("audio", "webm"), "")
    expect(created).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "audio", format: "mka", width: null, height: null, durationMs: 24_100 }))
    expect(deps.destroy).not.toHaveBeenCalled()
  })

  it("never tells the browser where the file is", async () => {
    expect(JSON.stringify(await complete(ticketFor("image", "jpg")))).not.toContain(PID)
  })

  it.each<[string, "image" | "video" | "audio", string, () => StoredUpload | null, string]>([
    ["nothing was uploaded", "image", "jpg", () => null, "missing"],
    ["another file", "image", "jpg", () => ({ ...image, publicId: "my-life/content/otro" }), "missing"],
    ["another format than the ticket's", "image", "jpg", () => ({ ...image, format: "png" }), "type"],
    ["a file anyone can fetch", "image", "jpg", () => ({ ...image, type: "upload" }), "type"],
    ["more than the ticket allows", "image", "jpg", () => ({ ...image, bytes: 5001 }), "too_large"],
    ["an image without a size", "image", "jpg", () => ({ ...image, width: 0 }), "type"],
    ["a video that is only sound", "video", "mp4", () => ({ ...audio, format: "mp4", width: 0, height: 0 }), "type"],
    ["an audio with a picture", "audio", "m4a", () => ({ ...video, isAudio: false }), "type"],
    ["an audio of unknown length", "audio", "webm", () => ({ ...audio, durationSeconds: null }), "type"],
    ["a video too long", "video", "mp4", () => ({ ...video, durationSeconds: UPLOAD_LIMITS.video.ms / 1000 + 6 }), "too_long"],
  ])("refuses %s, and deletes it", async (_label, kind, format, info, error) => {
    stored = info()
    expect(await complete(ticketFor(kind, format))).toEqual({ ok: false, error })
    expect(created).not.toHaveBeenCalled()
    expect(deps.destroy).toHaveBeenCalledTimes(error === "missing" ? 0 : 1)
  })

  it("asks for the description of an image, before looking at the file", async () => {
    for (const alt of ["", "   ", null, "a".repeat(301), "a\u0000"]) {
      expect(await complete(ticketFor("image", "jpg"), alt)).toEqual({ ok: false, error: "alt" })
    }
    expect(deps.describe).not.toHaveBeenCalled()
  })

  it("refuses someone else's ticket", async () => {
    expect(await complete(ticketFor("image", "jpg", 5000, "eva"))).toEqual({ ok: false, error: "ticket" })
    expect(await complete("x")).toEqual({ ok: false, error: "ticket" })
    expect(deps.describe).not.toHaveBeenCalled()
  })

  it("gives the same asset when it is asked twice: the first answer may have been lost", async () => {
    const asset = { id: "ya", kind: "image", publicId: PID } as ContentAsset
    vi.mocked(deps.findByPublicId).mockResolvedValue(asset)
    expect(await complete(ticketFor("image", "jpg"))).toMatchObject({ ok: true, asset: { id: "ya" } })
    expect(created).not.toHaveBeenCalled()

    // Both at once: the unique address of the file decides.
    vi.mocked(deps.findByPublicId).mockResolvedValueOnce(null)
    created.mockRejectedValue(Object.assign(new Error(), { code: "P2002" }))
    expect(await complete(ticketFor("image", "jpg"))).toMatchObject({ ok: true, asset: { id: "ya" } })
  })

  it("gives the recorded asset even past the ticket's time, and takes no new file by then", async () => {
    const late = signContentTicket({ h: OWNER, k: "image", f: "jpg", b: 5000, pid: PID, exp: NOW }, SECRET)
    expect(await complete(late)).toEqual({ ok: false, error: "ticket" })
    expect(deps.describe).not.toHaveBeenCalled()
    vi.mocked(deps.findByPublicId).mockResolvedValue({ id: "ya", kind: "image", publicId: PID } as ContentAsset)
    expect(await complete(late)).toMatchObject({ ok: true, asset: { id: "ya" } })
    // Of its owner's, still.
    expect(await complete(signContentTicket({ h: "eva", k: "image", f: "jpg", b: 5000, pid: PID, exp: NOW }, SECRET))).toEqual({ ok: false, error: "ticket" })
  })

  it("logs a refused file it could not delete, without saying which, and refuses it all the same", async () => {
    stored = { ...image, format: "png" }
    vi.mocked(deps.destroy).mockRejectedValue(new TypeError(`fetch https://api.cloudinary.com/${PID}`))
    expect(await complete(ticketFor("image", "jpg"))).toEqual({ ok: false, error: "type" })
    expect(vi.mocked(deps.log).mock.calls).toEqual([["a refused image could not be deleted from Cloudinary (TypeError)"]])
  })

  it("keeps the file when Cloudinary cannot answer, so it can be tried again", async () => {
    vi.mocked(deps.describe).mockRejectedValue(new Error("503"))
    await expect(complete(ticketFor("image", "jpg"))).rejects.toThrow()
    expect(deps.destroy).not.toHaveBeenCalled()
  })
})

describe("a picked file", () => {
  const file = (name: string, type: string, size = 10) => ({ name, type, size })
  it.each([
    ["image", file("a.JPG", "image/jpeg"), { ok: true, format: "jpg" }],
    ["image", file("a.heic", ""), { ok: true, format: "heic" }],
    ["video", file("a.mov", "video/quicktime"), { ok: true, format: "mov" }],
    ["video", file("a.mp4", "video/mp4"), { ok: true, format: "mp4" }],
    ["audio", file("recuerdo.webm", "audio/webm;codecs=opus"), { ok: true, format: "webm" }],
    ["audio", file("a.m4a", "audio/x-m4a"), { ok: true, format: "m4a" }],
    ["audio", file("a.opus", "application/octet-stream"), { ok: true, format: "ogg" }],
    // Systems call an .mp4 a video whatever it holds: the server looks inside.
    ["audio", file("voz.mp4", "video/mp4"), { ok: true, format: "m4a" }],
    ["image", file("a.gif", "image/gif"), { ok: false, error: "type" }],
    ["image", file("a.jpg", "text/html"), { ok: false, error: "type" }],
    ["image", file("vacío.jpg", "image/jpeg", 0), { ok: false, error: "type" }],
    ["image", file("a.jpg", "image/jpeg", 10_485_761), { ok: false, error: "too_large" }],
    ["video", file("a.mp4", "video/mp4", 100_000_001), { ok: false, error: "too_large" }],
  ] as const)("%s %j", (kind, picked, expected) => expect(checkFile(kind, picked)).toEqual(expected))
})
