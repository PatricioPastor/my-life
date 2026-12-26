import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getForEditing, listForOwner } from "@/features/content/actions"
import { OpenEditor, Stage, Unavailable } from "@/features/studio"

/** One entry, open in the editor. Only for the owner, like the list: see ../page. */
export const dynamic = "force-dynamic"
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function EntryPage({ params }: PageProps<"/estudio/[id]">) {
  const { id } = await params
  const result = await getForEditing(id)
  if (!result.ok && result.error !== "unavailable") notFound()
  // What a phrase can lead to. The text can be written without it.
  const others = result.ok ? await listForOwner() : null
  return <Stage>{result.ok ? <OpenEditor entry={result.entry} entries={others?.ok ? others.entries : []} /> : <Unavailable />}</Stage>
}
