import { getPublished } from "@/features/content/actions"
import type { ContentFacet } from "@/features/content/entry"
import { answerReader } from "@/features/content/reader/answer"

export const dynamic = "force-dynamic"

/**
 * One entry with its text, for whoever asks (`getPublished`): `entry: null` for a missing one and for one they may not
 * see, alike. A GET and not a Server Action because actions wait in line behind each other, and because a crawler that
 * draws /trabajo follows it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ facet: string; slug: string }> }): Promise<Response> {
  const { facet, slug } = await params
  return answerReader(await getPublished(facet as ContentFacet, slug))
}
