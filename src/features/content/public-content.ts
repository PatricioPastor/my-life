import "server-only"
import { revalidateTag, unstable_cache, updateTag } from "next/cache"
import { PHASE_PRODUCTION_BUILD } from "next/constants"
import { after } from "next/server"
import type { ContentFacet, PublishedEntry, PublishedSummary } from "./entry"
import { PrismaContentRepository } from "./prisma-content-repository"

/** On everything cached here. The Server Actions expire it (`expirePublicContent`) whenever what the public sees can change. */
export const PUBLIC_CONTENT_TAG = "content:public"

/**
 * The most a copy of a public read is used, counted from when the read STARTED.
 *
 * `revalidate` alone does not give this: past it, Next.js still serves the copy it has once, however old, while it reads
 * again. So each copy carries its start, and `latest` throws away the ones past this on the way out. A read that saw an
 * entry as public started before it was restricted, so its copy is gone within this time of the change, with or without
 * a purge, and whatever the traffic.
 */
export const PUBLIC_COPY_MS = 60_000

/**
 * The most a copy is used while the database does not answer, instead of emptying good pages. A day, like the oldest a
 * static page itself can be (`expireTime`, next.config.ts).
 *
 * It cannot bring back an entry that is restricted now. Restricting one purges, and every copy is kept under the name of
 * the time between two purges it was asked for in (`sincePurge`): one from before has a name nobody asks for again, even
 * when its read ended, and was stored, after the purge.
 */
export const LAST_COPY_MS = 86_400_000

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
const SHAPE = "v3"

interface Copy<T> {
  startedAt: number
  value: T
}
async function copyOf<T>(read: () => Promise<T>): Promise<Copy<T>> {
  const startedAt = Date.now()
  return { startedAt, value: await quietly(read) }
}
/** A failure to read, by its name only: a driver's message can carry connection details, and Next.js logs what it gets. */
async function quietly<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    throw new Error(`The public entries could not be read (${error instanceof Error ? error.name : "unknown error"}).`)
  }
}

const isPublic = (entry: { visibility: string }) => entry.visibility === "public"

// The guest's reads already leave restricted entries out, in the query and in the row-level security. `isPublic` says it
// a third time, right where a mistake would be kept and served to everyone.
const readEntries = async (facet: ContentFacet): Promise<PublishedSummary[]> =>
  (await new PrismaContentRepository().listPublished(null, facet)).filter(isPublic)
const readEntry = async (facet: ContentFacet, slug: string): Promise<PublishedEntry | null> => {
  const entry = await new PrismaContentRepository().getPublished(null, facet, slug)
  // Null is an answer to keep. An error is not.
  return entry && isPublic(entry) ? entry : null
}

/** The name of the time since the last purge: a new one after each. */
const sincePurge = unstable_cache(async () => crypto.randomUUID(), ["content-public-since-purge"], { tags: [PUBLIC_CONTENT_TAG], revalidate: false })

const cachedEntries = (since: string) =>
  unstable_cache((facet: ContentFacet) => copyOf(() => readEntries(facet)), ["content-public-entries", SHAPE, since], CACHE)
const cachedEntry = (since: string) =>
  unstable_cache((facet: ContentFacet, slug: string) => copyOf(() => readEntry(facet, slug)), ["content-public-entry", SHAPE, since], CACHE)

/** Keeps nothing of use: a static page that calls it is made again after a purge, and in a minute. */
const madeWithout = unstable_cache(async () => true, ["content-public-without"], CACHE)

/**
 * What the database says, from a copy when there is a young one. When it does not answer:
 *
 *  - the last copy since the purge goes on being used, for a day at most, so a page made meanwhile lists what it did;
 *  - with none, null: not known, which a page can tell from empty. It is so right after a purge. Failing here would
 *    leave the whole site without its first page then, since a purge leaves none to go back to, and would keep one that
 *    a read racing the purge had stored;
 *  - except in a build, which fails: the site that is live stays, whole.
 *
 * With no database configured there is nothing to wait for: null, in a build too. The site may still run with one.
 */
async function latest<T>(cached: (since: string) => Promise<Copy<T>>, read: () => Promise<T>): Promise<T | null> {
  if (!process.env.DATABASE_URL) {
    await madeWithout()
    return null
  }
  let copy: Copy<T> | null = null
  try {
    copy = await cached(await sincePurge())
    return Date.now() - copy.startedAt <= PUBLIC_COPY_MS ? copy.value : await quietly(read)
  } catch (error) {
    if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) throw error
    const kept = copy !== null && Date.now() - copy.startedAt <= LAST_COPY_MS
    console.warn(`[content] ${(error as Error).message} ${kept ? "Using the last copy." : "There is no copy to use."}`)
    return kept ? copy!.value : null
  }
}

/** The public published entries of a facet, in order, without their bodies; null when they are not known (see `latest`). */
export async function readPublicEntries(facet: ContentFacet): Promise<PublishedSummary[] | null> {
  return latest((since) => cachedEntries(since)(facet), () => readEntries(facet))
}

/** `readPublicEntries` for who does not tell an empty facet from one that is not known. */
export async function loadPublicEntries(facet: ContentFacet): Promise<PublishedSummary[]> {
  return (await readPublicEntries(facet)) ?? []
}

/** One public published entry with its body, resolved for a guest; null when there is none, or it is not known. */
export async function loadPublicEntry(facet: ContentFacet, slug: string): Promise<PublishedEntry | null> {
  // Only a listed address is looked up: anything else would add a cache entry per address someone makes up.
  if (!(await loadPublicEntries(facet)).some((entry) => entry.slug === slug)) return null
  return latest((since) => cachedEntry(since)(facet, slug), () => readEntry(facet, slug))
}
