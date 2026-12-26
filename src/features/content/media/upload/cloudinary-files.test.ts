// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { CloudinaryFiles } from "./cloudinary-files"

const CONFIG = { cloudName: "nube", apiKey: "123", apiSecret: "shhh" }
const PID = "my-life/content/a b"
const VIDEO = {
  public_id: PID, resource_type: "video", type: "authenticated", format: "mp4", bytes: 9, width: 1920, height: 1080,
  video_metadata: { duration: 24.5, is_audio: false, video: { codec: "h264" }, audio: { codec: "aac" } },
}
const answering = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe("the files on Cloudinary", () => {
  it("reads a video with its size and its length", async () => {
    const fetchFn = answering(200, VIDEO)
    expect(await new CloudinaryFiles(CONFIG, fetchFn).describe("video", PID)).toEqual({
      publicId: PID, resourceType: "video", type: "authenticated", format: "mp4", bytes: 9, width: 1920, height: 1080, durationSeconds: 24.5, isAudio: false,
    })
    const [url, init] = vi.mocked(fetchFn).mock.calls[0]
    expect(url).toBe("https://api.cloudinary.com/v1_1/nube/resources/video/authenticated/my-life/content/a%20b?media_metadata=true")
    expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${Buffer.from("123:shhh").toString("base64")}`)
  })

  it("reads an audio and an image", async () => {
    const audio = { ...VIDEO, format: "mka", width: undefined, height: undefined, video_metadata: { duration: 3, is_audio: true } }
    expect(await new CloudinaryFiles(CONFIG, answering(200, audio)).describe("audio", PID)).toMatchObject({ format: "mka", durationSeconds: 3, isAudio: true, width: null })
    const image = { ...VIDEO, resource_type: "image", format: "jpg", video_metadata: undefined }
    expect(await new CloudinaryFiles(CONFIG, answering(200, image)).describe("image", PID)).toMatchObject({ width: 1920, height: 1080, durationSeconds: null })
  })

  it("tells a file that is not there from a Cloudinary that cannot answer", async () => {
    for (const kind of ["image", "video", "audio"] as const) {
      expect(await new CloudinaryFiles(CONFIG, answering(404)).describe(kind, PID)).toBeNull()
      await expect(new CloudinaryFiles(CONFIG, answering(500)).describe(kind, PID)).rejects.toThrow("500")
    }
    await expect(new CloudinaryFiles(CONFIG, answering(200, { public_id: PID })).describe("video", PID)).rejects.toThrow("shape")
  })

  it("never lets an id walk out of its path", async () => {
    const fetchFn = answering(200, VIDEO)
    await expect(new CloudinaryFiles(CONFIG, fetchFn).describe("video", "my-life/../x")).rejects.toThrow()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it.each([["image", "image"], ["video", "video"], ["audio", "video"]] as const)("deletes a refused %s", async (kind, resource) => {
    const fetchFn = answering(200)
    await new CloudinaryFiles(CONFIG, fetchFn).destroy(kind, PID)
    const [url, init] = vi.mocked(fetchFn).mock.calls[0]
    expect(url).toBe(`https://api.cloudinary.com/v1_1/nube/resources/${resource}/authenticated`)
    expect(init?.method).toBe("DELETE")
  })
})
