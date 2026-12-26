import "server-only"
import type { ContentFacet, PublishedSummary } from "@/features/content/entry"
import { readPublicEntries } from "@/features/content/public-content"
import type { Project } from "@/features/projects"
import { loadWork } from "@/features/projects/load-work"

/** The public entries of each star, null for one that could not be read: the galaxy then asks when it is opened. */
export type PublishedLists = Partial<Record<ContentFacet, readonly PublishedSummary[] | null>>

export interface Galaxy {
  published: PublishedLists
  /** The Markdown case studies the site has not replaced. */
  projects: Project[]
}

/** What the four stars list for anyone, for the static pages: titles and summaries, never the text of an entry. */
export async function loadGalaxy(): Promise<Galaxy> {
  const [stories, writings, now, work] = await Promise.all([
    readPublicEntries("stories"),
    readPublicEntries("writings"),
    readPublicEntries("now"),
    loadWork(),
  ])
  return { published: { stories, writings, now, projects: work.published }, projects: work.projects }
}
