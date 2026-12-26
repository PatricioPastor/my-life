import type { PublishOutcome, SaveDraftOutcome } from "./content-repository"
import type { EntryForEditing, OwnerEntrySummary, PublishedSummary, ReaderAsset, ReaderEntry } from "./entry"
import type { DraftProblem } from "./entry-draft"
import type { CompleteUploadResult, PrepareUploadResult } from "./media/upload/upload-view"

/** What the Server Actions answer (actions.ts). None of them throws for these. */

/** Anyone but the owner gets `not_owner`, whatever they asked and whether or not the entry exists. */
type OwnerFailure = { ok: false; error: "not_owner" | "invalid" | "unavailable" }
type NotFound = { ok: false; error: "not_found" }

export type CreateEntryResult = { ok: true; entry: EntryForEditing } | OwnerFailure
export type SaveDraftResult = SaveDraftOutcome | OwnerFailure | { ok: false; error: "invalid"; problem: DraftProblem }
export type PublishResult = PublishOutcome | OwnerFailure
export type ArchiveResult = { ok: true } | NotFound | OwnerFailure
export type SetVisibilityResult = ArchiveResult
export type ReorderResult = ArchiveResult
export type ListForOwnerResult = { ok: true; entries: OwnerEntrySummary[] } | OwnerFailure
export type GetForEditingResult = { ok: true; entry: EntryForEditing } | NotFound | OwnerFailure
export type PrepareAssetUploadResult = PrepareUploadResult | OwnerFailure
export type CompleteAssetUploadResult = CompleteUploadResult | OwnerFailure
export type LoadAssetsResult = { ok: true; assets: ReaderAsset[] } | OwnerFailure
export type DescribeAssetResult = ArchiveResult

export type ListPublishedResult = { ok: true; entries: PublishedSummary[] } | { ok: false; error: "unavailable" }
export type GetPublishedResult = { ok: true; entry: ReaderEntry | null } | { ok: false; error: "unavailable" }
