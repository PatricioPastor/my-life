import { listPublished } from "@/features/content/actions"
import type { ContentFacet } from "@/features/content/entry"
import { answerReader } from "@/features/content/reader/answer"

export const dynamic = "force-dynamic"

/** The entries of a star that whoever asks may see (`listPublished`). */
export async function GET(_request: Request, { params }: { params: Promise<{ facet: string }> }): Promise<Response> {
  // The read checks the facet itself: an unknown one has no entries.
  return answerReader(await listPublished((await params).facet as ContentFacet))
}
