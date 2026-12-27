import type { ContentDocument } from "@/features/content/document"
import type { ContentFacet, PublishedSummary } from "@/features/content/entry"
import type { Project, StackGroup, StackItem } from "@/features/projects"
import { techFor } from "@/features/projects/tech"
import { documentOf } from "@/features/reader"
import type { SparkleAnchor } from "@/features/sky"
import type { FacetId } from "@/shared/analytics"
import { STAR_TINT, type StarColorKey } from "@/shared/lib/palette"

/** What a star's place lists. Its text is not here: it is read when the entry is opened. */
export interface FacetEntry {
  /** Its address inside its star, which names it everywhere in the galaxy. */
  slug: string
  /** Its id in the database, where its text is and the owner edits it. A Markdown case study has none. */
  id?: string
  /** A date as the author writes it, or a project's role and period. */
  meta: string
  title: string
  /** One line on what it is, set beside the title in the place list. */
  summary?: string
  /** A case study's stack by category, in the order it lists them. */
  stack?: readonly StackGroup[]
  /** The text of a Markdown case study, which comes with the page. */
  body?: ContentDocument
  /** A logo (a site path to an SVG) the case study shows in place of the title, which stays the heading's accessible name. */
  logo?: string
  /** A small mark (a site path to an SVG) set beside the title in the place list, as decoration: the title names it. */
  mark?: string
}

export interface Facet {
  id: FacetId
  name: string
  /** Editable: the sentence the cursor panel reveals with Ctrl, and what assistive tech reads. */
  description: string
  /** What its place says when there is nothing to list. It never hints at what a visitor may not see. */
  empty: string
  /** Star position as 0..1 stage fractions, y up (the sky's convention). */
  x: number
  y: number
  /** Star color key (a portal ring color) for the star, its hover label and the place title. */
  color: StarColorKey
  /** Drawn off: a faint star and label that cannot be focused or opened. The work galaxy turns off all but Proyectos. */
  off?: boolean
}

export const FACETS: readonly Facet[] = [
  { id: "stories", name: "Historias", description: "Relatos de mi vida, en primera persona.", empty: "Todavía no hay historias para leer.", x: 0.21, y: 0.68, color: "gold" },
  { id: "writing", name: "Escritos", description: "Ideas, notas y ensayos.", empty: "Todavía no hay escritos para leer.", x: 0.57, y: 0.79, color: "clay" },
  { id: "projects", name: "Proyectos", description: "Cosas que construí y estoy construyendo.", empty: "Todavía no hay proyectos para mostrar.", x: 0.75, y: 0.45, color: "sandy" },
  { id: "now", name: "Ahora", description: "En qué estoy enfocado hoy.", empty: "Todavía no conté en qué estoy.", x: 0.39, y: 0.29, color: "bronze" },
]
/** The work galaxy: the same stars in the same places, with every facet but Proyectos turned off. */
export const WORK_FACETS: readonly Facet[] = FACETS.map((f) => (f.id === "projects" ? f : { ...f, off: true }))

/** The star of the writings has its own name in the galaxy and in what is measured. */
export const contentFacetOf = (id: FacetId): ContentFacet => (id === "writing" ? "writings" : id)
export const facetIdOf = (facet: ContentFacet): FacetId => (facet === "writings" ? "writing" : facet)

/** The facets are the bright sparkles the sky hangs, each in its facet's star color; an off facet hangs an off one. */
export function facetAnchors(facets: readonly Facet[]): SparkleAnchor[] {
  return facets.map(({ x, y, color, off }) => (off ? { x, y, tint: STAR_TINT[color], off } : { x, y, tint: STAR_TINT[color] }))
}

/** The color the sky draws a star in, for its name and its place's title (themeVars sets it from the sky). */
export const starInk = (color: StarColorKey) => `var(--star-${STAR_TINT[color]})`

export const FACET_ANCHORS = facetAnchors(FACETS)

export function findFacet(id: string | undefined, facets: readonly Facet[] = FACETS): Facet | undefined {
  return facets.find((f) => f.id === id)
}

/** A stack name with its official mark, when the registry knows it by exactly that name. */
function stackItem(name: string): StackItem {
  const tech = techFor(name)
  return tech ? { name, icon: tech.icon } : { name }
}

interface ProjectShown {
  role: string
  period: string
  stack: readonly StackGroup<string>[]
  logo?: string | null
  mark?: string | null
}

/** Role and period as the meta (the design's "Rol, año"), the stack with each technology's mark, the logo and the mark. */
function projectFields({ role, period, stack, logo, mark }: ProjectShown) {
  return {
    meta: `${role}, ${period}`,
    stack: stack.map((group) => ({ name: group.name, items: group.items.map(stackItem) })),
    ...(logo && { logo }),
    ...(mark && { mark }),
  }
}

function publishedEntry({ id, slug, title, summary, dateLabel, project }: PublishedSummary): FacetEntry {
  return { slug, id, meta: dateLabel, title, ...(summary && { summary }), ...(project && projectFields(project)) }
}

function markdownEntry({ meta, blocks }: Project): FacetEntry {
  return { slug: meta.slug, title: meta.title, summary: meta.summary, ...projectFields(meta), body: documentOf(blocks) }
}

/** A star's entries, in the order the owner gave them. */
export function publishedEntries(published: readonly PublishedSummary[]): FacetEntry[] {
  return published.map(publishedEntry)
}

/** Proyectos: the ones written on the site, then the Markdown case studies whose address none of them has taken. */
export function projectEntries(published: readonly PublishedSummary[], markdown: readonly Project[]): FacetEntry[] {
  const taken = new Set(published.map((entry) => entry.slug))
  return [...publishedEntries(published), ...markdown.filter((p) => !taken.has(p.meta.slug)).map(markdownEntry)]
}
