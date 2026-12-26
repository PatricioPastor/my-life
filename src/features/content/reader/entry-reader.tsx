"use client"

import { useId, useRef, type ReactNode } from "react"
import type { ContentDocument } from "../document"
import type { PublishedEntry } from "../entry"
import type { DeliveredAsset } from "../media/delivered"
import { carriedBy } from "./carried"
import { ENTRY_LOOK, EntryBody } from "./entry-body"
import { EntryHeader } from "./entry-header"
import { COLUMN } from "./margin-layout"
import { useMargin } from "./use-margin"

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

/**
 * An entry as one page that scrolls with whatever holds it. With room beside the 640 px column, what each marked phrase
 * carries sits in the margin, level with it; without, a press opens it under its paragraph. The room is its own, not the
 * window's, so it fits any place it is put in.
 */
export function EntryReader({ title, dateLabel, body, assets, links, onOpenEntry, footer }: EntryReaderProps) {
  const titleId = useId()
  const room = useRef<HTMLElement>(null)
  const text = useRef<HTMLDivElement>(null)
  // A text with nothing in its margin keeps to the middle.
  const margin = useMargin(room, text, carriedBy(body, assets, links).size > 0, body)

  return (
    <article ref={room} aria-labelledby={titleId} className="w-full">
      <div className="mx-auto" style={{ maxWidth: margin ? COLUMN + margin.gap + margin.card : COLUMN }}>
        <div style={{ maxWidth: COLUMN }}>
          <EntryHeader id={titleId} title={title} dateLabel={dateLabel} />
          <div
            ref={text}
            className="relative flex flex-col gap-6 font-serif text-[18px] leading-[1.62] text-ink md:text-[21px]"
            style={margin ? { minHeight: margin.height } : undefined}
          >
            <EntryBody body={body} assets={assets} links={links} look={ENTRY_LOOK} margin={margin} onOpenEntry={onOpenEntry} />
          </div>
          {footer && <div className="mt-12">{footer}</div>}
        </div>
      </div>
    </article>
  )
}
