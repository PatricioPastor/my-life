import "server-only"
import { revalidateTag, unstable_cache, updateTag } from "next/cache"
import { after } from "next/server"
import type { ContentFacet, PublishedEntry, PublishedSummary } from "./entry"
import { PrismaContentRepository } from "./prisma-content-repository"

/** On everything cached here. The Server Actions expire it (`expirePublicContent`) whenever what the public sees can change. */
export const PUBLIC_CONTENT_TAG = "content:public"

/**
 * The most a copy of a public read is used, counted from when the read STARTED.
 *
 * A purge is not enough to keep a restricted entry out: a read that started before the change can store what it saw
 * after the purge. Neither is `revalidate`: past it, Next.js still serves the copy it has once, however old, while it
 * reads again. So each copy carries its start, and `orRead` throws away the ones past this on the way out. A read that
 * saw an entry as public started before it was restricted, so its copy is gone within this time of the change, with or
 * without a second purge, and whatever the traffic.
 */
export const PUBLIC_COPY_MS = 60_000

/**
 * The public side of the content, for the static pages: public published entries only, read as a guest and kept in
 * Next.js's data cache under `PUBLIC_CONTENT_TAG`. A page that calls these stays static and is built again after a purge,
 * or by the first visit after a minute.
 *
 * That page is a copy too, and nothing here can look at it on its way out: Next.js serves it once past its time (at most
 * `expireTime`, next.config.ts). So a static page holds titles and summaries, never the text of an entry, which is read
 * from the database each time it is opened (`getPublished`).
 *
 * One tag for all of it: a public entry shows a link to another only while that one is public too, so a change in one can
 * change what any other shows.
 */
const CACHE = { tags: [PUBLIC_CONTENT_TAG], revalidate: PUBLIC_COPY_MS / 1000 }

/**
 * How long after a change the public cache is purged again. No guest's read that began before the change is still on its
 * way by then: Prisma gives a transaction 2 s to start and 5 s to end, and storing the page made with it is quick.
 */
export const SECOND_PURGE_MS = 10_000

/**
 * Purges everything the public sees, for a Server Action to call once its change is saved. Twice: now, so the next
 * visitor waits for what is new, and `SECOND_PURGE_MS` later, after the answer has gone, to take out what a read already
 * on its way stored in between. The second is best effort (the instance can die first).
 */
export function expirePublicContent(): void {
  updateTag(PUBLIC_CONTENT_TAG)
  try {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, SECOND_PURGE_MS))
      revalidateTag(PUBLIC_CONTENT_TAG, { expire: 0 })
    })
  } catch {
    // Nowhere to run it. The first purge is done, and the change is saved: this must not make it look failed.
  }
}
/** The shape of what is stored: the cache outlives a deployment, so a change to PublishedEntry needs a new one. */
const SHAPE = "v2"

interface Copy<T> {
  startedAt: number
  value: T
}
async function copyOf<T>(read: () => Promise<T>): Promise<Copy<T>> {
  const startedAt = Date.now()
  return { startedAt, value: await read() }
}
/** The value of a copy that is young enough; if not, what the database says now. */
async function orRead<T>(cached: Promise<Copy<T>>, read: () => Promise<T>): Promise<T> {
  const copy = await cached
  return Date.now() - copy.startedAt <= PUBLIC_COPY_MS ? copy.value : read()
}

const isPublic = (entry: { visibility: string }) => entry.visibility === "public"

// The guest's reads already leave restricted entries out, in the query and in the row-level security. `isPublic` says it
// a third time, right where a mistake would be kept and served to everyone.
const readEntries = async (facet: ContentFacet): Promise<PublishedSummary[]> =>
  (await new PrismaContentRepository().listPublished(null, facet)).filter(isPublic)
const readEntry = async (facet: ContentFacet, slug: string): Promise<PublishedEntry | null> => {
  const entry = await new PrismaContentRepository().getPublished(null, facet, slug)
  // Null is an answer to keep. An error is not: Next.js would go on serving the copy it had.
  return entry && isPublic(entry) ? entry : null
}

const cachedEntries = unstable_cache(
  (facet: ContentFacet) => copyOf(() => readEntries(facet)),
  ["content-public-entries", SHAPE],
  CACHE,
)
const cachedEntry = unstable_cache(
  (facet: ContentFacet, slug: string) => copyOf(() => readEntry(facet, slug)),
  ["content-public-entry", SHAPE],
  CACHE,
)

/** Null when it fails: no database configured, or out of reach, as in a build without one. A failure is never cached. */
async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    // The name only: a driver's message can carry connection details.
    console.warn(`[content] could not read the public entries (${error instanceof Error ? error.name : "unknown error"})`)
    return null
  }
}

/** The public published entries of a facet, in order, without their bodies; null when they could not be read. Never throws. */
export async function readPublicEntries(facet: ContentFacet): Promise<PublishedSummary[] | null> {
  return orNull(() => orRead(cachedEntries(facet), () => readEntries(facet)))
}

/** `readPublicEntries` for who does not tell an empty facet from one that could not be read. */
export async function loadPublicEntries(facet: ContentFacet): Promise<PublishedSummary[]> {
  return (await readPublicEntries(facet)) ?? []
}

/** One public published entry with its body, resolved for a guest; null when there is none. Never throws. */
export async function loadPublicEntry(facet: ContentFacet, slug: string): Promise<PublishedEntry | null> {
  // Only a listed address is looked up: anything else would add a cache entry per address someone makes up.
  if (!(await loadPublicEntries(facet)).some((entry) => entry.slug === slug)) return null
  return orNull(() => orRead(cachedEntry(facet, slug), () => readEntry(facet, slug)))
}
