import type { AssetKind, ContentDocument } from "./document"
import type { EntryDraft, ProjectFields } from "./entry-draft"

/**
 * What an entry is, for its owner and for its readers. Client-safe. Dates are ISO strings, so every shape here survives
 * a Server Action and the data cache as it is.
 */

/** The four stars. (The star of the writings is called `writing` in the galaxy's own FacetId.) */
export const CONTENT_FACETS = ["stories", "writings", "projects", "now"] as const
export type ContentFacet = (typeof CONTENT_FACETS)[number]
export const CONTENT_VISIBILITIES = ["public", "approved"] as const
/** Who may read a published entry: anyone, or approved accounts only. */
export type ContentVisibility = (typeof CONTENT_VISIBILITIES)[number]
export type ContentStatus = "draft" | "published" | "archived"

export const isContentFacet = (value: unknown): value is ContentFacet => (CONTENT_FACETS as readonly unknown[]).includes(value)
export const isContentVisibility = (value: unknown): value is ContentVisibility =>
  (CONTENT_VISIBILITIES as readonly unknown[]).includes(value)

/** A file on Cloudinary, always of the `authenticated` delivery type. `publicId` stays on the server and with the owner. */
export interface ContentAsset {
  id: string
  kind: AssetKind
  publicId: string
  format: string
  bytes: number
  /** An image and a video have a size; an audio and a video, a duration. */
  width: number | null
  height: number | null
  durationMs: number | null
  alt: string
  caption: string
}
export type NewContentAsset = Omit<ContentAsset, "id">

// --- The owner's side

export interface OwnerEntrySummary {
  id: string
  facet: ContentFacet
  /** The live address; a placeholder until the first publish. */
  slug: string
  status: ContentStatus
  visibility: ContentVisibility
  /** Title, date label and summary of the draft, which is what the owner is working on. */
  title: string
  dateLabel: string
  summary: string
  revision: number
  hasUnpublishedChanges: boolean
  publishedAt: string | null
  /** The last time the draft was saved. */
  updatedAt: string
}

export interface EntryForEditing extends Omit<OwnerEntrySummary, "title" | "dateLabel" | "summary"> {
  draft: EntryDraft
  /** The assets the draft uses. */
  assets: ContentAsset[]
}

// --- The reader's side. No order, status, revision or count: each could tell that there is something hidden.

export interface PublishedSummary {
  id: string
  facet: ContentFacet
  slug: string
  visibility: ContentVisibility
  title: string
  dateLabel: string
  summary: string
  project: ProjectFields | null
  /** Reading time, one minute at least. */
  minutes: number
  publishedAt: string
}

export interface EntryLink {
  id: string
  facet: ContentFacet
  slug: string
  title: string
}

export interface PublishedEntry extends PublishedSummary {
  /** Already resolved for this reader (see `resolveForReader`). */
  body: ContentDocument
  /** The assets `body` uses, for the server to sign. */
  assets: ContentAsset[]
  /** Where each entry `body` links to is, by its id. */
  links: Record<string, EntryLink>
}

export type ReaderAsset = Omit<ContentAsset, "publicId" | "format" | "bytes">
/** A published entry as it goes to the browser. */
export interface ReaderEntry extends Omit<PublishedEntry, "assets"> {
  assets: ReaderAsset[]
}

export function toReaderEntry(entry: PublishedEntry): ReaderEntry {
  return {
    ...entry,
    assets: entry.assets.map(({ id, kind, width, height, durationMs, alt, caption }) => ({ id, kind, width, height, durationMs, alt, caption })),
  }
}
