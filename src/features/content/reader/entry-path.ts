import { CONTENT_FACETS, type ContentFacet, type ContentVisibility } from "../entry"

/** The word of each star in an address: `/leer/historias/<slug>`. */
export const STAR_SEGMENTS: Record<ContentFacet, string> = {
  stories: "historias",
  writings: "escritos",
  projects: "proyectos",
  now: "ahora",
}

export const facetOfStar = (segment: string): ContentFacet | null => CONTENT_FACETS.find((facet) => STAR_SEGMENTS[facet] === segment) ?? null

/**
 * Where an entry lives, to share. A public project lives in the work. A link does not know whether what it leads to is
 * public, and `/leer/proyectos/<slug>` sends a public one on to the work.
 */
export function entryPath({ facet, slug, visibility }: { facet: ContentFacet; slug: string; visibility?: ContentVisibility }): string {
  return facet === "projects" && visibility === "public" ? `/trabajo/${slug}` : `/leer/${STAR_SEGMENTS[facet]}/${slug}`
}
