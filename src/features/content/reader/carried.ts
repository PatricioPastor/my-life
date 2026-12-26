import type { AssetKind, ContentDocument, InlineRun } from "../document"
import type { ContentFacet, EntryLink } from "../entry"
import type { DeliveredAsset } from "../media/delivered"

/** What a marked phrase carries, found and ready to show. */
export type Carried = { type: AssetKind; asset: DeliveredAsset; caption: string } | { type: "entry"; link: EntryLink }

/** A phrase, or the text between two. */
export interface Segment {
  annotation?: string
  runs: InlineRun[]
}

/** The runs of a block, those of one phrase together: a phrase with a word in italics is still one phrase. */
export function segmentsOf(runs: readonly InlineRun[]): Segment[] {
  const segments: Segment[] = []
  for (const run of runs) {
    const last = segments.at(-1)
    if (last && last.annotation === run.annotation) last.runs.push(run)
    else segments.push(run.annotation === undefined ? { runs: [run] } : { annotation: run.annotation, runs: [run] })
  }
  return segments
}

/** What each phrase carries, by the id of its annotation. One whose file or entry is not there is left out. */
export function carriedBy(
  document: ContentDocument,
  assets: readonly DeliveredAsset[],
  links: Readonly<Record<string, EntryLink>>,
): Map<string, Carried> {
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  const found = new Map<string, Carried>()
  for (const [id, annotation] of Object.entries(document.annotations)) {
    if (annotation.type === "entry") {
      if (Object.hasOwn(links, annotation.entryId)) found.set(id, { type: "entry", link: links[annotation.entryId]! })
      continue
    }
    const asset = byId.get(annotation.assetId)
    if (asset?.kind === annotation.type) found.set(id, { type: annotation.type, asset, caption: annotation.caption ?? asset.caption })
  }
  return found
}

export const FACET_NAMES: Record<ContentFacet, string> = {
  stories: "Historias",
  writings: "Escritos",
  projects: "Proyectos",
  now: "Ahora",
}
export const KIND_NAMES: Record<AssetKind, string> = { audio: "audio", image: "imagen", video: "video" }
/** The mark after a phrase, in the site's own alphabet: with the underline, what tells it apart without its color. */
export const GLYPHS: Record<Carried["type"], string> = { audio: "))", image: "[]", video: ">", entry: "*" }

/** What a phrase carries, in words. */
export function announce(carried: Carried): string {
  if (carried.type === "entry") return `lleva a ${FACET_NAMES[carried.link.facet]}: ${carried.link.title}`
  const about = carried.caption || carried.asset.alt
  return about ? `${KIND_NAMES[carried.type]}: ${about}` : KIND_NAMES[carried.type]
}

/** Seconds as a clock: `1:12`, `1:02:05`. */
export function timeLabel(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const two = (n: number) => String(n).padStart(2, "0")
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}
