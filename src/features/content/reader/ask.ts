import type { GetPublishedResult, ListPublishedResult } from "../action-results"
import type { ContentFacet } from "../entry"

const TIMEOUT_MS = 15_000
const UNAVAILABLE = { ok: false, error: "unavailable" } as const

async function ask(path: string, key: "entries" | "entry"): Promise<unknown> {
  try {
    const response = await fetch(`/api/content/entries/${path}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout?.(TIMEOUT_MS),
    })
    const answer = (await response.json()) as Record<string, unknown> | null
    return answer?.ok === true && key in answer ? answer : UNAVAILABLE
  } catch {
    return UNAVAILABLE
  }
}

/** The entries of a star this visitor may see, read now. Never throws. */
export const askForEntries = (facet: ContentFacet) => ask(facet, "entries") as Promise<ListPublishedResult>
/** One entry with its text, read now; `entry: null` when this visitor has no such entry. Never throws. */
export const askForEntry = (facet: ContentFacet, slug: string) =>
  ask(`${facet}/${encodeURIComponent(slug)}`, "entry") as Promise<GetPublishedResult>
