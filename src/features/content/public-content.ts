import "server-only"
import { unstable_cache } from "next/cache"
import type { ContentFacet, PublishedEntry, PublishedSummary } from "./entry"
import { PrismaContentRepository } from "./prisma-content-repository"

/** On everything cached here. The Server Actions expire it (`updateTag`) whenever what the public sees can change. */
export const PUBLIC_CONTENT_TAG = "content:public"

/**
 * The public side of the content, for the static pages: public published entries only, read as a guest and kept in
 * Next.js's data cache under `PUBLIC_CONTENT_TAG`. A page that calls these stays static and is built again after a purge.
 *
 * One tag for all of it: a public entry shows a link to another only while that one is public too, so a change in one can
 * change what any other shows.
 *
 * A read that started before a purge can store what it read after it. The hour is the most such a copy can last.
 */
const CACHE = { tags: [PUBLIC_CONTENT_TAG], revalidate: 3600 }
/** The shape of what is stored: the cache outlives a deployment, so a change to PublishedEntry needs a new one. */
const SHAPE = "v1"

const isPublic = (entry: { visibility: string }) => entry.visibility === "public"

// The guest's reads already leave restricted entries out, in the query and in the row-level security. `isPublic` says it
// a third time, right where a mistake would be kept and served to everyone.
const cachedEntries = unstable_cache(
  async (facet: ContentFacet): Promise<PublishedSummary[]> =>
    (await new PrismaContentRepository().listPublished(null, facet)).filter(isPublic),
  ["content-public-entries", SHAPE],
  CACHE,
)
const cachedEntry = unstable_cache(
  async (facet: ContentFacet, slug: string): Promise<PublishedEntry | null> => {
    const entry = await new PrismaContentRepository().getPublished(null, facet, slug)
    // Null is an answer to keep. An error is not: Next.js would go on serving the copy it had.
    return entry && isPublic(entry) ? entry : null
  },
  ["content-public-entry", SHAPE],
  CACHE,
)
/** Caches nothing of use: a static page that calls it is built again after a minute instead of an hour. */
const retrySoon = unstable_cache(async () => true, ["content-public-retry"], { ...CACHE, revalidate: 60 })

/**
 * Runs a cached read. When it fails (no database configured, or out of reach, as in a build without one) it gives
 * `fallback` instead: a rejected read is never cached, and the page made with the fallback is replaced soon.
 */
async function orElse<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (error) {
    // The name only: a driver's message can carry connection details.
    console.warn(`[content] could not read the public entries (${error instanceof Error ? error.name : "unknown error"})`)
    await retrySoon().catch(() => {})
    return fallback
  }
}

/** The public published entries of a facet, in order, without their bodies. Never throws. */
export async function loadPublicEntries(facet: ContentFacet): Promise<PublishedSummary[]> {
  return orElse(() => cachedEntries(facet), [])
}

/** One public published entry with its body, resolved for a guest; null when there is none. Never throws. */
export async function loadPublicEntry(facet: ContentFacet, slug: string): Promise<PublishedEntry | null> {
  // Only a listed address is looked up: anything else would add a cache entry per address someone makes up.
  if (!(await loadPublicEntries(facet)).some((entry) => entry.slug === slug)) return null
  return orElse(() => cachedEntry(facet, slug), null)
}
