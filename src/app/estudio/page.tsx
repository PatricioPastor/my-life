import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { listForOwner } from "@/features/content/actions"
import { EntryList, Stage, Unavailable } from "@/features/studio"

/**
 * The owner's entries. The action checks who is asking, on every request: for anyone but the owner, signed in or not,
 * there is nothing here, and nothing says otherwise.
 */
export const dynamic = "force-dynamic"
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function StudioPage() {
  const result = await listForOwner()
  if (!result.ok && result.error !== "unavailable") notFound()
  return <Stage>{result.ok ? <EntryList entries={result.entries} /> : <Unavailable />}</Stage>
}
