import "server-only"
import type { PublishedSummary } from "@/features/content/entry"
import { readPublicEntries } from "@/features/content/public-content"
import { loadProjects } from "./load-projects"
import type { Project } from "./parse-project"

export interface Work {
  /** The public projects written on the site, without their text; null when they could not be read. */
  published: PublishedSummary[] | null
  /** The Markdown case studies (content/projects) whose address no published project has. */
  projects: Project[]
}

/**
 * The public work, for the static pages. A case study written on the site replaces the Markdown one at its address.
 * A guest's read cannot tell a restricted project from one that was never there, so a Markdown file left behind would
 * show again if its project were restricted: once a project is imported, its file has to go.
 */
export async function loadWork(): Promise<Work> {
  const published = await readPublicEntries("projects")
  const taken = new Set(published?.map((entry) => entry.slug))
  return { published, projects: loadProjects().filter((project) => !taken.has(project.meta.slug)) }
}
