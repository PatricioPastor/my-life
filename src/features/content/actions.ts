"use server"

import { updateTag } from "next/cache"
import { currentOwner, currentVisitor } from "@/features/auth/session"
import type { VerifiedOwner } from "@/shared/db/verified-owner"
import type {
  ArchiveResult,
  CreateEntryResult,
  GetForEditingResult,
  GetPublishedResult,
  ListForOwnerResult,
  ListPublishedResult,
  PublishResult,
  ReorderResult,
  SaveDraftResult,
  SetVisibilityResult,
} from "./action-results"
import { isUuid } from "./document"
import { isContentFacet, isContentVisibility, toReaderEntry, type ContentFacet, type ContentVisibility } from "./entry"
import { isSlug, parseEntryDraft, type EntryDraft } from "./entry-draft"
import { PrismaContentRepository } from "./prisma-content-repository"
import { PUBLIC_CONTENT_TAG } from "./public-content"

// The arguments of a Server Action come from the browser: their types are a promise nobody has to keep.

const MAX_REORDER = 1000
const INVALID = { ok: false, error: "invalid" } as const
const NOT_FOUND = { ok: false, error: "not_found" } as const
const UNAVAILABLE = { ok: false, error: "unavailable" } as const

const isRevision = (value: unknown) => Number.isInteger(value) && (value as number) > 0 && (value as number) < 2 ** 31

function warn(error: unknown) {
  // The name and code only: a driver's message can carry connection details.
  const { name, code } = (error ?? {}) as { name?: string; code?: unknown }
  console.warn(`[content] failed (${[name ?? "unknown error", typeof code === "string" ? code : null].filter(Boolean).join(", ")})`)
}

/**
 * Runs `work` for the owner, checked here and on every call, before anything about the arguments or the entry is said:
 * anyone else gets the same `not_owner` whatever they ask.
 */
async function asOwner<T>(work: (owner: VerifiedOwner) => Promise<T>) {
  const owner = await currentOwner()
  if (!owner) return { ok: false, error: "not_owner" } as const
  try {
    return await work(owner)
  } catch (error) {
    warn(error)
    return UNAVAILABLE
  }
}

/**
 * For what can change what the public sees. The tag is expired whatever happens: when the answer of the database is
 * lost, the change may still have been saved, and an entry that is now restricted must not stay in the cache.
 */
async function purging<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } finally {
    updateTag(PUBLIC_CONTENT_TAG)
  }
}

/** A new empty draft in a facet, restricted until the owner says otherwise. */
export async function createEntry(facet: ContentFacet): Promise<CreateEntryResult> {
  return asOwner(async (owner) => {
    if (!isContentFacet(facet)) return INVALID
    return { ok: true, entry: await new PrismaContentRepository().createEntry(owner, facet) } as const
  })
}

/** Saves the draft over the revision the editor started from. `conflict` when another tab saved first: nothing is lost. */
export async function saveDraft(id: string, revision: number, data: EntryDraft): Promise<SaveDraftResult> {
  return asOwner(async (owner) => {
    if (!isUuid(id) || !isRevision(revision)) return INVALID
    const parsed = parseEntryDraft(data)
    if (!parsed.ok) return { ...INVALID, problem: parsed.error }
    return new PrismaContentRepository().saveDraft(owner, id, revision, parsed.draft)
  })
}

/** Makes the saved draft what readers see. Give the revision on screen to be sure that is the one published. */
export async function publish(id: string, revision?: number): Promise<PublishResult> {
  return asOwner(async (owner) => {
    if (!isUuid(id) || (revision !== undefined && !isRevision(revision))) return INVALID
    return purging(() => new PrismaContentRepository().publish(owner, id, revision))
  })
}

async function leaveReaders(id: string, status: "draft" | "archived"): Promise<ArchiveResult> {
  return asOwner(async (owner) => {
    if (!isUuid(id)) return INVALID
    const done = await purging(() => new PrismaContentRepository().setStatus(owner, id, status))
    return done ? ({ ok: true } as const) : NOT_FOUND
  })
}

/** Back to a draft, from published or archived. Its published copy is kept, unseen, until it is published again. */
export async function unpublish(id: string): Promise<ArchiveResult> {
  return leaveReaders(id, "draft")
}

/** Hides an entry for good, from readers and from the working list. Nothing is deleted. */
export async function archive(id: string): Promise<ArchiveResult> {
  return leaveReaders(id, "archived")
}

/** Who may read the entry while it is published. Takes effect at once, without publishing again. */
export async function setVisibility(id: string, visibility: ContentVisibility): Promise<SetVisibilityResult> {
  return asOwner(async (owner) => {
    if (!isUuid(id) || !isContentVisibility(visibility)) return INVALID
    const done = await purging(() => new PrismaContentRepository().setVisibility(owner, id, visibility))
    return done ? ({ ok: true } as const) : NOT_FOUND
  })
}

/** Puts these entries first in their facet, in this order; the ones left out keep theirs, after them. */
export async function reorder(facet: ContentFacet, ids: string[]): Promise<ReorderResult> {
  return asOwner(async (owner) => {
    if (!isContentFacet(facet) || !Array.isArray(ids) || ids.length > MAX_REORDER || !ids.every(isUuid)) return INVALID
    if (new Set(ids).size !== ids.length) return INVALID
    const done = await purging(() => new PrismaContentRepository().reorder(owner, facet, ids))
    return done ? ({ ok: true } as const) : NOT_FOUND
  })
}

/** Every entry in every state, by facet and in order. */
export async function listForOwner(): Promise<ListForOwnerResult> {
  return asOwner(async (owner) => ({ ok: true, entries: await new PrismaContentRepository().listForOwner(owner) }) as const)
}

export async function getForEditing(id: string): Promise<GetForEditingResult> {
  return asOwner(async (owner) => {
    if (!isUuid(id)) return INVALID
    const entry = await new PrismaContentRepository().getForEditing(owner, id)
    return entry ? ({ ok: true, entry } as const) : NOT_FOUND
  })
}

/** The published entries of a facet the current visitor may see: public ones, and the restricted ones once approved. */
export async function listPublished(facet: ContentFacet): Promise<ListPublishedResult> {
  if (!isContentFacet(facet)) return { ok: true, entries: [] }
  const visitor = await currentVisitor()
  try {
    return { ok: true, entries: await new PrismaContentRepository().listPublished(visitor?.handle ?? null, facet) }
  } catch (error) {
    warn(error)
    return UNAVAILABLE
  }
}

/** One published entry for the current visitor. `entry: null` for a missing one and for one they may not see, alike. */
export async function getPublished(facet: ContentFacet, slug: string): Promise<GetPublishedResult> {
  if (!isContentFacet(facet) || !isSlug(slug)) return { ok: true, entry: null }
  const visitor = await currentVisitor()
  try {
    const entry = await new PrismaContentRepository().getPublished(visitor?.handle ?? null, facet, slug)
    return { ok: true, entry: entry && toReaderEntry(entry) }
  } catch (error) {
    warn(error)
    return UNAVAILABLE
  }
}
