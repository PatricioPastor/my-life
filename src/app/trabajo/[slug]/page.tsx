import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { loadWork, type Work } from "@/features/projects/load-work"
import { WorkExperience, workMetadata, workProjectPath } from "@/features/work"

/**
 * A deep link to one case study: the work galaxy opened straight on it, with Back to the Proyectos list and the sky.
 * The known ones are built with the site; one published later is built on its first visit, with no deploy, and any other
 * address is not found. The page has the title, the summary and the stack of a project written on the site; its text is
 * read when it opens, so a project that stops being public never leaves its text in a copy of the page.
 */
type Props = { params: Promise<{ slug: string }> }

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const { published, projects } = await loadWork()
  return [...(published ?? []), ...projects.map((p) => p.meta)].map(({ slug }) => ({ slug }))
}

function projectFor({ published, projects }: Work, slug: string): { title: string; summary: string } {
  const project = published?.find((p) => p.slug === slug) ?? projects.find((p) => p.meta.slug === slug)?.meta
  if (project) return project
  // Not known is not the same as not there: the page that was here before stays until the database answers.
  if (published === null) throw new Error("The published projects could not be read.")
  notFound()
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const { title, summary } = projectFor(await loadWork(), slug)
  return workMetadata(title, summary, workProjectPath(slug))
}

export default async function WorkProjectPage({ params }: Props) {
  const { slug } = await params
  const work = await loadWork()
  projectFor(work, slug)
  return <WorkExperience {...work} openProject={slug} />
}
