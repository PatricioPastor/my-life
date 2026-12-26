import { describe, expect, it } from "vitest"
import type { ContentDocument } from "../document"
import type { DeliveredAsset } from "../media/delivered"
import { announce, carriedBy, segmentsOf, timeLabel } from "./carried"

const asset = (over: Partial<DeliveredAsset>): DeliveredAsset => ({
  id: "i1", kind: "image", width: 4, height: 3, durationMs: null, alt: "Una ventana", caption: "El patio, 1998", src: "/a", ...over,
})
const LINK = { id: "e1", facet: "stories" as const, slug: "uno", title: "Por qué creé esto" }
const doc = (annotations: ContentDocument["annotations"]): ContentDocument => ({ version: 1, blocks: [], annotations })

describe("segmentsOf", () => {
  it("joins the runs of one phrase, whatever their marks, and leaves the rest alone", () => {
    const runs = [{ text: "a" }, { text: "b", annotation: "x" }, { text: "c", em: true as const, annotation: "x" }, { text: "d", annotation: "y" }, { text: "e" }]
    expect(segmentsOf(runs)).toEqual([
      { runs: [runs[0]] },
      { annotation: "x", runs: [runs[1], runs[2]] },
      { annotation: "y", runs: [runs[3]] },
      { runs: [runs[4]] },
    ])
  })
})

describe("carriedBy", () => {
  it("finds what each phrase carries, its own caption before the file's", () => {
    const found = carriedBy(
      doc({ a: { type: "image", assetId: "i1" }, b: { type: "image", assetId: "i1", caption: "Otra" }, c: { type: "entry", entryId: "e1" } }),
      [asset({})],
      { e1: LINK },
    )
    expect([...found]).toEqual([
      ["a", { type: "image", asset: asset({}), caption: "El patio, 1998" }],
      ["b", { type: "image", asset: asset({}), caption: "Otra" }],
      ["c", { type: "entry", link: LINK }],
    ])
  })

  it("leaves out what is not there or is something else, so its phrase reads as plain text", () => {
    const found = carriedBy(
      doc({ a: { type: "image", assetId: "nope" }, b: { type: "audio", assetId: "i1" }, c: { type: "entry", entryId: "nope" }, d: { type: "entry", entryId: "constructor" } }),
      [asset({})],
      { e1: LINK },
    )
    expect(found.size).toBe(0)
  })
})

describe("announce", () => {
  it("says what a phrase carries, for who cannot see its mark", () => {
    expect(announce({ type: "audio", asset: asset({ kind: "audio" }), caption: "Mi abuela, 2009" })).toBe("audio: Mi abuela, 2009")
    expect(announce({ type: "image", asset: asset({}), caption: "" })).toBe("imagen: Una ventana")
    expect(announce({ type: "video", asset: asset({ kind: "video", alt: "" }), caption: "" })).toBe("video")
    expect(announce({ type: "entry", link: LINK })).toBe("lleva a Historias: Por qué creé esto")
  })
})

describe("timeLabel", () => {
  it.each([[0, "0:00"], [9.9, "0:09"], [72, "1:12"], [3725, "1:02:05"], [Number.NaN, "0:00"], [Infinity, "0:00"]])("reads %s s as %s", (seconds, label) => {
    expect(timeLabel(seconds)).toBe(label)
  })
})
