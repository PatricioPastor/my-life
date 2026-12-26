import type { ContentFacet, ContentStatus, ContentVisibility } from "@/features/content"

/** The studio's names for the four stars and for the states of an entry. */

interface FacetCopy {
  name: string
  /** The button that starts a new entry. */
  create: string
  empty: string
}

export const FACET_COPY: Record<ContentFacet, FacetCopy> = {
  stories: { name: "Historias", create: "Nueva historia", empty: "Todavía no hay historias." },
  writings: { name: "Escritos", create: "Nuevo escrito", empty: "Todavía no hay escritos." },
  projects: { name: "Proyectos", create: "Nuevo proyecto", empty: "Todavía no hay proyectos." },
  now: { name: "Ahora", create: "Nueva entrada", empty: "Todavía no hay nada en Ahora." },
}

export const STATUS_COPY: Record<ContentStatus, string> = { draft: "Borrador", published: "Publicado", archived: "Archivado" }
/** Who may read an entry, as the header's control says it. */
export const VISIBILITY_COPY: Record<ContentVisibility, string> = { public: "Cualquiera", approved: "Aprobados" }

export const STUDIO_PATH = "/estudio"
export const studioEntryPath = (id: string) => `${STUDIO_PATH}/${id}`
export const titleOf = (title: string) => title.trim() || "Sin título"
