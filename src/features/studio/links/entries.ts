import type { ContentVisibility, OwnerEntrySummary } from "@/features/content"
import { FACET_COPY, STATUS_COPY } from "../facets"

/** The owner's entries, as what a phrase can lead to. */

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** Those with every word of `query`, but this one and the archived ones. */
export function findEntries(entries: readonly OwnerEntrySummary[], query: string, except: string): OwnerEntrySummary[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    if (entry.id === except || entry.status === "archived") return false
    const text = plain(`${entry.title} ${entry.summary} ${FACET_COPY[entry.facet].name}`)
    return words.every((word) => text.includes(word))
  })
}

/** What tells an entry not everyone can read. */
export function tagsOf({ status, visibility }: Pick<OwnerEntrySummary, "status" | "visibility">): string[] {
  return [...(status === "published" ? [] : [STATUS_COPY[status]]), ...(visibility === "approved" ? ["Solo aprobados"] : [])]
}

/** What happens with the link for a reader who cannot open it. Null when every reader of this entry can. */
export function linkNote(target: Pick<OwnerEntrySummary, "status" | "visibility">, from: ContentVisibility): string | null {
  if (target.status === "archived") return "Está archivada. Todos leerán la frase como texto."
  if (target.status === "draft") return "Es un borrador. Hasta que lo publiques, todos leerán la frase como texto."
  return target.visibility === "approved" && from === "public" ? "Es solo para aprobados. Los demás leerán la frase como texto." : null
}
