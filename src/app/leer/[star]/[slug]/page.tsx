import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { readPublicEntries } from "@/features/content/public-content"
import type { PublishedSummary } from "@/features/content/entry"
import { entryPath, facetOfStar } from "@/features/content/reader/entry-path"
import { loadGalaxy } from "@/features/facets/load-galaxy"
import { EntryExperience } from "@/features/journey/entry-experience"
import { loadWork } from "@/features/projects/load-work"
import { pageMetadata, workProjectPath } from "@/features/work"

/**
 * The address of an entry: the galaxy opened straight on it. Static, built on the first visit to each and again when
 * what the public sees changes. It has the title and the summary of a PUBLIC entry; the text is read when it opens.
 * Anything else is not found, and the page cannot say more: it is made for everyone, so an entry that is restricted, a
 * draft or missing gives one and the same answer (not-found.tsx asks again in the browser of an approved visitor).
 */
type Props = { params: Promise<{ star: string; slug: string }> }

export function generateStaticParams(): { star: string; slug: string }[] {
  return []
}

async function publicEntry({ star, slug }: { star: string; slug: string }): Promise<PublishedSummary | null> {
  const facet = facetOfStar(star)
  if (!facet) return null
  const entries = await readPublicEntries(facet)
  // Not known is not the same as not there: the page that was here before stays until the database answers.
  if (!entries) throw new Error("The public entries could not be read.")
  return entries.find((entry) => entry.slug === slug) ?? null
}

/** A public project lives in the work, a Markdown one included. */
async function sendProjectOn({ star, slug }: { star: string; slug: string }) {
  if (facetOfStar(star) !== "projects") return
  const { published, projects } = await loadWork()
  if (published?.some((p) => p.slug === slug) || projects.some((p) => p.meta.slug === slug)) redirect(workProjectPath(slug))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const address = await params
  await sendProjectOn(address)
  const entry = await publicEntry(address)
  // Nothing at all, for the page to be not found without a hint.
  return entry ? pageMetadata(entry.title, entry.summary || entry.title, entryPath(entry)) : {}
}

export default async function EntryPage({ params }: Props) {
  const address = await params
  await sendProjectOn(address)
  const entry = await publicEntry(address)
  if (!entry) notFound()
  return <EntryExperience {...(await loadGalaxy())} openEntry={{ facet: entry.facet, slug: entry.slug }} />
}
