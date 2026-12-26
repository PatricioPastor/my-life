import type { ReactNode } from "react"
import type { ContentDocument } from "../document"
import type { PublishedEntry } from "../entry"
import type { DeliveredAsset } from "../media/delivered"

export interface EntryReaderProps {
  title: string
  dateLabel: string
  /** Already resolved for this reader (`resolveForReader`): no link in it leads to an entry they cannot see. */
  body: ContentDocument
  assets: readonly DeliveredAsset[]
  /** The entries the body links to, by id. */
  links: PublishedEntry["links"]
  /** A phrase that leads to another entry was followed. */
  onOpenEntry?: (id: string) => void
  /** Drawn after the text (the way to the next entry, the owner's edit link). */
  footer?: ReactNode
}

/** Placeholder: the real reader is owner-studio T3. */
export function EntryReader({ title }: EntryReaderProps) {
  return <article>{title}</article>
}
