import { describe, expect, it } from "vitest"
import type { ContentAsset } from "../../entry"
import { deliverAssets } from "./deliver-assets"

const ID = "11111111-1111-4111-8111-111111111111"
const asset = (over: Partial<ContentAsset>): ContentAsset => ({
  id: ID,
  kind: "image",
  publicId: "my-life/content/secreto",
  format: "png",
  bytes: 123,
  width: 3000,
  height: 2000,
  durationMs: null,
  alt: "El patio",
  caption: "1998",
  ...over,
})
const deliver = (over: Partial<ContentAsset>) => deliverAssets({ assets: [asset(over)] })[0]!

describe("deliverAssets", () => {
  it("gives an image every allowed width, ascending, on our own origin", () => {
    expect(deliver({})).toEqual({
      id: ID,
      kind: "image",
      width: 3000,
      height: 2000,
      durationMs: null,
      alt: "El patio",
      caption: "1998",
      src: `/api/content/assets/${ID}?w=1280`,
      sources: [320, 640, 960, 1280, 1920].map((width) => ({ src: `/api/content/assets/${ID}?w=${width}`, width })),
    })
  })

  it("never claims a width the picture does not have: the last size is its own", () => {
    const small = deliver({ width: 700, height: 500 })
    expect(small.sources?.map((s) => s.width)).toEqual([320, 640, 700])
    expect(small.sources?.at(-1)?.src).toBe(`/api/content/assets/${ID}?w=960`)
    expect(small.src).toBe(`/api/content/assets/${ID}?w=960`)
    expect(deliver({ width: 100, height: 100 }).sources).toEqual([{ src: `/api/content/assets/${ID}?w=320`, width: 100 }])
    expect(deliver({ width: 640, height: 100 }).sources?.map((s) => s.width)).toEqual([320, 640])
  })

  it("gives a video its file and a poster, and an audio its file", () => {
    const video = deliver({ kind: "video", durationMs: 24_000 })
    expect([video.src, video.poster, video.sources]).toEqual([`/api/content/assets/${ID}`, `/api/content/assets/${ID}?poster=1`, undefined])
    const audio = deliver({ kind: "audio", width: null, height: null, durationMs: 72_000 })
    expect([audio.src, audio.poster, audio.sources]).toEqual([`/api/content/assets/${ID}`, undefined, undefined])
  })

  it("never lets out where the file is, even when handed the server's own shape", () => {
    const sent = JSON.stringify([deliver({}), deliver({ kind: "video" }), deliver({ kind: "audio" })])
    expect(sent).not.toMatch(/secreto|cloudinary|publicId|bytes|format/)
  })
})
