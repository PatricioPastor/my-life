import type { MetadataRoute } from "next"
import { loadWork } from "@/features/projects/load-work"
import { WORK_PATH, workProjectPath } from "@/features/work/paths"
import { resolveSiteUrl } from "@/shared/site/site-url"

/**
 * Only the public work is listed: the galaxy and each case study. Everything else stays out of search (the root
 * layout's noindex), so it has no business here. Static, from what the pages read, and built again when that changes.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = resolveSiteUrl(process.env)
  const { published, projects } = await loadWork()
  const pages = [
    ...(published ?? []).map(({ slug, publishedAt }) => ({ slug, updated: publishedAt.slice(0, 10) })),
    ...projects.map(({ meta }) => ({ slug: meta.slug, updated: meta.updated })),
  ]
  // ISO dates compare as strings: the galaxy changes whenever any of its case studies does.
  const latest = pages.map((p) => p.updated).sort().at(-1)
  return [
    { url: `${site}${WORK_PATH}`, ...(latest ? { lastModified: latest } : {}) },
    ...pages.map(({ slug, updated }) => ({ url: `${site}${workProjectPath(slug)}`, lastModified: updated })),
  ]
}
