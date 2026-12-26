import type { VerifiedOwner } from "@/shared/db/verified-owner"
import type {
  ContentAsset,
  ContentFacet,
  ContentVisibility,
  EntryForEditing,
  NewContentAsset,
  OwnerEntrySummary,
  PublishedEntry,
  PublishedSummary,
} from "./entry"
import type { EntryDraft, PublishIssue } from "./entry-draft"

export type SaveDraftOutcome =
  | { ok: true; revision: number; updatedAt: string }
  /** The draft moved on (another tab): `revision` is the current one. Nothing was saved. */
  | { ok: false; error: "conflict"; revision: number }
  /** `invalid`: project fields on another facet, or a project without them. */
  | { ok: false; error: "not_found" | "invalid" }

export type PublishOutcome =
  | { ok: true; slug: string }
  | { ok: false; error: "not_ready"; issues: PublishIssue[] }
  | { ok: false; error: "slug_taken"; slug: string }
  | { ok: false; error: "conflict"; revision: number }
  | { ok: false; error: "not_found" }

/** The owner's port. Every method takes the proof `currentOwner()` gives, and the adapter refuses any other. */
export interface ContentRepository {
  /** An empty, restricted draft, last in its facet. */
  createEntry(owner: VerifiedOwner, facet: ContentFacet): Promise<EntryForEditing>
  /** Saves over `revision`, and only over it. */
  saveDraft(owner: VerifiedOwner, id: string, revision: number, draft: EntryDraft): Promise<SaveDraftOutcome>
  /** Makes the saved draft the version readers see. With `revision`, only if that is still the saved one. */
  publish(owner: VerifiedOwner, id: string, revision?: number): Promise<PublishOutcome>
  /** Takes an entry away from readers: back to a draft, or archived. False when there is no such entry. */
  setStatus(owner: VerifiedOwner, id: string, status: "draft" | "archived"): Promise<boolean>
  setVisibility(owner: VerifiedOwner, id: string, visibility: ContentVisibility): Promise<boolean>
  /** Puts these first, in this order, then the rest of the facet as it was. False, changing nothing, if one is not of it. */
  reorder(owner: VerifiedOwner, facet: ContentFacet, ids: readonly string[]): Promise<boolean>
  listForOwner(owner: VerifiedOwner): Promise<OwnerEntrySummary[]>
  getForEditing(owner: VerifiedOwner, id: string): Promise<EntryForEditing | null>
  /** Records a file the server has already checked on Cloudinary. */
  createAsset(owner: VerifiedOwner, asset: NewContentAsset): Promise<ContentAsset>
}

/** What readers get. `handle` is the approved visitor's, or null for a guest, who only gets public entries. */
export interface PublishedContentReader {
  listPublished(handle: string | null, facet: ContentFacet): Promise<PublishedSummary[]>
  /** Null when there is none the reader may see: missing and restricted are the same answer. */
  getPublished(handle: string | null, facet: ContentFacet, slug: string): Promise<PublishedEntry | null>
}
